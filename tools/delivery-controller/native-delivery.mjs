// Native issue assignment, review, CI repair and exact-head merge.
// GitHub issues and PRs are the only runtime state. No leases or agent-task inventory.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { nativeLimits } from './native-repair.mjs';
import { ownerApprovedQueueLabels, queuePriority } from './queue.mjs';
import { productScope, scopedProductFiles, readProductDiff, standingPolicyDigest, standingPolicyPrompt } from './product.mjs';

const owner = 11307166, coder = 198982749, reviewer = 175728472;
const base = 'copilot/Development';
const repo = 'farbotkol/butterbox';
const labels = issue => (issue.labels ?? []).map(x => x.name.toLowerCase());
const sha = value => /^[a-f0-9]{40}$/.test(value ?? '');
const copilotAssigned = issue => issue.assignees?.some(x => x.id === coder);
const blocked = ['blocked', 'hold', 'external', 'needs-owner', 'parked', 'autonomy-parked'];
export const checksRequired = ['verify', 'database', 'database-smoke', 'product-criteria', 'targeted', 'guard', 'check'];

// Restrict the first rollout to the already authorized UX epic, not arbitrary new issues.
export function queueIssue(issue) {
  return issue?.state === 'open' && !issue.pull_request && issue.user?.id === owner &&
    /^\[BB-UI-\d{2}\]/.test(issue.title ?? '') && /^Parent: #345\./.test(issue.body ?? '') &&
    queuePriority(issue)?.major === 0 && labels(issue).includes('autonomy-ready') &&
    !labels(issue).some(label => blocked.includes(label));
}

export function dependenciesComplete(rows) {
  return Array.isArray(rows) && rows.every(row => row.repository_url === 'https://api.github.com/repos/' + repo &&
    !row.pull_request && row.state === 'closed' && row.state_reason === 'completed');
}

export function checkState(snapshot, name, head) {
  if (!Array.isArray(snapshot.check_runs) || snapshot.total_count !== snapshot.check_runs.length)
    throw new Error('Incomplete exact-head check list');
  const latest = snapshot.check_runs.filter(c => c.name === name && c.head_sha === head &&
    c.app?.slug === 'github-actions').sort((a, b) => b.id - a.id)[0];
  return latest?.status === 'completed' ? latest.conclusion : 'pending';
}

export function independentReview(reviews, pr) {
  return reviews.some(r => r.commit_id === pr.head.sha && ['COMMENTED', 'APPROVED'].includes(r.state) &&
    r.user?.id !== pr.user.id && r.user?.id !== coder &&
    (r.user?.id === reviewer || r.user?.login === 'copilot-pull-request-reviewer[bot]' ||
      ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(r.author_association)));
}

export function blockingReview(reviews) {
  const latest = new Map();
  for (const review of [...reviews].sort((a, b) => a.id - b.id)) {
    if (['CHANGES_REQUESTED', 'APPROVED', 'DISMISSED'].includes(review.state))
      latest.set(review.user?.id, review.state);
  }
  return [...latest.values()].includes('CHANGES_REQUESTED');
}

export function freshWork(issues, linked, now = Date.now()) {
  // One stalled issue never owns the queue. Limit fresh concurrent work to two;
  // an old assignment is not reassigned or deleted merely because time elapsed.
  return issues.filter(i => copilotAssigned(i) && Math.max(Date.parse(i.updated_at) || 0,
    ...((linked.get(i.number) ?? []).map(p => Date.parse(p.updated_at) || 0))) > now - 90 * 60000).length;
}

// Use the actual branch run history, not a check attached to a previous commit.
// Missing or incomplete inventory is never evidence that a writer has stopped.
export function writerState(runs, pr) {
  if (!Array.isArray(runs)) throw new Error('Missing native run inventory');
  const writers = runs.filter(r => r.event === 'dynamic' &&
    r.head_branch === pr.head.ref && r.head_repository?.full_name === repo &&
    (r.actor?.id === coder || r.actor?.login === 'Copilot') &&
    (r.name === 'Running Copilot cloud agent' || r.name === 'Agent Merge on PR #' + pr.number));
  if (writers.some(r => r.status !== 'completed')) return 'active';
  return writers.some(r => r.conclusion === 'success') ? 'stopped' : 'unknown';
}

