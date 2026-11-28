import { development, isSha } from './handoff.mjs';

const bot = 41898282;
const repositoryName = 'farbotkol/butterbox';
const allowed = new Set([
  '.github/workflows/ci.yml',
  '.github/workflows/fast-database-candidate.yml',
  '.github/workflows/product-criteria.yml',
  '.github/workflows/change-aware-browser.yml',
]);

export function eligibleApproval(run, pr, repository) {
  return repository === repositoryName && Number.isSafeInteger(pr?.number) && pr.number > 0 &&
    pr.state === 'open' && pr.merged === false &&
    pr.base?.ref === development && pr.base.repo?.full_name === repository &&
    pr.head?.repo?.full_name === repository && pr.head.ref?.startsWith('copilot/') &&
    isSha(pr.head.sha) && Number.isSafeInteger(run?.id) && run.id > 0 &&
    run.event === 'pull_request' && run.status === 'completed' && run.conclusion === 'action_required' &&
    run.actor?.id === bot && run.actor.login === 'github-actions[bot]' &&
    run.repository?.full_name === repository && run.head_repository?.full_name === repository &&
    run.head_sha === pr.head.sha && run.head_branch === pr.head.ref &&
    allowed.has(run.path) && Array.isArray(run.pull_requests) &&
    run.pull_requests.every(pull => pull.number === pr.number) &&
    Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0;
}

// Only called inside the verified, stopped-writer acceptance lifecycle.
// Never approve an arbitrary PR, a deployment environment, or a changed head.
export async function approveWorkflowRuns({ gh, pr, lease, repository, confirm, report }) {
  const head = pr.head.sha;
  const response = await gh('/actions/runs?head_sha=' + head + '&event=pull_request&per_page=100');
  if (!Array.isArray(response.workflow_runs) || response.total_count !== response.workflow_runs.length ||
      new Set(response.workflow_runs.map(run => run.id)).size !== response.workflow_runs.length)
    throw new Error('Incomplete exact-head workflow approval inventory');
  const latest = new Map();
  for (const run of response.workflow_runs.sort((a, b) => b.id - a.id)) {
    if (run.head_sha === head && run.head_branch === pr.head.ref && allowed.has(run.path) && !latest.has(run.path))
      latest.set(run.path, run);
  }
  let pending = false;
  for (const run of latest.values()) {
    if (!eligibleApproval(run, pr, repository)) continue;
    await confirm();
    const fresh = await gh('/actions/runs/' + run.id);
    if (!eligibleApproval(fresh, pr, repository) || fresh.id !== run.id ||
        fresh.path !== run.path || fresh.run_attempt !== run.run_attempt) continue;
    await confirm();
    const label = 'issue #' + lease.issue + ' PR #' + pr.number + ' head ' + head + ' run ' + run.id;
    try {
      await gh('/actions/runs/' + run.id + '/approve', 'POST');
    } catch (error) {
      // A rejected or ambiguous approval is never a successful approval.
      // Let the existing controller continue with its native merge gates.
      if (![403, 404, 409, 422].includes(error.status)) throw error;
      report('WORKFLOW_APPROVAL_BLOCKED ' + label + ' HTTP ' + error.status);
      continue;
    }
    const observed = await gh('/actions/runs/' + run.id);
    if (observed.id !== run.id || observed.head_sha !== head || observed.path !== run.path)
      throw new Error('Workflow approval identity changed');
    report('WORKFLOW_APPROVAL_REQUESTED ' + label + ' · observed ' + observed.status + '/' + observed.conclusion);
    pending = true;
  }
  return pending;
}
