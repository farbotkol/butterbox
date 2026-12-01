import { parseAcceptanceCriteria, isManagedFile } from '../agent-evidence/evidence.mjs';
import { isSha } from './handoff.mjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// The scheduled controller loads this from its trusted Development checkout,
// never from the product PR. A lease pins the exact policy bytes.
const policyBytes = readFileSync(new URL('../../.github/autonomy-policy.json', import.meta.url));
const policy = JSON.parse(policyBytes);
export const standingPolicyDigest = createHash('sha256').update(policyBytes).digest('hex');
const inArea = (path, area) => path === area || path.startsWith(area + '/');
const areas = [...policy.automaticPaths, ...policy.conditionalPaths];
if (policy.version !== 1 || !areas.length || new Set(areas).size !== areas.length ||
    areas.some(area => !/^(?:src|tests|docs|public|supabase\/(?:migrations|tests))(?:\/[a-zA-Z0-9_-]+)*$/.test(area)) ||
    policy.migration.newFilesOnly !== true || policy.migration.requireIndependentReview !== true ||
    JSON.stringify(policy.migration.requiredChecks) !== '["database","targeted"]' ||
    typeof policy.reviewCriterion !== 'string' || !policy.reviewCriterion.trim())
  throw new Error('Invalid standing autonomy policy; fail closed');

export const standingPolicyPrompt = 'The repository standing policy authorizes necessary technical changes within the listed areas, even when the issue names narrower work areas. ' +
  'The original story requirements are fixed. Read .github/autonomy-policy.json. Protected paths and governance are excluded. ' +
  'Database changes must be new backward-compatible migration files, preserve data and existing access controls, and include relevant database, concurrency and denial tests. ' +
  'No destructive SQL, privilege or access-policy changes, production changes, unrelated work or test weakening.';

export const standingMigrationChecks = [...policy.migration.requiredChecks];
export function standingPath(path) {
  return validPath(path) && areas.some(area => inArea(path, area)) &&
    !policy.protectedPaths.some(area => inArea(path.toLowerCase(), area.toLowerCase())) &&
    !policy.protectedPrefixes.some(prefix => path.toLowerCase().startsWith(prefix.toLowerCase()));
}

// Conservative pre-screen, NOT a SQL parser or a substitute for independent
// review. Unknown/truncated migrations and edits to migration history fail closed.
function safeMigration(file) {
  if (!/^supabase\/migrations\/\d{14}_[a-zA-Z0-9_]+\.sql$/.test(file.filename) ||
      file.status !== 'added' || file.previous_filename || file.deletions !== 0 ||
      !Number.isSafeInteger(file.additions) || file.additions <= 0 ||
      typeof file.patch !== 'string' || !file.patch.startsWith('@@ ')) return false;
  const lines = file.patch.split('\n').filter(line => line.startsWith('+'));
  if (lines.length !== file.additions) return false;
  const sql = lines.map(line => line.slice(1)).join('\n');
  if (!/\b(?:create\s+(?:or\s+replace\s+)?(?:function|table|index|unique\s+index|view|type)|alter\s+table\b)/i.test(sql)) return false;
  if (/\b(?:drop|truncate|grant|revoke|execute|set\s+role|reset\s+role|create\s+policy|alter\s+policy|disable\s+row\s+level\s+security|no\s+force\s+row\s+level\s+security|alter\s+role|create\s+role|owner\s+to)\b/i.test(sql)) return false;
  return true;
}

const pathPattern = /^(?:src|tests|docs|public|supabase\/(?:migrations|tests))\/[a-zA-Z0-9_./-]+$/;
export const validPath = path => typeof path === 'string' && pathPattern.test(path) &&
  !path.split('/').some(part => part === '.' || part === '..' || !part) && !isManagedFile(path) && !/^(?:src\/(?:middleware|proxy)\.|docs\/agent-work\/|tests\/(?:delivery-controller|agent-evidence|ci-repair|phase2))/i.test(path);
const overlaps = (a, b) => a === b || a.startsWith(b + '/') || b.startsWith(a + '/') ||
  (a.startsWith('supabase/') && b.startsWith('supabase/'));

