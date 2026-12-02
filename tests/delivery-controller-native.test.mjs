import test from 'node:test';
import assert from 'node:assert/strict';
import { queueIssue, dependenciesComplete, checkState, checksRequired, independentReview,
  blockingReview, freshWork } from '../tools/delivery-controller/native-delivery.mjs';

const head = 'a'.repeat(40), other = 'b'.repeat(40);
const repoUrl = 'https://api.github.com/repos/farbotkol/butterbox';
const issue = overrides => ({
  number: 349, state: 'open', user: { id: 11307166 },
  title: '[BB-UI-04] Roster controls', body: 'Parent: #345. Approved story',
  labels: [{ name: 'autonomy-ready' }, { name: 'P0.04' }], assignees: [], ...overrides,
});
const check = overrides => ({ name: 'verify', head_sha: head, id: 1,
  app: { slug: 'github-actions' }, status: 'completed', conclusion: 'success', ...overrides });
const snapshot = (...runs) => ({ total_count: runs.length, check_runs: runs });
const pr = { user: { id: 11307166 }, head: { sha: head } };
const review = overrides => ({ id: 1, user: { id: 175728472, login: 'copilot-pull-request-reviewer[bot]' },
  state: 'COMMENTED', commit_id: head, ...overrides });

test('only owner-authorized UX wave stories qualify for the native queue', () => {
  assert.equal(queueIssue(issue()), true);
  for (const change of [
    { state: 'closed' }, { user: { id: 1 } }, { pull_request: {} },
    { title: '[BB-UI-04] Unapproved', body: 'Parent: #999.' },
    { labels: [{ name: 'P0.04' }] },
    { labels: [{ name: 'autonomy-ready' }, { name: 'P0.04' }, { name: 'hold' }] },
    { labels: [{ name: 'autonomy-ready' }, { name: 'P0.04' }, { name: 'P0.05' }] },
  ]) assert.equal(Boolean(queueIssue(issue(change))), false);
});

test('native dependency closure, not a controller audit marker, determines readiness', () => {
  const done = { repository_url: repoUrl, state: 'closed', state_reason: 'completed' };
  assert.equal(dependenciesComplete([]), true);
  assert.equal(dependenciesComplete([done]), true);
  assert.equal(dependenciesComplete([{ ...done, state: 'open' }]), false);
  assert.equal(dependenciesComplete([{ ...done, state_reason: 'not_planned' }]), false);
  assert.equal(dependenciesComplete([{ ...done, repository_url: repoUrl + '-other' }]), false);
});

test('required CI is successful only on the current head and trusted integration', () => {
  assert.equal(checkState(snapshot(check({ head_sha: other })), 'verify', head), 'pending');
  assert.equal(checkState(snapshot(check({ app: { slug: 'other-app' } })), 'verify', head), 'pending');
  assert.equal(checkState(snapshot(check(), check({ id: 2, conclusion: 'failure' })), 'verify', head), 'failure');
  assert.equal(checkState(snapshot(check()), 'verify', head), 'success');
  assert.throws(() => checkState({ total_count: 2, check_runs: [check()] }, 'verify', head));
  assert.deepEqual(checksRequired, ['verify', 'database', 'database-smoke', 'product-criteria', 'targeted', 'guard', 'check']);
});

test('native review is independent, exact-head and cannot be the implementing agent', () => {
  assert.equal(independentReview([review()], pr), true);
  assert.equal(independentReview([review({ commit_id: other })], pr), false);
  assert.equal(independentReview([review({ user: pr.user, author_association: 'OWNER' })], pr), false);
  assert.equal(independentReview([review({ user: { id: 198982749 }, author_association: 'COLLABORATOR' })], pr), false);
  assert.equal(independentReview([review({ state: 'DISMISSED' })], pr), false);
  assert.equal(blockingReview([review({ state: 'CHANGES_REQUESTED' })]), true);
  assert.equal(blockingReview([review({ state: 'CHANGES_REQUESTED' }), review({ id: 2, state: 'COMMENTED' })]), true);
  assert.equal(blockingReview([review({ state: 'CHANGES_REQUESTED' }), review({ id: 2, state: 'APPROVED' })]), false);
});

test('an old assigned task remains assigned without blocking new unrelated work', () => {
  const now = Date.parse('2026-12-02T04:00:00Z');
  const assigned = { assignees: [{ id: 198982749 }] };
  const recent = issue({ ...assigned, updated_at: '2026-12-02T03:50:00Z' });
  const stale = issue({ ...assigned, number: 350, updated_at: '2026-12-02T01:00:00Z' });
  assert.equal(freshWork([recent, stale], new Map(), now), 1);
  assert.equal(freshWork([recent, stale], new Map([[350, [{ updated_at: '2026-12-02T03:59:00Z' }]]]), now), 2);
  assert.equal(freshWork([stale], new Map(), now), 0);
});
