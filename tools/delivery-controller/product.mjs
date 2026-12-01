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
    !Array.isArray(policy.migration.allowedOperations) || !policy.migration.allowedOperations.length ||
    policy.migration.allowedOperations.some(op => !['replace-rpc', 'add-index', 'add-column'].includes(op)) ||
    JSON.stringify(policy.migration.requiredChecks) !== '["database","targeted"]' ||
    typeof policy.reviewCriterion !== 'string' || !policy.reviewCriterion.trim())
  throw new Error('Invalid standing autonomy policy; fail closed');

export const standingPolicyPrompt = 'The repository standing policy authorizes necessary technical changes within the listed areas, even when the issue names narrower work areas. ' +
  'The original story requirements are fixed. Read .github/autonomy-policy.json. Protected paths and governance are excluded. ' +
  'Database changes must be new backward-compatible migration files, preserve data and existing access controls, and include relevant database, concurrency and denial tests. ' +
  'Only use supported additive DDL or replacement RPCs with matching restrictive revoke and authenticated-only grant statements where necessary. No destructive SQL, broadened privileges or access-policy changes, production changes, unrelated work or test weakening.';

export const standingMigrationChecks = [...policy.migration.requiredChecks];
export function standingPath(path) {
  return validPath(path) && areas.some(area => inArea(path, area)) &&
    !policy.protectedPaths.some(area => inArea(path.toLowerCase(), area.toLowerCase())) &&
    !policy.protectedPrefixes.some(prefix => path.toLowerCase().startsWith(prefix.toLowerCase()));
}

// Conservative top-level statement screening, NOT a semantic SQL validator.
// Fail closed on unsupported syntax; independent acceptance and database CI
// remain mandatory, including for function bodies.
function migrationStatements(sql) {
  const statements = [];
  let current = '';
  for (let i = 0; i < sql.length;) {
    const rest = sql.slice(i);
    if (rest.startsWith('--')) {
      const end = rest.indexOf('\n');
      i += end < 0 ? rest.length : end + 1;
      current += ' ';
      continue;
    }
    // Nested comments and quoted identifiers are deliberately unsupported.
    if (rest.startsWith('/*') || rest[0] === '"') return null;
    const dollar = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(rest)?.[0];
    if (dollar) {
      const end = rest.indexOf(dollar, dollar.length);
      if (end < 0) return null;
      const body = rest.slice(dollar.length, end);
      if (/\b(?:drop|truncate|grant|revoke|execute|alter\s+(?:table|role|policy|function)|create\s+(?:role|policy)|set\s+role|reset\s+role)\b/i.test(body)) return null;
      current += ' BODY_LITERAL ';
      i += end + dollar.length;
      continue;
    }
    if (rest[0] === "'") {
      const quoted = /^'(?:[^']|'')*'/.exec(rest)?.[0];
      if (!quoted || quoted.includes('\\')) return null;
      current += ' STRING_LITERAL ';
      i += quoted.length;
      continue;
    }
    if (rest[0] === ';') {
      if (current.trim()) statements.push(current.trim().replace(/\s+/g, ' ').toLowerCase());
      current = '';
    } else current += rest[0];
    i++;
  }
  if (current.trim()) return null; // require a terminating semicolon
  return statements;
}

// Restrict automatic RPCs to signatures we can match exactly to their ACLs.
// PostgreSQL accepts more complex signatures; those require separate review.
const rpcTypeAliases = new Map([
  ['timestamp', 'timestamp'], ['timestamp without time zone', 'timestamp'],
  ['timestamptz', 'timestamptz'], ['timestamp with time zone', 'timestamptz'],
  ['int', 'integer'], ['int4', 'integer'], ['integer', 'integer'],
  ['int8', 'bigint'], ['bigint', 'bigint'], ['int2', 'smallint'], ['smallint', 'smallint'],
  ['bool', 'boolean'], ['boolean', 'boolean'], ['varchar', 'varchar'], ['character varying', 'varchar'],
  ...['uuid', 'text', 'date', 'time', 'numeric', 'json', 'jsonb', 'real', 'double precision', 'bytea'].map(type => [type, type]),
]);
function rpcSignature(name, args, named = false) {
  const types = args.trim() ? args.split(',').map(arg => {
    let value = arg.trim();
    if (named) {
      const match = /^(?:in\s+)?[a-z_][a-z0-9_]*\s+(.+)$/.exec(value);
      if (!match) return null;
      value = match[1];
    }
    const array = value.endsWith('[]');
    const type = rpcTypeAliases.get(array ? value.slice(0, -2).trim() : value);
    return type ? type + (array ? '[]' : '') : null;
  }) : [];
  return types.some(type => type === null) ? null : name + '(' + types.join(',') + ')';
}

