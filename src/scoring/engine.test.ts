/**
 * Unit tests for the scoring engine and its pure helpers.
 * Run with Node's built-in test runner: `npm test`.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { DEFAULT_WEIGHTS, scoreCandidates } from './engine';
import type { Candidate, ScoreQuery } from './types';
import { buildBM25Index, bm25Score, normalise, tokenize } from '../utils/bm25';
import { jaccard, textJaccard } from '../utils/jaccard';
import { formatCitation, relativeTime } from '../utils/formatters';

const NOW = new Date('2026-06-01T00:00:00.000Z');

const seed: Candidate[] = [
  {
    id: 'jira:OPS-17',
    kind: 'incident',
    title: 'Checkout API returns 500 after payments deploy',
    text: 'Checkout service intermittently returns 500 errors immediately after the payments deploy. Rollback restored the service.',
    url: 'https://example.atlassian.net/browse/OPS-17',
    source: 'jira',
    createdAt: '2026-05-25T09:00:00.000Z',
    projectKey: 'OPS',
    labels: ['service/checkout', 'postmortem'],
    meta: { priority: 'Highest', status: 'Done', service: 'checkout' },
  },
  {
    id: 'confluence:9001',
    kind: 'runbook',
    title: 'Runbook: rollback the checkout payments service',
    text: 'Steps to roll back the payments service when checkout returns 500 errors after a deploy.',
    url: 'https://example.atlassian.net/wiki/spaces/OPS/pages/9001',
    source: 'confluence',
    createdAt: '2025-08-01T09:00:00.000Z',
    labels: ['service/checkout'],
    meta: { service: 'checkout' },
  },
  {
    id: 'jira:OPS-88',
    kind: 'incident',
    title: 'Login latency spike on the identity service',
    text: 'Users saw slow logins because of an identity provider timeout.',
    url: 'https://example.atlassian.net/browse/OPS-88',
    source: 'jira',
    createdAt: '2026-05-28T09:00:00.000Z',
    projectKey: 'OPS',
    labels: ['service/identity'],
    meta: { priority: 'Medium', status: 'Done' },
  },
  {
    id: 'teamwork-graph:4f2a',
    kind: 'incident',
    title: 'Postmortem: checkout 500s caused by bad feature flag config',
    text: 'The checkout API returned 500s after a feature flag change in the payments deploy.',
    url: 'https://example.atlassian.net/browse/OPS-12',
    source: 'teamwork-graph',
    createdAt: '2026-05-30T09:00:00.000Z',
    projectKey: 'OPS',
    labels: ['service/checkout'],
    meta: { priority: 'High', status: 'Done', service: 'checkout' },
  },
];

const query: ScoreQuery = {
  title: 'Checkout API 500s after payments deploy',
  description: 'Intermittent 500 errors from the checkout service right after the payments deploy.',
  projectKey: 'OPS',
  service: 'checkout',
  severity: 'Highest',
  now: NOW,
};

test('default weights sum to one', () => {
  const sum = Object.values(DEFAULT_WEIGHTS).reduce((total, weight) => total + weight, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, `expected 1, got ${sum}`);
});

test('ranks checkout-related evidence above an unrelated incident', () => {
  const ranked = scoreCandidates(query, seed);
  assert.equal(ranked.length, seed.length);
  assert.match(ranked[0].candidate.title, /checkout/i);

  const unrelated = ranked.find((item) => item.candidate.id === 'jira:OPS-88');
  assert.ok(unrelated, 'unrelated candidate should still be returned');
  assert.ok(ranked[0].score.total > unrelated.score.total);
});

test('ranking is deterministic for identical inputs', () => {
  const first = scoreCandidates(query, seed);
  const second = scoreCandidates(query, seed);
  assert.deepEqual(first, second);
});

test('scores are bounded and breakdown weights match the configured weights', () => {
  for (const item of scoreCandidates(query, seed)) {
    assert.ok(item.score.total >= 0 && item.score.total <= 100);
    assert.equal(item.score.breakdown.length, Object.keys(DEFAULT_WEIGHTS).length);
    for (const signal of item.score.breakdown) {
      assert.ok(signal.value >= 0 && signal.value <= 1);
      assert.equal(signal.weight, DEFAULT_WEIGHTS[signal.name]);
    }
  }
});

test('same project and same service boost the score', () => {
  const base = seed[0];
  const detached: Candidate = {
    ...base,
    id: 'jira:OTHER-1',
    projectKey: 'OTHER',
    labels: [],
    meta: { ...base.meta, service: 'identity' },
  };
  const [withMatch, withoutMatch] = scoreCandidates(query, [base, detached]).map((item) => item.score.total);
  assert.ok(withMatch > withoutMatch, `${withMatch} should exceed ${withoutMatch}`);
});

test('older evidence scores lower, all else equal', () => {
  const recent: Candidate = { ...seed[0], createdAt: '2026-05-30T00:00:00.000Z' };
  const old: Candidate = { ...seed[0], id: 'jira:OPS-16', createdAt: '2024-01-01T00:00:00.000Z' };
  const ranked = scoreCandidates(query, [old, recent]);
  assert.ok(ranked[0].score.total > ranked[1].score.total);
  assert.equal(ranked[0].candidate.id, recent.id);
});

test('empty input returns an empty ranking', () => {
  assert.deepEqual(scoreCandidates(query, []), []);
});

test('BM25 and token helpers behave as expected', () => {
  assert.deepEqual(tokenize('The Checkout API, and checkout!'), ['checkout', 'api', 'checkout']);

  const documents = seed.map((candidate) => tokenize(`${candidate.title} ${candidate.text}`));
  const index = buildBM25Index(documents);
  const matched = bm25Score(tokenize(query.title), documents[0], index);
  const unmatched = bm25Score(tokenize(query.title), documents[2], index);
  assert.ok(matched > unmatched);
  assert.ok(normalise(matched) > 0 && normalise(matched) < 1);
  assert.equal(normalise(0), 0);
  assert.equal(jaccard(['a', 'b'], ['a', 'b']), 1);
  assert.equal(jaccard(['a'], ['b']), 0);
  assert.equal(textJaccard('checkout api error', 'checkout api error'), 1);
});

test('citation formatting is compact and relative time is readable', () => {
  const citation = formatCitation(seed[0], 1);
  assert.match(citation, /^\[1\] .*\(Jira\) — https:/);
  assert.equal(relativeTime('2026-05-31T00:00:00.000Z', NOW), 'yesterday');
  assert.equal(relativeTime(undefined, NOW), 'unknown date');
});
