import { acceptanceIssues, closedByController, firstAcceptanceCompleted, issueDigest, ownerId } from './acceptance.mjs';
import { ownerApprovedQueueLabels, requiredQueueLabels } from './queue.mjs';

const marker = '<!-- butterbox-autonomy-reconciled:v1 -->';
const completed = issue => issue.state === 'closed' && issue.state_reason === 'completed';
const validNumber = number => Number.isSafeInteger(number) && number > 0;

export function resolveDependencyMode(value) {
  if (!value || value === 'legacy') return 'legacy';
  if (value === 'native') return value;
  throw new Error('Invalid BUTTERBOX_DEPENDENCY_MODE');
}

function declaredBlockers(issue) {
  const body = (issue.body ?? '').split(marker)[0];
  const declarations = [...body.matchAll(/^(?:Parent: #[1-9]\d*\.[^\r\n]*? )?Dependencies:[ \t]*([^\r\n]*)/gim)];
  if (declarations.length !== 1) return null;
  const value = declarations[0][1].trim().replace(/\.$/, '');
  if (/^none(?: within epic)?$/i.test(value)) return [];
  if (!/^#[1-9]\d*(?:, *#[1-9]\d*)*$/.test(value)) return null;
  const numbers = value.split(',').map(ref => Number(ref.trim().slice(1)));
  return numbers.every(number => validNumber(number) && number !== issue.number) &&
    new Set(numbers).size === numbers.length ? numbers : null;
}

function productDeliveryRecorded(issue, events) {
  if (!closedByController(issue, events)) return false;
  const parts = (issue.body ?? '').split('\n\n' + marker + '\n\n');
  if (parts.length !== 2 || !parts[1].startsWith('Issue #' + issue.number + ' · lease actions_')) return false;
  const audit = parts[1];
  const pr = /^PR #[1-9]\d* · head [0-9a-f]{40} · squash [0-9a-f]{40} · independent AI acceptance comment [1-9]\d* · issue digest ([0-9a-f]{64})$/m.exec(audit);
  return pr?.[1] === issueDigest(issue) &&
    /^Development deployment \S+ · status [1-9]\d* · https:\/\/\S+$/m.test(audit) &&
    ['verify', 'database-smoke', 'product-criteria'].every(check => audit.split('\n').some(line =>
      new RegExp('^' + check + ' https://github\\.com/farbotkol/butterbox/actions/runs/\\d+/job/\\d+$').test(line))) &&
    /^Reconciliation https:\/\/github\.com\/farbotkol\/butterbox\/actions\/runs\/\d+$/m.test(audit);
}

export async function readQueueApproval({ number, gh, paged, repository, dependencyMode }) {
  const path = '/issues/' + number;
  const [issue, events, blockers] = await Promise.all([
    gh(path), paged(path + '/events'), paged(path + '/dependencies/blocked_by'),
  ]);
  if (issue.number !== number || issue.pull_request || !Array.isArray(issue.labels) ||
      !Array.isArray(issue.assignees) || !Number.isFinite(Date.parse(issue.updated_at)) ||
      blockers.some(row => !validNumber(row.number) || !['open', 'closed'].includes(row.state)))
    throw new Error('Incomplete canonical issue or dependency evidence for #' + number);
  const authorized = ownerApprovedQueueLabels(events, ownerId, issue, dependencyMode) &&
    requiredQueueLabels(dependencyMode).every(label => issue.labels.some(row => row.name.toLowerCase() === label));
  if (!authorized || !blockers.every(completed)) return { issue, approved: false };
  if (dependencyMode === 'legacy') return { issue, approved: true };

  const expected = declaredBlockers(issue);
  const repositoryUrl = 'https://api.github.com/repos/' + repository;
  if (!expected || blockers.length !== expected.length || new Set(blockers.map(row => row.number)).size !== blockers.length ||
      blockers.some(row => !expected.includes(row.number) || row.repository_url !== repositoryUrl ||
        row.pull_request || !validNumber(row.id))) return { issue, approved: false };

  // A completed state alone does not establish delivery. Read the canonical
  // issue and latest close/reopen event recorded by the existing handoff.
  for (const blocker of blockers) {
    const blockerPath = '/issues/' + blocker.number;
    const [canonical, history] = await Promise.all([gh(blockerPath), paged(blockerPath + '/events')]);
    const delivered = canonical.number === blocker.number && canonical.id === blocker.id &&
      canonical.repository_url === repositoryUrl && !canonical.pull_request && completed(canonical) &&
      (acceptanceIssues.includes(canonical.number)
        ? firstAcceptanceCompleted(canonical, history, canonical.number)
        : productDeliveryRecorded(canonical, history));
    if (!delivered) return { issue, approved: false };
  }
  return { issue, approved: true };
}
