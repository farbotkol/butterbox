// Native issue assignment, review, CI repair and exact-head merge.
// GitHub issues and PRs are the only runtime state. No leases or agent-task inventory.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pullRequestConflicts, pullRequestAdvisories } from '../agent-controller/component-coordination.mjs';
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
// The pull_request_target policies are not product-head check runs.
// Execute both from the trusted Development checkout instead.
export const checksRequired = Object.freeze(['verify','database','database-smoke','product-criteria','targeted']);
export const trustedPolicyChecks = Object.freeze(['guard','check']);
const policyScripts = {guard:'tools/agent-evidence/check-managed-files.mjs',check:'tools/agent-controller/check-pr-coordination.mjs'};
const workflowForCheck = {verify:'.github/workflows/ci.yml',database:'.github/workflows/ci.yml','database-smoke':'.github/workflows/fast-database-candidate.yml','product-criteria':'.github/workflows/product-criteria.yml',targeted:'.github/workflows/change-aware-browser.yml'};
const activeChecks = new Set(['queued','in_progress','requested','waiting','pending']);
const failedChecks = new Set(['failure','cancelled','timed_out','startup_failure','stale']);
const terminalChecks = new Set(['success','skipped','neutral','action_required',...failedChecks]);
const trustedRoot = fileURLToPath(new URL('../../',import.meta.url));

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
    c.app?.slug === 'github-actions' && c.app?.id===15368).sort((a,b)=>b.id-a.id)[0];
  if(!latest) return 'missing';
  if(latest.status==='completed') return terminalChecks.has(latest.conclusion)?latest.conclusion:'unknown';
  return activeChecks.has(latest.status)?latest.status:'unknown';
}