export function repairDecision({runs, comments, now, limits, head}) {
  const completed = runs.filter(r => r.status === 'completed' && r.name?.startsWith('Agent Merge on PR #'));
  const requests = comments.filter(c => c.user?.id === owner &&
    /^<!-- butterbox-recovery:(?:ci|review|resume):[a-f0-9]{40}:\d+ -->/.test(c.body ?? ''));
  const first = Math.min(...[...completed,...requests].map(r => Date.parse(r.created_at)).filter(Number.isFinite));
  const last = Math.max(...[...completed,...requests].map(r => Date.parse(r.updated_at ?? r.created_at)).filter(Number.isFinite));
  if (requests.length) {
    const requestAt = Math.max(...requests.map(r=>Date.parse(r.created_at)));
    if (!runs.some(r=>r.name === 'Running Copilot cloud agent' && Date.parse(r.created_at) >= requestAt - 1000))
      return 'unconfirmed';
  }
  const followups = runs.filter(r => r.name === 'Running Copilot cloud agent' &&
    requests.some(c=>Date.parse(r.created_at) >= Date.parse(c.created_at)-1000));
  if (completed.length + followups.length >= limits.attempts || now-first >= limits.window) return 'exhausted';
  if (now-last < limits.idle) return 'waiting';
  return 'request';
}

export function scopeConflict(left,right) {
  if (!left?.length || !right?.length) return true;
  // Shared end-to-end suites and guide are reconciled at the base-update gate.
  // Product implementation areas, however, must not overlap.
  const product = paths=>paths.filter(p=>!p.startsWith('tests/') && p!=='docs/USER_GUIDE.md');
  return product(left).some(a=>product(right).some(b=>a===b||a.startsWith(b+'/')||b.startsWith(a+'/')));
}
function contextPaths(issue) {
  return productScope(issue,undefined,standingPolicyDigest)?.contextPaths;
}
async function branchRuns(pr) {
  const path='/actions/runs?branch='+encodeURIComponent(pr.head.ref)+'&event=dynamic&per_page=100';
  const snapshot=await gh(path);
  if (!Array.isArray(snapshot.workflow_runs)||snapshot.total_count!==snapshot.workflow_runs.length)
    throw new Error('Incomplete native writer inventory for PR #'+pr.number);
  return snapshot.workflow_runs.filter(r=>r.head_branch===pr.head.ref && r.head_repository?.full_name===repo &&
    (r.actor?.id===coder || r.actor?.login==='Copilot') &&
    (r.name==='Running Copilot cloud agent'||r.name==='Agent Merge on PR #'+pr.number));
}
async function verifyFresh(pr) {
  const fresh=await gh('/pulls/'+pr.number);
  if(fresh.state!=='open'||fresh.head.sha!==pr.head.sha||fresh.base.ref!==base) throw new Error('PR changed; retry next cycle');
  if(writerState(await branchRuns(fresh),fresh)!=='stopped') throw new Error('Native writer not confirmed stopped');
  return fresh;
}
async function followup(pr,issue,runs,kind,diagnostic) {
  const limits=nativeLimits(process.env);
  const comments=await paged('/issues/'+pr.number+'/comments');
  const decision=repairDecision({runs,comments,now:Date.now(),limits,head:pr.head.sha});
  if(decision!=='request') {
    console.log('NATIVE_RECOVERY_'+decision.toUpperCase()+' PR #'+pr.number);
    return false;
  }
  const token=process.env.BUTTERBOX_NATIVE_COMMENT_TOKEN;
  if(!token) throw new Error('Native comment credential missing');
  const agentPath='/agents/repos/'+repo+'/pulls/'+pr.number+'/agent-merge';
  const config=await request(agentPath,{token:auth.user,missing:true});
  if(config!==null) {
    await verifyFresh(pr);
    await request(agentPath,{method:'DELETE',token:auth.user});
    if(await request(agentPath,{token:auth.user,missing:true})!==null) throw new Error('Agent Merge disarm unconfirmed');
    console.log('Native Agent Merge disarmed; recheck writer next cycle');
    return false;
  }
  await verifyFresh(pr);
  const marker='<!-- butterbox-recovery:'+kind+':'+pr.head.sha+':'+Date.now()+' -->';
  const body=marker+'\n@copilot '+diagnostic+' Work on this existing PR for issue #'+issue.number+
    ' only. Preserve all acceptance criteria, existing security and tests; do not merge or modify governance.';
  const saved=await gh('/issues/'+pr.number+'/comments','POST',{body},token);
  if(saved?.user?.id!==owner||saved.body!==body) throw new Error('Native followup comment not confirmed');
  console.log('NATIVE_RECOVERY_REQUESTED PR #'+pr.number+' '+kind);
  return true;
}