function safeMigration(file) {
  if (!/^supabase\/migrations\/\d{14}_[a-zA-Z0-9_]+\.sql$/.test(file.filename) ||
      file.status !== 'added' || file.previous_filename || file.deletions !== 0 ||
      !Number.isSafeInteger(file.additions) || file.additions <= 0 ||
      typeof file.patch !== 'string' || !file.patch.startsWith('@@ ')) return false;
  const lines = file.patch.split('\n').filter(line => line.startsWith('+'));
  if (lines.length !== file.additions) return false;
  const statements = migrationStatements(lines.map(line => line.slice(1)).join('\n'));
  if (!statements?.length) return false;
  const functions = new Set(), revokes = new Set(), grants = new Set();
  for (const statement of statements) {
    const definition = /^create or replace function (public\.[a-z_][a-z0-9_]*)\s*\(([^()]*)\)\s+returns\b/.exec(statement);
    if (definition) {
      if (!policy.migration.allowedOperations.includes('replace-rpc')) return false;
      if (!/\bbody_literal\b/.test(statement) ||
          /\b(?:drop|truncate|grant|revoke|execute|owner\s+to|set\s+role|reset\s+role)\b/.test(statement)) return false;
      const signature = rpcSignature(definition[1], definition[2], true);
      if (!signature || functions.has(signature)) return false;
      functions.add(signature);
      continue;
    }
    const revoke = /^revoke all(?: privileges)? on function (public\.[a-z_][a-z0-9_]*)\s*\(([a-z0-9_.,\[\]\s]*)\) from (?:public,\s*anon|anon,\s*public)$/.exec(statement);
    const grant = /^grant execute on function (public\.[a-z_][a-z0-9_]*)\s*\(([a-z0-9_.,\[\]\s]*)\) to authenticated$/.exec(statement);
    if (revoke || grant) {
      const [,name,signature] = revoke ?? grant;
      const canonical = rpcSignature(name, signature);
      if (!canonical) return false;
      (revoke ? revokes : grants).add(canonical);
      continue;
    }
    if (policy.migration.allowedOperations.includes('add-index') && /^create (?:unique )?index (?:if not exists )?[a-z_][a-z0-9_]* on public\.[a-z_][a-z0-9_]*\s*\(/.test(statement) &&
        !/\b(?:drop|truncate|grant|revoke|execute)\b/.test(statement)) continue;
    if (policy.migration.allowedOperations.includes('add-column') && /^alter table public\.[a-z_][a-z0-9_]* add column (?:if not exists )?[a-z_][a-z0-9_]*\s+[a-z_]/.test(statement) &&
        !/\b(?:drop|truncate|grant|revoke|execute|rename|disable|owner|alter\s+column|add\s+constraint)\b/.test(statement) &&
        !/,\s*(?:add|alter|drop|rename|disable|enable|owner)\b/.test(statement)) continue;
    return false;
  }
  // A replacement RPC may need a new signature. Never authorize an unrelated
  // privilege statement or a grant broader than authenticated execution.
  return [...revokes, ...grants].every(signature => functions.has(signature)) &&
    [...grants].every(signature => revokes.has(signature)) &&
    [...functions].every(signature => revokes.has(signature));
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
      issue: issue.number, policyDigest, contextPaths: Array.isArray(paths) ? paths.filter(standingPath) : [] };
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
      !paths.some(path => /^(src|public|supabase\/migrations|docs)\//.test(path)))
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