export function productScope(issue, plannedPaths, policyDigest) {
  // Reconciliation appends an audit record, not new authorised scope or criteria.
  // Only closed completed issues may use the original body for replay; acceptance
  // still independently verifies the digest, closure actor, evidence and writer.
  const body = issue.state === 'closed' && issue.state_reason === 'completed'
    ? (issue.body ?? '').split('\n\n<!-- butterbox-autonomy-reconciled:v1 -->')[0]
    : (issue.body ?? '');
  const sections = [...body.matchAll(/^##[ \t]+Autonomy scope[ \t]*\r?\n([\s\S]*?)(?=^#{1,2}[ \t]|$(?![\s\S]))/gim)];
  const paths = sections.length ? sections[0][1].trim().split(/\r?\n/)
    .map(line => /^- `([^`]+)`$/.exec(line.trim())?.[1]?.replace(/\/$/, '')) : plannedPaths;
  const criteria = parseAcceptanceCriteria(body).map(row => row.description);
  if (!criteria.length && body.trim()) criteria.push(issue.title + '\n' + body.trim());
  if (policyDigest !== undefined) {
    if (policyDigest !== standingPolicyDigest || sections.length > 1 || !criteria.length)
      return null;
    // Issue paths are implementation hints under standing authorization. The
    // immutable issue digest still pins all original requirements.
    if (plannedPaths !== undefined && JSON.stringify(plannedPaths) !== JSON.stringify(areas)) return null;
    return { paths: [...areas], criteria: [...new Set([...criteria, policy.reviewCriterion])],
      issue: issue.number, policyDigest };
  }
  return sections.length <= 1 && Array.isArray(paths) && paths.length > 0 && paths.length <= 30 &&
    paths.every(validPath) && new Set(paths).size === paths.length && criteria.length > 0 ?
    { paths, criteria: [...new Set(criteria)], issue: issue.number } : null;
}

export function changedPaths(files) {
  if (!Array.isArray(files) || !files.length || files.length >= 300 ||
      new Set(files.map(file => file.filename)).size !== files.length) throw new Error('Incomplete work-area diff');
  return files.flatMap(file => {
    if (typeof file.filename !== 'string' || !file.filename ||
        !['added', 'modified', 'removed', 'renamed', 'copied', 'changed', 'unchanged'].includes(file.status) ||
        (['renamed', 'copied'].includes(file.status) && !file.previous_filename))
      throw new Error('Unverifiable changed path');
    return file.previous_filename ? [file.filename, file.previous_filename] : [file.filename];
  });
}

export function scopedProductFiles(scope, files) {
  const paths = changedPaths(files);
  if (!paths.every(path => validPath(path) &&
      scope.paths.some(area => path === area || path.startsWith(area + '/'))) ||
      !paths.some(path => /^(src|public|supabase|docs)\//.test(path)))
    throw new Error('Product PR changes paths outside its approved scope or lacks a product change');
  if (scope.policyDigest !== undefined) {
    if (scope.policyDigest !== standingPolicyDigest || !paths.every(standingPath))
      throw new Error('Product PR changes paths protected by standing autonomy policy');
    if (files.some(file => file.filename.startsWith('supabase/migrations/') && !safeMigration(file)))
      throw new Error('Product PR migration is destructive, changes permissions, or lacks complete additive migration evidence');
    if (files.some(file => file.previous_filename?.startsWith('supabase/migrations/')))
      throw new Error('Product PR cannot rename or copy migration history');
  }
  return paths;
}

export async function readProductDiff(paged, gh, pr) {
  const files = await paged('/pulls/' + pr.number + '/files');
  const fresh = await gh('/pulls/' + pr.number);
  if (fresh.number !== pr.number || fresh.head?.sha !== pr.head?.sha ||
      fresh.state !== pr.state || fresh.base?.ref !== 'copilot/Development' ||
      fresh.changed_files !== files.length) throw new Error('PR changed during work-area verification');
  changedPaths(files);
  return files;
}

export async function conflictsWithProduct(paged, gh, prs, scope, own) {
  for (const row of prs) {
    if (row.number === own) continue;
    if (scope.issue && new RegExp('(?:^|[^0-9])#' + scope.issue + '(?![0-9])').test(row.body ?? ''))
      return row.number;
    const pr = await gh('/pulls/' + row.number);
    if (pr.number !== row.number || pr.state !== 'open' || pr.head?.sha !== row.head?.sha ||
        pr.base?.ref !== 'copilot/Development') throw new Error('Open PR changed during work-area verification');
    const paths = changedPaths(await readProductDiff(paged, gh, pr));
    if (paths.some(file => scope.paths.some(area => overlaps(file, area)))) return pr.number;
  }
  return null;
}

export function sameSquashFiles(left, right) {
  const signature = files => JSON.stringify(files.map(file =>
    [file.filename, file.previous_filename ?? null, file.status, file.sha]).sort());
  return Array.isArray(right) && left.length === right.length &&
    left.every(file => isSha(file.sha)) && signature(left) === signature(right);
}