const auth = { read: process.env.GITHUB_TOKEN, user: process.env.COPILOT_AGENT_USER_TOKEN };
async function request(path, { method = 'GET', body, token = auth.read, missing = false } = {}) {
  const url = 'https://api.github.com' + path;
  const response = await fetch(url, {
    method, redirect: 'error', signal: AbortSignal.timeout(25000),
    headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token,
      'X-GitHub-Api-Version': path.startsWith('/agents/') ? '2026-03-10' : '2022-11-28',
      'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (missing && response.status === 404) return null;
  if (!response.ok) throw new Error(method + ' ' + path.split('?')[0] + ' HTTP ' + response.status);
  return response.status === 204 || response.status === 202 ? null : response.json();
}
const gh = (path, method = 'GET', body, token = auth.read) =>
  request('/repos/' + repo + path, { method, body, token });
async function paged(path) {
  const rows = [];
  for (let page = 1; page <= 10; page++) {
    const batch = await gh(path + (path.includes('?') ? '&' : '?') + 'per_page=100&page=' + page);
    if (!Array.isArray(batch)) throw new Error('Incomplete GitHub list');
    rows.push(...batch);
    if (batch.length < 100) return rows;
  }
  throw new Error('GitHub list exceeded pagination limit');
}

function cli(args, token = auth.user) {
  try {
    execFileSync('gh', [...args, '--repo', repo], { env: { ...process.env, GH_TOKEN: token },
      timeout: 30000, stdio: ['ignore', 'ignore', 'pipe'] });
  } catch (e) {
    throw new Error('Native GitHub CLI request failed (' + (e.status ?? 'timeout') + ')');
  }
}

async function pullMeta(pr) {
  const result = await request('/graphql', { method: 'POST', body: {
    query: 'query($n:Int!){repository(owner:"farbotkol",name:"butterbox"){pullRequest(number:$n){headRefOid reviewDecision closingIssuesReferences(first:20){totalCount nodes{number repository{nameWithOwner}}} reviewThreads(first:100){totalCount nodes{isResolved}}}}}',
    variables: { n: pr.number },
  }});
  const meta = result.data?.repository?.pullRequest;
  if (result.errors?.length || !meta || meta.headRefOid !== pr.head.sha ||
    meta.closingIssuesReferences?.totalCount !== meta.closingIssuesReferences?.nodes?.length ||
    meta.reviewThreads?.totalCount !== meta.reviewThreads?.nodes?.length)
    throw new Error('PR links, reviews or head changed; retry next cycle');
  return meta;
}

async function approved(issue) {
  return queueIssue(issue) &&
    ownerApprovedQueueLabels(await paged('/issues/' + issue.number + '/events'), owner, issue, 'native') &&
    dependenciesComplete(await paged('/issues/' + issue.number + '/dependencies/blocked_by'));
}

async function agentMerge(pr) {
  const path = '/agents/repos/' + repo + '/pulls/' + pr.number + '/agent-merge';
  const wanted = ['fix_ci', 'resolve_merge_conflicts'];
  const current = await request(path, { token: auth.user, missing: true });
  if (!wanted.every(action => current?.allowed_actions?.includes(action))) {
    await request(path, { method: 'PUT', token: auth.user, body: { allowed_actions: wanted } });
    console.log('Native Agent Merge requested for PR #' + pr.number);
  }
}

async function advance(pr, issue) {
  const path = '/pulls/' + pr.number;
  if (!await approved(issue) || !copilotAssigned(issue)) return;
  const scope = productScope(issue, undefined, standingPolicyDigest);
  if (!scope) throw new Error('Missing standing scope');
  const runs=await branchRuns(pr);
  const writer=writerState(runs,pr);
  if(writer!=='stopped') {
    console.log('PR #'+pr.number+' native writer '+writer);
    return false;
  }
  if(pr.changed_files===0) {
    if(pr.draft) return followup(pr,issue,runs,'resume','Resume implementation from current Development. The existing PR contains no product changes. Recheck sequencing and do not overwrite other work.');
    throw new Error('Empty product PR cannot advance');
  }
  scopedProductFiles(scope, await readProductDiff(paged, gh, pr));
  const head = pr.head.sha;
  const checks = await gh('/commits/' + head + '/check-runs?filter=latest&per_page=100');
  const states = checksRequired.map(name => checkState(checks, name, head));
  const failing = states.some(state => ['failure', 'cancelled', 'timed_out', 'action_required'].includes(state));
  if (pr.draft) {
    // A successful historical coding session plus stopped writer and scoped
    // diff is enough to leave draft; CI and review still gate merging.
    await verifyFresh(pr);
    cli(['pr', 'ready', String(pr.number)]);
    console.log('PR #' + pr.number + ' ready for native review');
    return true;
  }
  if (states.includes('pending')) return false;
  if (failing || pr.mergeable === false) {
    const native=runs.filter(r=>r.name==='Agent Merge on PR #'+pr.number);
    const comments=await paged('/issues/'+pr.number+'/comments');
    const decision=repairDecision({runs,comments,now:Date.now(),limits:nativeLimits(process.env),head});
    if(decision!=='request') {
      console.log('NATIVE_RECOVERY_'+decision.toUpperCase()+' PR #'+pr.number);
      return false;
    }
    if(!native.length && !comments.some(c=>c.user?.id===owner && c.body?.includes('butterbox-recovery:'))) {
      await verifyFresh(pr);
      await agentMerge(pr);
      return true;
    }
    return followup(pr,issue,runs,'ci','Repair failed CI or merge conflicts on exact head '+head+'. Inspect failed GitHub Actions logs and reproduce failures. Do not weaken tests.');
  }
  if (states.some(state => state !== 'success') || pr.mergeable !== true) {
    console.log('PR #' + pr.number + ' waiting for exact-head CI or GitHub mergeability');
    return false;
  }
  const relation = await gh('/compare/' + pr.base.sha + '...' + head);
  if (!Number.isSafeInteger(relation.behind_by)) throw new Error('Missing base comparison');
  if (relation.behind_by > 0) {
    await gh(path + '/update-branch', 'PUT', { expected_head_sha: head }, auth.user);
    console.log('PR #' + pr.number + ' updated against Development; retest new head');
    return false;
  }
  const reviews = await paged(path + '/reviews');
  const meta = await pullMeta(pr);
  const refs = meta.closingIssuesReferences.nodes;
  if (refs.length !== 1 || refs[0].number !== issue.number || refs[0].repository.nameWithOwner !== repo)
    throw new Error('PR must close exactly its authorized issue');
  if (!independentReview(reviews, pr)) {
    if (!pr.requested_reviewers?.some(r => r.id === reviewer || r.login === 'copilot-pull-request-reviewer[bot]'))
      cli(['pr', 'edit', String(pr.number), '--add-reviewer', '@copilot']);
    console.log('PR #' + pr.number + ' waiting for native code review on ' + head);
    return false;
  }
  if (blockingReview(reviews) || meta.reviewDecision === 'CHANGES_REQUESTED' || meta.reviewThreads.nodes.some(t => !t.isResolved)) {
    // One native follow-up per head, not another custom repair state machine.
    const marker = '<!-- butterbox-native-review-fix:' + head + ' -->';
    const commentToken = process.env.BUTTERBOX_NATIVE_COMMENT_TOKEN;
    if (commentToken && !(await paged('/issues/' + pr.number + '/comments')).some(c => c.user?.id === owner && c.body?.includes(marker))) {
      await gh('/issues/' + pr.number + '/comments', 'POST', { body: marker +
        '\n@copilot Address actionable blocking review findings on this PR. Preserve the authorized scope, tenant isolation and tests. Do not dismiss reviews or resolve unaddressed findings. Report any unresolved blocker.' }, commentToken);
    }
    console.log('PR #' + pr.number + ' has unresolved review findings; keep open and continue other eligible work');
    return false;
  }
  const agentPath='/agents/repos/'+repo+'/pulls/'+pr.number+'/agent-merge';
  if(await request(agentPath,{token:auth.user,missing:true})!==null) {
    await verifyFresh(pr);
    await request(agentPath,{method:'DELETE',token:auth.user});
    if(await request(agentPath,{token:auth.user,missing:true})!==null) throw new Error('Agent Merge disarm unconfirmed');
    return true;
  }
  const fresh = await verifyFresh(pr);
  if (fresh.state !== 'open' || fresh.draft || fresh.head.sha !== head ||
    fresh.base.sha !== pr.base.sha || fresh.base.ref !== base || fresh.mergeable !== true) return false;
  // Do not enable persistent auto-merge on an unreviewed future head. GitHub's
  // native merge endpoint enforces its ruleset and refuses a changed head.
  const merged = await gh(path + '/merge', 'PUT', { sha: head, merge_method: 'squash' });
  if (merged?.merged !== true || !sha(merged.sha)) throw new Error('GitHub did not confirm merge');
  console.log('MERGED PR #' + pr.number + ' for issue #' + issue.number + ' at ' + merged.sha);
  // Native closing references on the default branch normally close the issue.
  // No custom acceptance or deployment ledger is required.
  const currentIssue = await gh('/issues/' + issue.number);
  if (currentIssue.state === 'open') {
    const confirmed = await gh(path);
    if (confirmed.merged && confirmed.head.sha === head && confirmed.merge_commit_sha === merged.sha)
      await gh('/issues/' + issue.number, 'PATCH', { state: 'closed', state_reason: 'completed' });
  }
  return true;
}

export async function main() {
  if (process.env.GITHUB_REPOSITORY !== repo || !auth.read || !auth.user)
    throw new Error('Missing repository identity or existing Copilot user token');
  const issues = (await paged('/issues?state=open&labels=autonomy-ready')).filter(queueIssue);
  const prs = (await paged('/pulls?state=open&base=' + encodeURIComponent(base))).filter(p =>
    p.head?.repo?.full_name === repo && p.head.ref.startsWith('copilot/') &&
    p.base?.ref === base && [owner, coder].includes(p.user?.id) && sha(p.head.sha));
  const linked = new Map();
  for (const row of prs) {
    try {
      const pr = await gh('/pulls/' + row.number);
      const refs = (await pullMeta(pr)).closingIssuesReferences.nodes;
      for (const ref of refs.filter(r => r.repository.nameWithOwner === repo))
        linked.set(ref.number, [...(linked.get(ref.number) ?? []), { ...pr, closingRefCount: refs.length }]);
    } catch (error) { console.log('PR #' + row.number + ': ' + error.message); }
  }
  const ordered=[...issues].sort((a,b)=>queuePriority(a).minor-queuePriority(b).minor||a.number-b.number);
  const outstanding=ordered.filter(i=>copilotAssigned(i)||linked.has(i.number));
  const earlierConflict=issue=>outstanding.some(other=>other.number!==issue.number &&
    queuePriority(other).minor<queuePriority(issue).minor && scopeConflict(contextPaths(issue),contextPaths(other)));
  for (const issue of ordered) {
    if(earlierConflict(issue)) { console.log('Issue #'+issue.number+' waiting for earlier overlapping story'); continue; }
    const matches = linked.get(issue.number) ?? [];
    if (matches.length !== 1 || matches[0].closingRefCount !== 1) continue;
    try { if (await advance(matches[0], issue)) return; }
    catch (error) { console.log('PR #' + matches[0].number + ': ' + error.message); }
  }
  if (freshWork(issues, linked) >= 2) {
    console.log('Two recent native assignments; allow those to progress');
    return;
  }
  const candidates = issues.filter(i => i.assignees?.length === 0 && !linked.has(i.number))
    .sort((a, b) => queuePriority(a).minor - queuePriority(b).minor || a.number - b.number);
  for (const row of candidates) {
    const issue = await gh('/issues/' + row.number);
    if (issue.assignees?.length !== 0 || !await approved(issue) || outstanding.some(other=>scopeConflict(contextPaths(issue),contextPaths(other)))) continue;
    const instructions = standingPolicyPrompt + ' Implement the fixed story requirements. Link the issue with Closes #' +
      issue.number + '. Keep the required CI and tests intact; report evidence and limitations. ' +
      'Use ordinary native GitHub review, CI and merge. The historical issue path list is context, not a new lease. ' +
      'Do not change governance or merge the PR yourself.';
    const assigned = await gh('/issues/' + issue.number + '/assignees', 'POST', {
      assignees: ['copilot-swe-agent[bot]'],
      agent_assignment: { target_repo: repo, base_branch: base, custom_instructions: instructions, custom_agent: '', model: '' },
    }, auth.user);
    if (!copilotAssigned(assigned)) throw new Error('GitHub did not confirm native Copilot assignment');
    console.log('ASSIGNED issue #' + issue.number + ' to native Copilot on ' + base);
    return;
  }
  console.log('No unassigned, dependency-ready authorized story');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
