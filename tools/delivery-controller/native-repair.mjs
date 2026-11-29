// Native repair is opt-in at deployment; a lease must finish before changing modes.
export function repairMode(value) {
  const mode = value || 'legacy';
  if (!['native', 'legacy', 'disabled'].includes(mode)) throw new Error('Invalid BUTTERBOX_REPAIR_MODE');
  return mode;
}

const checks = new Set(['verify', 'database-smoke', 'product-criteria', 'database', 'targeted']);

export function hasFailedCI(rows, head) {
  const latest = new Map();
  for (const row of [...rows].sort((a,b) => b.id - a.id)) {
    if (row.head_sha === head && row.app?.id === 15368 && checks.has(row.name) && !latest.has(row.name))
      latest.set(row.name, row);
  }
  return [...latest.values()].some(row => row.status === 'completed' && ['failure','timed_out'].includes(row.conclusion));
}

// Read back the configuration after enrollment; never silently fall back to a second writer.
export async function nativeRepair({ pr, lease, checks: evidence, failure, confirm, agentMerge, report }) {
  if (failure) {
    report('NATIVE_REPAIR_BLOCKED independent acceptance requires separate remediation #' + lease.issue);
    return 'waiting';
  }
  if (!hasFailedCI(evidence.check_runs, pr.head.sha)) return 'waiting';
  await confirm();
  const configuration = await agentMerge(pr.number, 'GET');
  if (configuration !== null) {
    if (JSON.stringify(configuration.allowed_actions) !== '["fix_ci"]')
      throw new Error('Unexpected native Agent Merge configuration; retain lease');
    return 'waiting';
  }
  await confirm();
  const enrolled = await agentMerge(pr.number, 'PUT', { allowed_actions: ['fix_ci'] });
  if (JSON.stringify(enrolled?.allowed_actions) !== '["fix_ci"]')
    throw new Error('Native Agent Merge enrollment not confirmed; retain lease');
  report('NATIVE_REPAIR_ENROLLED #' + lease.issue + ' PR #' + pr.number + ' head ' + pr.head.sha);
  return 'started';
}