export function ciDecision(snapshot,head,mergeable) {
  const states=Object.fromEntries(checksRequired.map(n=>[n,checkState(snapshot,n,head)]));
  const names=predicate=>checksRequired.filter(n=>predicate(states[n]));
  const running=names(s=>activeChecks.has(s)),failed=names(s=>failedChecks.has(s)),missing=names(s=>s==='missing');
  const blocked=names(s=>['unknown','neutral','skipped'].includes(s));
  const outcome=names(s=>s==='action_required').length?'approval':running.length?'waiting':failed.length||mergeable===false?'repair':
    missing.length||blocked.length?'blocked':mergeable!==true?'mergeability':'passed';
  return {states,running,failed,missing,blocked,outcome};
}
export function samePolicyHead(pr,current) {
  return current?.state==='open' && current.number===pr.number && sha(pr.head?.sha) && sha(pr.base?.sha) &&
    current.head?.sha===pr.head.sha && current.base?.sha===pr.base.sha && current.base?.ref===base && pr.base.ref===base;
}
export async function verifyTrustedPolicies(pr,{read,checkout,tip,ancestry,run}) {
  const current=await tip();
  if(!sha(current)||!samePolicyHead(pr,await read())||await checkout()!==current)
    throw new Error('Trusted checkout or PR head/base changed');
  if(pr.base.sha!==current && !await ancestry(pr.base.sha,current))
    throw new Error('Reported PR base is not an ancestor of live Development');
  for(const name of trustedPolicyChecks) {
    await run(name,pr,current);
    if(!samePolicyHead(pr,await read())||await tip()!==current)
      throw new Error('PR or Development changed during trusted policy '+name);
  }
  return current;
}
export function latestWorkflowRuns(snapshot,pr) {
  if(!Array.isArray(snapshot.workflow_runs)||snapshot.total_count!==snapshot.workflow_runs.length||
    new Set(snapshot.workflow_runs.map(r=>r.id)).size!==snapshot.workflow_runs.length)
    throw new Error('Incomplete exact-head workflow inventory');
  const latest=new Map();
  for(const r of [...snapshot.workflow_runs].sort((a,b)=>b.id-a.id)) {
    if(!Object.values(workflowForCheck).includes(r.path)||r.event!=='pull_request'||r.head_sha!==pr.head.sha||
      r.head_branch!==pr.head.ref||r.head_repository?.full_name!==repo||!Number.isSafeInteger(r.id)||r.id<=0) continue;
    // GitHub may omit PR associations for approval-pending runs. Treat
    // ambiguous activity on this exact repository/branch/head as a blocker,
    // but never authorize a rerun without an explicit PR association.
    const refs=r.pull_requests;
    const attributable=Array.isArray(refs)&&refs.some(p=>p.number===pr.number&&p.head?.sha===pr.head.sha);
    if(Array.isArray(refs)&&refs.length&&!attributable) continue;
    if(!latest.has(r.path)) latest.set(r.path,{...r,attributable});
  }
  return latest;
}
export function unifiedCI(checks,inventory,pr) {
  const ci=ciDecision(checks,pr.head.sha,pr.mergeable);
  const latest=latestWorkflowRuns(inventory,pr);
  const approval=[...latest.values()].filter(r=>r.conclusion==='action_required');
  const active=[...latest.values()].filter(r=>r.status!=='completed');
  // A queued workflow can precede its first check run. Never start a writer
  // or authorize a protected action while validation is starting.
  if(approval.length||ci.outcome==='approval') return {...ci,outcome:'approval'};
  if(active.length) return {...ci,outcome:'waiting'};
  return ci;
}
export function missingWorkflowRuns(snapshot,pr,missing) {
  const latest=latestWorkflowRuns(snapshot,pr);
  return [...new Set(missing.map(n=>workflowForCheck[n]).filter(Boolean))].flatMap(path=>{
    const r=latest.get(path);
    return r?.attributable&&r.status==='completed'&&['success','failure','cancelled','timed_out','startup_failure','stale','neutral','skipped'].includes(r.conclusion)&&
      r.pull_requests.some(p=>p.number===pr.number&&p.head?.sha===pr.head.sha&&p.base?.sha===pr.base.sha)?[{id:r.id,path}]:[];
  });
}
export function ciWaitKind(ci) {
  return ci.outcome==='approval'?'workflow-approval':ci.outcome==='blocked'?(ci.missing.length?'ci-missing':'ci-non-success'):
    ci.outcome==='mergeability'?'mergeability-unknown':null;
}
export function clearedCIWaits(ci) {
  // Running validation is not proof that a prior missing check or approval
  // incident has cleared. Only positive evidence clears that condition.
  const current=ciWaitKind(ci);
  if(ci.outcome==='waiting') return [];
  return ['ci-missing','ci-non-success','mergeability-unknown','workflow-approval'].filter(k=>k!==current);
}
const waitMarker=(head,kind,phase)=>'<!-- butterbox-delivery-wait:'+head+':'+kind+':'+phase+' -->';
function waitEpisode(comments,head,kind) {
  const own=comments.filter(c=>c.user?.id===verificationActor);
  const phase=c=>['observed','cleared','escalated','recovery-reserved'].find(p=>c.body?.startsWith(waitMarker(head,kind,p)+'\n'));
  const records=own.filter(phase).map(c=>({phase:phase(c),at:Date.parse(c.created_at),id:c.id??0}));
  if(records.some(c=>!Number.isFinite(c.at))) throw new Error('Invalid delivery wait timestamp');
  records.sort((a,b)=>a.at-b.at||a.id-b.id);
  const lastClear=records.findLastIndex(c=>c.phase==='cleared');
  const episode=records.slice(lastClear+1);
  return {episode,reserved:records.some(c=>c.phase==='recovery-reserved')};
}
export function deliveryWaitDecision({comments,head,kind,now}) {
  const {episode,reserved}=waitEpisode(comments,head,kind);
  if(episode.some(c=>c.phase==='escalated')) return 'escalated';
  if(['repair-unconfirmed','repair-exhausted'].includes(kind)) return 'escalate';
  const record=episode.find(c=>c.phase==='observed');
  if(!record) return 'record';
  const age=now-record.at;
  if(!Number.isFinite(age)||age<0) throw new Error('Invalid delivery wait timestamp');
  // Recovery is eligible after 30 minutes even when a scheduled run is late.
  // Keep the one-shot recovery budget per head across separate incidents.
  if(kind==='ci-missing'&&age>=30*60000&&!reserved) return 'recover';
  if(age>=(kind==='writer-unknown'?30:45)*60000) return 'escalate';
  return 'waiting';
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

export function freshWork(issues,linked,now=Date.now(),activity=new Map()) {
  // PR updates and controller comments are not evidence of writer progress.
  return issues.filter(i=>{
    if(!copilotAssigned(i)) return false;
    const matches=linked.get(i.number)??[];
    if(!matches.length) return (Date.parse(i.updated_at)||0)>now-90*60000;
    return matches.some(p=>{
      const evidence=activity.get(p.number);
      // Confirmed active writers never expire. Uncertainty reserves capacity
      // only for the bounded assignment window, never grants same-PR writes.
      if(evidence?.active) return true;
      const last=Math.max(evidence?.last||0, evidence?.unknown?Date.parse(p.created_at)||0:0);
      return (evidence?last:Date.parse(p.created_at)||Date.parse(i.updated_at)||0)>now-90*60000;
    });
  }).length;
}
export function writerActivity(pr,runs,comments) {
  const writers=runs.filter(r=>isNativeWriter(r,pr));
  const state=writerState(runs,pr);
  const requests=comments.filter(c=>c.user?.id===owner&&
    (/^<!-- butterbox-recovery:(?:ci|review|resume):[a-f0-9]{40}:\d+ -->/.test(c.body??'')||/^@copilot\b/i.test(c.body??'')));
  const lastRequest=Math.max(0,...requests.map(c=>Date.parse(c.created_at)||0));
  const unconfirmed=lastRequest>0&&!writers.some(r=>commentRun(r)&&Date.parse(r.created_at)>=lastRequest-1000);
  return {active:state==='active',unknown:state==='unknown',unconfirmed,last:Math.max(0,lastRequest,...writers.map(r=>Date.parse(r.updated_at??r.created_at)||0))};
}

// Use the actual branch run history, not a check attached to a previous commit.
// Missing or incomplete inventory is never evidence that a writer has stopped.
export function isNativeWriter(r,pr) {
  return r.event === 'dynamic' && r.head_branch === pr.head.ref &&
    r.head_repository?.full_name === repo && r.actor?.id === coder &&
    ['Running Copilot cloud agent','Addressing comment on PR #'+pr.number,
      'Agent Merge on PR #'+pr.number].includes(r.name);
}
const commentRun = r => /^Addressing comment on PR #\d+$/.test(r.name ?? '') || r.name === 'Running Copilot cloud agent';
export function writerState(runs, pr) {
  if (!Array.isArray(runs)) throw new Error('Missing native run inventory');
  const writers = runs.filter(r => isNativeWriter(r,pr));
  if (writers.some(r => r.status !== 'completed')) return 'active';
  return writers.length && writers.every(r => r.status === 'completed') ? 'stopped' : 'unknown';
}

export function repairDecision({runs, comments, now, limits, head}) {
  if (runs.some(r=>r.status!=='completed')) return 'waiting';
  const completed = runs.filter(r => r.status === 'completed' && r.name?.startsWith('Agent Merge on PR #'));
  const requests = comments.filter(c => c.user?.id === owner &&
    (/^<!-- butterbox-recovery:(?:ci|review|resume):[a-f0-9]{40}:\d+ -->/.test(c.body ?? '') || /^@copilot\b/i.test(c.body ?? '')));
  const first = Math.min(...[...completed,...requests].map(r => Date.parse(r.created_at)).filter(Number.isFinite));
  const last = Math.max(...[...completed,...requests,...runs.filter(r=>requests.some(c=>Date.parse(r.created_at)>=Date.parse(c.created_at)-1000))].map(r => Date.parse(r.updated_at ?? r.created_at)).filter(Number.isFinite));
  if (requests.length) {
    const requestAt = Math.max(...requests.map(r=>Date.parse(r.created_at)));
    if (!runs.some(r=>commentRun(r) && Date.parse(r.created_at) >= requestAt - 1000))
      return now-requestAt >= limits.idle ? 'unconfirmed' : 'waiting';
  }
  const followups = runs.filter(r => commentRun(r) &&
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
// A nonempty verified diff is better evidence of actual work than a broad
// historical hint such as src/components. Empty/unassigned stories retain hints.
// Explicit dependencies still gate every story independently.
export function effectivePaths(hints, actual) {
  return actual?.some(p=>p.startsWith('src/')||p.startsWith('supabase/')) ? actual : hints;
}
export async function advanceBatch(items, advanceOne) {
  const errors=[];
  let changed=false;
  for(const item of items) {
    try { if(await advanceOne(item)) changed=true; }
    catch(error) { errors.push('PR #'+item.pr.number+': '+error.message); }
  }
  if(errors.length) throw new Error(errors.join('; '));
  return changed;
}
async function branchRuns(pr) {
  const path='/actions/runs?branch='+encodeURIComponent(pr.head.ref)+'&event=dynamic&per_page=100';
  const snapshot=await gh(path);
  if (!Array.isArray(snapshot.workflow_runs)||snapshot.total_count!==snapshot.workflow_runs.length)
    throw new Error('Incomplete native writer inventory for PR #'+pr.number);
  return snapshot.workflow_runs.filter(r=>isNativeWriter(r,pr));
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
  if(decision==='unconfirmed'||decision==='exhausted') return recordDeliveryWait(pr,'repair-'+decision,'Native repair '+decision+'; no competing writer started');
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
    return true;
  }
  if(!await confirmRepair(pr,kind)) {logDecision(pr,'REPAIR_EVIDENCE_CHANGED',{kind});return false;}
  const marker='<!-- butterbox-recovery:'+kind+':'+pr.head.sha+':'+Date.now()+' -->';
  const body=marker+'\n@copilot '+diagnostic+' Work on this existing PR for issue #'+issue.number+
    ' only. Preserve all acceptance criteria, existing security and tests; do not merge or modify governance.';
  const saved=await gh('/issues/'+pr.number+'/comments','POST',{body},token);
  if(saved?.user?.id!==owner||saved.body!==body) throw new Error('Native followup comment not confirmed');
  console.log('NATIVE_RECOVERY_REQUESTED PR #'+pr.number+' '+kind);
  return true;
}

const auth = { read: process.env.GITHUB_TOKEN, user: process.env.COPILOT_AGENT_USER_TOKEN };
async function request(path, { method = 'GET', body, token = auth.read, missing = false, empty = false } = {}) {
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
  return empty || response.status === 204 || response.status === 202 ? null : response.json();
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

function logDecision(pr,decision,details={}) {
  console.log('PR #'+pr.number+' '+decision+' '+JSON.stringify(details));
}
function diagnostic(value) { return String(value??'').replace(/[\r\n\x00-\x1f\x7f]+/g,' ').slice(0,500); }
const exactChecks=pr=>gh('/commits/'+pr.head.sha+'/check-runs?filter=latest&per_page=100');
const exactWorkflows=pr=>gh('/actions/runs?head_sha='+pr.head.sha+'&event=pull_request&per_page=100');
async function deliveryCI(pr) {
  const [checks,runs]=await Promise.all([exactChecks(pr),exactWorkflows(pr)]);
  return unifiedCI(checks,runs,pr);
}
async function confirmRepair(pr,kind) {
  const fresh=await verifyFresh(pr);
  if(!samePolicyHead(pr,fresh)) return false;
  const ci=await deliveryCI(fresh);
  return kind==='ci'?ci.outcome==='repair':kind==='review'?ci.outcome==='passed':
    !['approval','waiting'].includes(ci.outcome);
}
function runTrustedPolicy(name,pr) {
  const dir=mkdtempSync(join(tmpdir(),'butterbox-policy-')),event=join(dir,'event.json');
  try {
    writeFileSync(event,JSON.stringify({pull_request:{number:pr.number,head:{sha:pr.head.sha},base:{sha:pr.base.sha,ref:base}}}),{mode:0o600});
    // Only fixed trusted base scripts; no PR checkout, shell or agent token.
    execFileSync(process.execPath,[join(trustedRoot,policyScripts[name])],{
      cwd:trustedRoot,encoding:'utf8',timeout:90000,maxBuffer:2*1024*1024,
      env:{PATH:process.env.PATH,HOME:process.env.HOME,GH_TOKEN:auth.read,GITHUB_REPOSITORY:repo,GITHUB_EVENT_PATH:event},
      stdio:['ignore','pipe','pipe']
    });
  } catch(error) {
    throw new Error('Trusted policy '+name+' did not pass (exit '+(error.status??'unknown')+')');
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
async function clearDeliveryWaits(pr,kinds) {
  if(!kinds.length) return;
  const comments=await paged('/issues/'+pr.number+'/comments');
  const open=kinds.filter(kind=>waitEpisode(comments,pr.head.sha,kind).episode.length);
  if(!open.length||!samePolicyHead(pr,await gh('/pulls/'+pr.number))) return;
  for(const kind of open) {
    const body=waitMarker(pr.head.sha,kind,'cleared')+'\nDelivery wait condition cleared.';
    const saved=await gh('/issues/'+pr.number+'/comments','POST',{body});
    if(saved?.user?.id!==verificationActor||saved.body!==body) throw new Error('Delivery wait clearance not confirmed');
  }
}
async function recordDeliveryWait(pr,kind,detail,missing=[]) {
  const comments=await paged('/issues/'+pr.number+'/comments');
  const decision=deliveryWaitDecision({comments,head:pr.head.sha,kind,now:Date.now()});
  logDecision(pr,'DELIVERY_WAIT_'+decision.toUpperCase(),{kind,detail});
  if(!['record','recover','escalate'].includes(decision)) return false;
  if(!samePolicyHead(pr,await gh('/pulls/'+pr.number))) return false;
  const save=async(phase,description)=>{
    const body=waitMarker(pr.head.sha,kind,phase)+'\n'+description;
    const saved=await gh('/issues/'+pr.number+'/comments','POST',{body});
    if(saved?.user?.id!==verificationActor||saved.body!==body) throw new Error('Delivery wait reservation not confirmed');
  };
  if(decision==='record') {
    await save('observed','Delivery controller is waiting on '+kind+': '+diagnostic(detail)+'. Required gates remain enforced.');
    return false;
  }
  if(decision==='escalate') {
    await save('escalated','@farbotkol Delivery controller cannot advance this exact commit: '+diagnostic(detail)+'. Investigate '+kind+'. Required gates remain enforced.');
    return false;
  }
  const fresh=await verifyFresh(pr);
  if(!samePolicyHead(pr,fresh)) return false;
  const [checks,inventory]=await Promise.all([exactChecks(fresh),exactWorkflows(fresh)]);
  const ci=unifiedCI(checks,inventory,fresh);
  if(ci.outcome!=='blocked'||!ci.missing.length) return false;
  const candidate=missingWorkflowRuns(inventory,fresh,ci.missing.filter(n=>missing.includes(n)))[0];
  // One reservation per head. Never dispatch a different workflow or retry an ambiguous mutation.
  await save('recovery-reserved','Bounded missing-CI recovery: '+(candidate?'rerun exact-head PR workflow '+candidate.id:'no safely attributable completed PR workflow exists')+'.');
  if(!candidate) return false;
  const live=await verifyFresh(pr);
  if(!samePolicyHead(pr,live)) return false;
  const [liveChecks,liveRuns]=await Promise.all([exactChecks(live),exactWorkflows(live)]);
  const evidence=unifiedCI(liveChecks,liveRuns,live);
  if(evidence.outcome!=='blocked'||!evidence.missing.some(n=>workflowForCheck[n]===candidate.path)) return false;
  if(!missingWorkflowRuns(liveRuns,live,evidence.missing).some(r=>r.id===candidate.id)) {
    logDecision(pr,'CI_WORKFLOW_RERUN_EVIDENCE_CHANGED',{id:candidate.id});return false;
  }
  try {
    await request('/repos/'+repo+'/actions/runs/'+candidate.id+'/rerun',{method:'POST',token:auth.user,empty:true});
    logDecision(pr,'CI_WORKFLOW_RERUN_REQUESTED',{id:candidate.id});
    return true;
  } catch(error) {
    logDecision(pr,'CI_WORKFLOW_RERUN_UNCONFIRMED',{id:candidate.id,reason:diagnostic(error.message)});
    return false;
  }
}
const liveTip=async()=> {
  const value=await gh('/git/ref/heads/'+encodeURIComponent(base));
  if(!sha(value?.object?.sha)) throw new Error('Invalid Development tip');
  return value.object.sha;
};
const ancestry=async(from,to)=>{
  if(from===to) return true;
  const r=await gh('/compare/'+from+'...'+to+'?per_page=1');
  return r.status==='ahead'&&r.merge_base_commit?.sha===from;
};
export function peerKey(p) {
  return JSON.stringify([p.number,p.head?.sha,p.base?.sha,p.base?.ref,p.draft,p.body,p.changed_files,p.head?.repo?.full_name]);
}
export function createPeerInventory({list,files}) {
  const cache=new Map();
  return async()=>{
    const rows=await list();
    if(rows.length>=1000||new Set(rows.map(p=>p.number)).size!==rows.length) throw new Error('Incomplete peer inventory');
    const result=[];
    for(const p of rows) {
      if(p.state!=='open'||!Number.isSafeInteger(p.number)||!sha(p.head?.sha)||p.head?.repo?.full_name!==repo||p.base?.ref!==base)
        throw new Error('Invalid Development peer');
      const key=JSON.stringify([p.number,p.head.sha,p.base.sha]);
      if(!cache.has(key)) {
        if(cache.size>=1000) throw new Error('Peer cache safety limit');
        cache.set(key,await files(p));
      }
      result.push({...p,files:cache.get(key)});
    }
    const after=await list();
    const fingerprint=items=>items.map(peerKey).sort().join('\n');
    if(fingerprint(rows)!==fingerprint(after)) throw new Error('Peer inventory changed during policy evaluation');
    return result;
  };
}
async function coordinationFiles(p) {
  const rows=await paged('/pulls/'+p.number+'/files');
  if(rows.some(r=>typeof r?.filename!=='string')) throw new Error('Invalid coordination file list');
  const files=[];
  for(const row of rows) {
    if(row.previous_filename) files.push({path:row.previous_filename});
    const file={path:row.filename};
    if(row.filename.startsWith('supabase/migrations/')&&row.filename.endsWith('.sql')&&row.status!=='removed') {
      const blob=await gh('/contents/'+row.filename.split('/').map(encodeURIComponent).join('/')+'?ref='+p.head.sha);
      if(blob?.encoding!=='base64'||typeof blob.content!=='string'||blob.content.length>3000000) throw new Error('Invalid migration content');
      file.content=Buffer.from(blob.content.replace(/\s/g,''),'base64').toString('utf8');
    }
    files.push(file);
  }
  return files;
}
let peerInventory;
async function runCoordination(pr) {
  const rows=await peerInventory();
  const candidate=rows.find(p=>p.number===pr.number);
  if(!samePolicyHead(pr,candidate)) throw new Error('Candidate changed during coordination');
  const others=rows.filter(p=>p.number!==pr.number);
  const conflicts=pullRequestConflicts(candidate,others);
  logDecision(pr,'COORDINATION_ADVISORIES',{count:pullRequestAdvisories(candidate,others).length});
  if(conflicts.length) throw new Error('Trusted coordination conflicts: '+JSON.stringify(conflicts).slice(0,400));
}
// Single orchestration path shared by every protected transition. Tests
// exercise the real ordering with injected I/O, not a simulated gate result.
export async function confirmAllGates(pr,deps={
  fresh:verifyFresh,ci:deliveryCI,tip:liveTip,ancestry,
  checkout:()=>execFileSync('git',['rev-parse','HEAD'],{cwd:trustedRoot,encoding:'utf8',timeout:10000}).trim(),
  run:(name,p)=>name==='check'?runCoordination(p):runTrustedPolicy(name,p),
  passed:async tip=>{logDecision(pr,'TRUSTED_POLICY_PASSED',{head:pr.head.sha,base:tip,checks:trustedPolicyChecks});await clearDeliveryWaits(pr,['trusted-policy']);},
  blocked:error=>recordDeliveryWait(pr,'trusted-policy',diagnostic(error.message))
}) {
  const before=await deps.fresh(pr);
  if(!samePolicyHead(pr,before)||(await deps.ci(before)).outcome!=='passed') return null;
  let tip;
  try {
    tip=await verifyTrustedPolicies(pr,{read:()=>deps.fresh(pr),tip:deps.tip,
      ancestry:deps.ancestry,checkout:deps.checkout,run:deps.run});
    await deps.passed(tip);
  } catch(error) {await deps.blocked(error);return null;}
  const after=await deps.fresh(pr);
  if(!samePolicyHead(pr,after)||(await deps.ci(after)).outcome!=='passed'||await deps.tip()!==tip) return null;
  return after;
}
export async function protectedTransition(pr,action,{gates=confirmAllGates,validate=async()=>true,mutate}) {
  const fresh=await gates(pr);
  if(!fresh||!await validate(fresh,action)) return false;
  return mutate(fresh);
}
export function closingIssueMatches(meta,issue) {
  const refs=meta.closingIssuesReferences?.nodes;
  return Array.isArray(refs)&&refs.length===1&&refs[0].number===issue.number&&refs[0].repository?.nameWithOwner===repo;
}
export function mergeReviewEligible(pr,issue,reviews,meta) {
  return closingIssueMatches(meta,issue)&&independentReview(reviews,pr)&&!blockingReview(reviews)&&
    meta.reviewDecision!=='CHANGES_REQUESTED'&&Array.isArray(meta.reviewThreads?.nodes)&&
    meta.reviewThreads.nodes.every(t=>t.isResolved===true);
}
async function finalMergeEligible(pr,issue,tip) {
  const currentIssue=await gh('/issues/'+issue.number);
  if(!copilotAssigned(currentIssue)||!await approved(currentIssue)) return false;
  const reviews=await paged('/pulls/'+pr.number+'/reviews');
  const meta=await pullMeta(pr,true);
  if(!mergeReviewEligible(pr,issue,reviews,meta)) return false;
  const fresh=await verifyFresh(pr);
  return samePolicyHead(pr,fresh)&&fresh.draft===false&&fresh.mergeable===true&&await liveTip()===tip;
}

// Use documented native APIs rather than an opaque CLI exit code. The
// workflow token has pull-requests:write; retain user token for agent assignment.
export async function markReady(pr, mutate, read) {
  if(!pr.node_id) throw new Error('Missing PR node identity');
  const result=await mutate(pr.node_id);
  if(result?.errors?.length || result?.data?.markPullRequestReadyForReview?.pullRequest?.isDraft!==false)
    throw new Error('markPullRequestReadyForReview failed: '+(result?.errors?.map(e=>e.type||'GRAPHQL_ERROR').join(',')||'unconfirmed'));
  const fresh=await read();
  if(fresh.state!=='open'||fresh.draft!==false||fresh.head.sha!==pr.head.sha)
    throw new Error('Ready transition not confirmed on expected head');
}
async function ready(pr) {
  await markReady(pr,id=>request('/graphql',{method:'POST',body:{
    query:'mutation($id:ID!){markPullRequestReadyForReview(input:{pullRequestId:$id}){pullRequest{isDraft}}}',
    variables:{id}
  }}),()=>gh('/pulls/'+pr.number));
}

// Only explicit, thread-specific evidence from the latest exact-head independent
// Copilot review qualifies. An old line or a generic approval is not a verdict.
export function reviewThreadDecision(thread, reviews, pr) {
  if (thread.isResolved === true) return 'resolved';
  const comments = thread.comments;
  if (!thread.id || !comments || !Array.isArray(comments.nodes) ||
      comments.totalCount !== comments.nodes.length || !comments.nodes.length ||
      typeof thread.isOutdated !== 'boolean' || thread.isResolved !== false) return 'uncertain';
  const original = comments.nodes[0];
  const trusted = c => c.author?.login === 'copilot-pull-request-reviewer' ||
    c.author?.login === 'copilot-pull-request-reviewer[bot]';
  const coding = c => ['copilot-swe-agent','copilot-swe-agent[bot]'].includes(c.author?.login);
  if (!trusted(original) || comments.nodes.some(c => !trusted(c) && !coding(c))) return 'human';
  if (!original.isCopilotCodeReview || !original.url || !original.createdAt ||
      !original.originalCommit?.oid || !original.body) return 'uncertain';
  const url = original.url;
  const prefix = 'https://github.com/' + repo + '/pull/' + pr.number + '#discussion_r';
  if (!url.startsWith(prefix) || !/^\d+$/.test(url.slice(prefix.length))) return 'uncertain';
  const latest = reviews.filter(r => r.commit_id === pr.head.sha &&
    r.user?.id === reviewer && r.user?.id !== pr.user.id &&
    r.user?.id !== coder && ['COMMENTED','APPROVED','CHANGES_REQUESTED','DISMISSED'].includes(r.state))
    .sort((a,b) => b.id-a.id)[0];
  if (!latest || !['COMMENTED','APPROVED'].includes(latest.state) ||
      !Number.isFinite(Date.parse(latest.submitted_at)) ||
      !Number.isFinite(Date.parse(original.createdAt))) return 'uncertain';
  // Inline findings can be created in the same second as their review.
  if (!thread.isOutdated && original.originalCommit.oid === pr.head.sha) return 'actionable';
  if (Date.parse(latest.submitted_at) <= Date.parse(original.createdAt)) return 'uncertain';
  const body = latest.body ?? '';
  const sections = [...body.matchAll(/<details(?: open)?\s*>\s*<summary><strong>([^<]+)<\/strong><\/summary>([\s\S]*?)<\/details>/g)];
  const link = '](' + url + ')';
  const occurrences = sections.filter(x => x[2].includes(link));
  const explicitlyResolved = occurrences.length === 1 &&
    /^\d+ resolved since last review$/.test(occurrences[0][1]) &&
    body.split(link).length === 2;
  if (thread.isOutdated && original.originalCommit.oid !== pr.head.sha &&
      explicitlyResolved && /^<!-- ccr-overview-v2 -->[^\S\n]*\n\s*### 🟢 Approval recommended[^\S\n]*\n/.test(body) &&
      /(?:^|\n)(?:There are no active review issues|No active review issues were identified)\b/.test(body) &&
      !blockingReview(reviews)) return 'verified';
  // A fresh finding still merits the ordinary coding repair. Old findings that
  // a reviewer merely lists as open are not proof of either a defect or a fix.
  if (!thread.isOutdated || occurrences.some(x =>
      /^\d+ open issues?$/.test(x[1]) &&
      x[2].split('\n').some(line => line.includes(link) && / · New\s*$/.test(line)))) return 'actionable';
  return 'uncertain';
}

export async function resolveVerifiedThread(pr, id, { refresh, mutate, read }) {
  const before = await refresh();
  const thread = before.threads.find(t => t.id === id);
  if (!before.eligible || !thread || reviewThreadDecision(thread,before.reviews,pr) !== 'verified')
    throw new Error('Review resolution evidence changed; retain thread');
  const result = await mutate(id);
  const resolved = result?.data?.resolveReviewThread?.thread;
  if (result?.errors?.length || resolved?.id !== id || resolved?.isResolved !== true)
    throw new Error('Review thread resolution not confirmed');
  const after = await read();
  if (after.headRefOid !== pr.head.sha ||
      !after.reviewThreads.nodes.some(t => t.id === id && t.isResolved === true))
    throw new Error('Review thread readback not confirmed on expected head');
}

async function pullMeta(pr, detailed = false) {
  const result = await request('/graphql', { method: 'POST', body: {
    query: 'query($n:Int!){repository(owner:"farbotkol",name:"butterbox"){pullRequest(number:$n){headRefOid reviewDecision closingIssuesReferences(first:20){totalCount nodes{number repository{nameWithOwner}}} reviewThreads(first:100){totalCount nodes{id isResolved isOutdated ' + (detailed ? 'path line originalLine comments(first:30){totalCount nodes{id url body createdAt isCopilotCodeReview author{login} originalCommit{oid}}}' : '') + '}}}}}',
    variables: { n: pr.number },
  }});
  const meta = result.data?.repository?.pullRequest;
  if (result.errors?.length || !meta || meta.headRefOid !== pr.head.sha ||
    meta.closingIssuesReferences?.totalCount !== meta.closingIssuesReferences?.nodes?.length ||
    meta.reviewThreads?.totalCount !== meta.reviewThreads?.nodes?.length)
    throw new Error('PR links, reviews or head changed; retry next cycle');
  return meta;
}

async function reconciliationSnapshot(pr) {
  const fresh = await confirmAllGates(pr);
  const reviews = await paged('/pulls/' + pr.number + '/reviews');
  const meta = await pullMeta(pr,true);
  return { reviews, threads: meta.reviewThreads.nodes,
    eligible: Boolean(fresh && fresh.draft===false && fresh.mergeable===true &&
      fresh.base.sha===pr.base.sha && independentReview(reviews,pr) &&
      !blockingReview(reviews) && meta.reviewDecision!=='CHANGES_REQUESTED') };
}

// Verification reservations are independent of coding repair requests. Count
// the legacy #391 marker as the first attempt, including on already stalled PRs.
const verificationActor = 41898282;
export function verificationDecision({comments,head,now,pending=false}) {
  const marker = '<!-- butterbox-review-verification:' + head + ' -->';
  const escalation = '<!-- butterbox-review-verification-exhausted:' + head + ' -->';
  const own = comments.filter(c => c.user?.id === verificationActor);
  const attempts = own.filter(c => c.body?.startsWith(marker+'\n'));
  if (pending) return {state:'pending',attempts:attempts.length};
  const times = attempts.map(c=>Date.parse(c.created_at));
  if (!Number.isFinite(now) || times.some(t=>!Number.isFinite(t)||t>now))
    return {state:'uncertain',attempts:attempts.length};
  if (times.length && now-Math.max(...times)<15*60000)
    return {state:'pending',attempts:attempts.length};
  if (attempts.length>=3) return {
    state:own.some(c=>c.body?.startsWith(escalation+'\n'))?'escalated':'exhausted',
    attempts:attempts.length
  };
  return {state:'request',attempts:attempts.length};
}

async function requestThreadVerification(pr, ids) {
  const marker = '<!-- butterbox-review-verification:' + pr.head.sha + ' -->';
  const comments = await paged('/issues/' + pr.number + '/comments');
  const fresh = await verifyFresh(pr);
  if (fresh.base.sha !== pr.base.sha) return false;
  const pending = fresh.requested_reviewers?.some(r => r.id === reviewer || r.login === 'copilot-pull-request-reviewer[bot]');
  const decision = verificationDecision({comments,head:pr.head.sha,now:Date.now(),pending});
  console.log('REVIEW_THREAD_VERIFICATION_'+decision.state.toUpperCase()+' PR #'+pr.number+' head '+pr.head.sha+' attempts '+decision.attempts);
  if (decision.state !== 'request' && decision.state !== 'exhausted') return false;
  // Re-evaluate individual threads and all existing gates immediately before
  // reserving a review or escalating; never act on a stale set of findings.
  const snapshot = await reconciliationSnapshot(pr);
  if (!snapshot.eligible) return false;
  const outstanding = snapshot.threads.filter(t=>reviewThreadDecision(t,snapshot.reviews,pr)==='uncertain');
  if (!outstanding.length || outstanding.some(t=>!ids.includes(t.id))) return false;
  const links = outstanding.map(t=>{
    const url=t.comments?.nodes?.[0]?.url;
    const prefix='https://github.com/'+repo+'/pull/'+pr.number+'#discussion_r';
    return url?.startsWith(prefix) && /^\d+$/.test(url.slice(prefix.length)) ? url : t.id;
  });
  const current = await verifyFresh(pr);
  if (current.base.sha !== pr.base.sha ||
      current.requested_reviewers?.some(r=>r.id===reviewer||r.login==='copilot-pull-request-reviewer[bot]')) return false;
  if (decision.state === 'exhausted') {
    const body='<!-- butterbox-review-verification-exhausted:'+pr.head.sha+' -->\n@farbotkol Three independent verification requests have been reserved for this commit without sufficient individual review evidence. Please verify these outstanding findings before resolving them. Protected merge remains blocked; unrelated eligible work may continue.\n'+links.join('\n');
    const saved=await gh('/issues/'+pr.number+'/comments','POST',{body});
    if(saved?.user?.id!==verificationActor||saved.body!==body) throw new Error('Review verification escalation not confirmed');
    console.log('REVIEW_THREAD_VERIFICATION_ESCALATED PR #'+pr.number+' head '+pr.head.sha);
    return false; // Escalation is not product progress; allow other dispatch.
  }
  // Reserve before the API call: ambiguous failures consume a bounded slot,
  // rather than repeatedly dispatching an unconfirmed request.
  const body=marker+'\nIndependent re-review request '+(decision.attempts+1)+'/3: verify each outstanding automated finding on this exact head and explicitly identify individually resolved findings. Do not treat general approval as sufficient.\n'+links.join('\n');
  const saved=await gh('/issues/'+pr.number+'/comments','POST',{body});
  if(saved?.user?.id!==verificationActor||saved.body!==body) throw new Error('Review verification reservation not confirmed');
  const reserved=await verifyFresh(pr);
  if(reserved.base.sha!==pr.base.sha) return false;
  if(reserved.requested_reviewers?.some(r=>r.id===reviewer||r.login==='copilot-pull-request-reviewer[bot]')) return false;
  await gh('/pulls/'+pr.number+'/requested_reviewers','POST',{reviewers:['copilot-pull-request-reviewer[bot]']},auth.user);
  return true;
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
  if (!await approved(issue) || !copilotAssigned(issue)) {
    logDecision(pr,'AUTHORIZATION_OR_DEPENDENCY_BLOCKED',{issue:issue.number});return false;
  }
  const scope = productScope(issue, undefined, standingPolicyDigest);
  if (!scope) throw new Error('Missing standing scope');
  const runs=await branchRuns(pr);
  const writer=writerState(runs,pr);
  if(writer!=='stopped') {
    logDecision(pr,'NATIVE_WRITER_'+writer.toUpperCase());
    if(writer==='unknown') await recordDeliveryWait(pr,'writer-unknown','Native session stop is not proven');
    return false;
  }
  await clearDeliveryWaits(pr,['writer-unknown']);
  if(pr.changed_files===0) {
    if(pr.draft) return followup(pr,issue,runs,'resume','Resume implementation from current Development. The existing PR contains no product changes. Recheck sequencing and do not overwrite other work.');
    throw new Error('Empty product PR cannot advance');
  }
  scopedProductFiles(scope, await readProductDiff(paged, gh, pr));
  const head = pr.head.sha;
  const ci=await deliveryCI(pr);
  logDecision(pr,'CI_'+ci.outcome.toUpperCase(),{head,states:ci.states,mergeable:pr.mergeable});
  await clearDeliveryWaits(pr,clearedCIWaits(ci));
  if(ci.outcome==='approval') return recordDeliveryWait(pr,'workflow-approval','Exact-head checks awaiting approval');
  if(ci.outcome==='waiting') return false;
  if(ci.outcome==='repair') {
    const native=runs.filter(r=>r.name==='Agent Merge on PR #'+pr.number);
    const comments=await paged('/issues/'+pr.number+'/comments');
    const decision=repairDecision({runs,comments,now:Date.now(),limits:nativeLimits(process.env),head});
    if(decision==='unconfirmed'||decision==='exhausted') return recordDeliveryWait(pr,'repair-'+decision,'Native repair '+decision+'; no competing writer started');
    if(decision!=='request') {
      console.log('NATIVE_RECOVERY_'+decision.toUpperCase()+' PR #'+pr.number);
      return false;
    }
    if(!pr.draft && !native.length && !comments.some(c=>c.user?.id===owner && (c.body?.includes('butterbox-recovery:') || /^@copilot\b/i.test(c.body ?? '')))) {
      if(!await confirmRepair(pr,'ci')) return false;
      await agentMerge(pr);
      return true;
    }
    return followup(pr,issue,runs,'ci','Repair failed CI or merge conflicts on exact head '+head+'. Inspect failed GitHub Actions logs and reproduce failures. Do not weaken tests.');
  }
  if(ci.outcome==='blocked') return recordDeliveryWait(pr,ci.missing.length?'ci-missing':'ci-non-success',JSON.stringify(ci.states),ci.missing);
  if(ci.outcome==='mergeability') return recordDeliveryWait(pr,'mergeability-unknown','GitHub has not confirmed mergeability');
  // Repair exhaustion/unconfirmed reservations are not cleared by green CI:
  // the same repair budget may still block independent review remediation.
  if(pr.draft) {
    return protectedTransition(pr,'ready',{
      validate:async fresh=>fresh.draft&&closingIssueMatches(await pullMeta(pr),issue),
      mutate:async()=>{await ready(pr);logDecision(pr,'READY_FOR_NATIVE_REVIEW');return true;}
    });
  }
  const tip=await liveTip();
  if(!await ancestry(pr.base.sha,tip)) throw new Error('Reported base is not on live Development');
  const relation = await gh('/compare/' + tip + '...' + head);
  if (!Number.isSafeInteger(relation.behind_by)) throw new Error('Missing base comparison');
  if (relation.behind_by > 0) {
    const gated=await confirmAllGates(pr);
    if(!gated||await liveTip()!==tip) return false;
    await gh(path + '/update-branch', 'PUT', { expected_head_sha: head }, auth.user);
    console.log('PR #' + pr.number + ' updated against Development; retest new head');
    return false;
  }
  const reviews = await paged(path + '/reviews');
  const meta = await pullMeta(pr,true);
  const refs = meta.closingIssuesReferences.nodes;
  if (refs.length !== 1 || refs[0].number !== issue.number || refs[0].repository.nameWithOwner !== repo)
    throw new Error('PR must close exactly its authorized issue');
  if (!independentReview(reviews, pr)) {
    if (!pr.requested_reviewers?.some(r => r.id === reviewer || r.login === 'copilot-pull-request-reviewer[bot]')) {
      await protectedTransition(pr,'review',{
        validate:async fresh=>!fresh.draft&&closingIssueMatches(await pullMeta(pr),issue),
        mutate:()=>gh(path+'/requested_reviewers','POST',{reviewers:['copilot-pull-request-reviewer[bot]']},auth.user)
      });
    }
    console.log('PR #' + pr.number + ' waiting for native code review on ' + head);
    return false;
  }
  if (blockingReview(reviews) || meta.reviewDecision === 'CHANGES_REQUESTED') {
    return followup(pr,issue,runs,'review','Address actionable blocking review findings. Do not dismiss reviews or resolve unaddressed findings. Report unresolved blockers.');
  }
  const outstandingThreads = meta.reviewThreads.nodes.filter(t => !t.isResolved)
    .map(t => ({id:t.id, decision:reviewThreadDecision(t,reviews,pr)}));
  for (const t of outstandingThreads)
    console.log('REVIEW_THREAD_'+t.decision.toUpperCase()+' PR #'+pr.number+' thread '+t.id+' head '+head);
  if (outstandingThreads.some(t => t.decision === 'actionable'))
    return followup(pr,issue,runs,'review','Address actionable blocking review findings. Do not dismiss reviews or resolve unaddressed findings. Report unresolved blockers.');
  if (outstandingThreads.length) {
    // Disarm native Agent Merge before any reconciliation operation, as it
    // could otherwise start a competing writer after the inventory check.
    const agentPath='/agents/repos/'+repo+'/pulls/'+pr.number+'/agent-merge';
    if(await request(agentPath,{token:auth.user,missing:true})!==null) {
      await verifyFresh(pr);
      await request(agentPath,{method:'DELETE',token:auth.user});
      if(await request(agentPath,{token:auth.user,missing:true})!==null) throw new Error('Agent Merge disarm unconfirmed');
      return true;
    }
    const verified = outstandingThreads.find(t => t.decision === 'verified');
    if (verified) {
      try {
        await resolveVerifiedThread(pr,verified.id,{
          refresh:()=>reconciliationSnapshot(pr),
          mutate:id=>request('/graphql',{method:'POST',body:{
            query:'mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{id isResolved}}}',
            variables:{id}
          }}),
          read:()=>pullMeta(pr,true)
        });
        console.log('REVIEW_THREAD_RESOLVED PR #'+pr.number+' thread '+verified.id+' head '+head);
      } catch (error) {
        console.log('REVIEW_THREAD_RESOLUTION_FAILED PR #'+pr.number+' thread '+verified.id+' head '+head);
        throw error;
      }
      return true; // Re-evaluate all existing merge gates on the next cycle.
    }
    const uncertain = outstandingThreads.filter(t => t.decision === 'uncertain');
    if (uncertain.length) return requestThreadVerification(pr,uncertain.map(t=>t.id));
    logDecision(pr,'HUMAN_REVIEW_THREAD_BLOCKED');
    return false; // Human conversations require human disposition.
  }
  const agentPath='/agents/repos/'+repo+'/pulls/'+pr.number+'/agent-merge';
  if(await request(agentPath,{token:auth.user,missing:true})!==null) {
    await verifyFresh(pr);
    await request(agentPath,{method:'DELETE',token:auth.user});
    if(await request(agentPath,{token:auth.user,missing:true})!==null) throw new Error('Agent Merge disarm unconfirmed');
    return true;
  }
  const merged=await protectedTransition(pr,'merge',{
    validate:()=>finalMergeEligible(pr,issue,tip),
    mutate:()=>gh(path+'/merge','PUT',{sha:head,merge_method:'squash'})
  });
  if(!merged) {logDecision(pr,'FINAL_MERGE_EVIDENCE_CHANGED');return false;}
  if (merged?.merged !== true || !sha(merged.sha)) throw new Error('GitHub did not confirm merge');
  console.log('MERGED PR #' + pr.number + ' for issue #' + issue.number + ' at ' + merged.sha);
  // Native closing references on the default branch normally close the issue.
  // No custom acceptance or deployment ledger is required.
  const currentIssue = await gh('/issues/' + issue.number);
  if (currentIssue.state === 'open') {
    const confirmed = await gh(path);
    if (confirmed.merged && confirmed.head.sha === head && confirmed.merge_commit_sha === merged.sha &&
        closingIssueMatches(await pullMeta(confirmed),issue)&&await approved(currentIssue))
      await gh('/issues/' + issue.number, 'PATCH', { state: 'closed', state_reason: 'completed' });
  }
  return true;
}

export async function collectWriterActivity(issues,linked,{runs,comments,report}) {
  const activity=new Map();
  for(const issue of issues.filter(copilotAssigned)) for(const pr of linked.get(issue.number)??[]) {
    if(activity.has(pr.number)) continue;
    let inventory;
    try {
      inventory=await runs(pr);
      activity.set(pr.number,writerActivity(pr,inventory,await comments(pr)));
    } catch(error) {
      // Preserve a known active writer even if the comment request failed.
      const known=inventory?writerActivity(pr,inventory,[]):{active:false,last:0};
      activity.set(pr.number,{...known,unknown:true});
      report(pr,error);
    }
  }
  return activity;
}
export async function main() {
  if (process.env.GITHUB_REPOSITORY !== repo || !auth.read || !auth.user)
    throw new Error('Missing repository identity or existing Copilot user token');
  peerInventory=createPeerInventory({list:()=>paged('/pulls?state=open&base='+encodeURIComponent(base)),files:coordinationFiles});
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
    } catch (error) { throw new Error('Cannot establish complete PR linkage: #' + row.number + ': ' + error.message); }
  }
  const ordered=[...issues].sort((a,b)=>queuePriority(a).minor-queuePriority(b).minor||a.number-b.number);
  const outstanding=ordered.filter(i=>copilotAssigned(i)||linked.has(i.number));
  const scopes=new Map();
  for(const issue of outstanding) {
    const matches=linked.get(issue.number)??[];
    const pr=matches.length===1?matches[0]:null;
    const actual=pr?.changed_files>0
      ? scopedProductFiles(productScope(issue,undefined,standingPolicyDigest),await readProductDiff(paged,gh,pr))
      : null;
    scopes.set(issue.number,effectivePaths(contextPaths(issue),actual));
  }
  const paths=issue=>scopes.get(issue.number)??contextPaths(issue);
  // An empty draft is queued, not a competing product writer. It waits for
  // earlier overlapping work, but must not block an already implemented PR.
  const hasProduct=issue=>(linked.get(issue.number)??[]).some(p=>p.changed_files>0);
  const earlierConflict=issue=>outstanding.some(other=>other.number!==issue.number &&
    queuePriority(other).minor<queuePriority(issue).minor &&
    (!hasProduct(issue)||hasProduct(other)||!linked.has(other.number)) &&
    scopeConflict(paths(issue),paths(other)));
  const eligible=[];
  for (const issue of ordered) {
    const matches=linked.get(issue.number)??[];
    if(matches.length!==1||matches[0].closingRefCount!==1) {
      if(copilotAssigned(issue)||matches.length) console.log('Issue #'+issue.number+' PR_LINKAGE_WAIT '+matches.length);
      continue;
    }
    if(earlierConflict(issue)) { console.log('Issue #'+issue.number+' waiting for earlier overlapping story'); continue; }
    eligible.push({pr:matches[0],issue});
  }
  const advanced=await advanceBatch(eligible,({pr,issue})=>advance(pr,issue));
  const activity=advanced?new Map():await collectWriterActivity(issues,linked,{
    runs:branchRuns,comments:pr=>paged('/issues/'+pr.number+'/comments'),
    report:(pr,error)=>logDecision(pr,'WRITER_INVENTORY_UNKNOWN',{reason:diagnostic(error.message)})
  });
  const occupied=freshWork(issues,linked,Date.now(),activity);
  console.log('DELIVERY_SUMMARY '+JSON.stringify({eligible:eligible.map(x=>x.pr.number),advanced,occupied,capacity:2}));
  if(advanced) return; // Re-read base and queue next cycle before assigning.
  if (occupied >= 2) {
    console.log('Two recent native assignments; no new assignment this cycle');
    return;
  }
  const candidates = issues.filter(i => i.assignees?.length === 0 && !linked.has(i.number))
    .sort((a, b) => queuePriority(a).minor - queuePriority(b).minor || a.number - b.number);
  for (const row of candidates) {
    const issue = await gh('/issues/' + row.number);
    if (issue.assignees?.length !== 0 || !await approved(issue) || outstanding.some(other=>scopeConflict(contextPaths(issue),paths(other)))) continue;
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
