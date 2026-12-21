/**
 * Tests for deterministic cause ranking, using five seeded incidents.
 * Run with the Node.js built-in test runner: `npm test`.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ABSTAIN_BELOW,
  buildContext,
  rankCauses,
  riskScore,
  scoreCandidates,
  textSimilarity,
  timeDecay,
} from './engine';
import type { CandidateCause, Incident } from './types';

interface Fixture {
  incident: Incident;
  candidates: CandidateCause[];
}

const SEEDED: Fixture[] = [
  {
    incident: {
      key: 'OPS-100',
      summary: 'Checkout API returns 500 after payments deploy',
      description: 'Checkout service intermittently returns 500 errors immediately after the payments deploy.',
      created: '2026-06-01T12:00:00.000Z',
      labels: ['service/checkout', 'severity/highest', 'payments'],
      service: 'checkout',
    },
    candidates: [
      {
        id: 'dep-payments',
        type: 'deployment',
        timestamp: '2026-06-01T11:00:00.000Z',
        summary: 'Deploy payments-api v2.4.1 to production',
        description: 'Checkout API deploy with configuration changes to payments routing.',
        linkedService: 'checkout',
        metadata: {
          environment: 'production',
          linesChanged: 120,
          reviewers: 1,
          buildStatus: 'failed',
          labels: 'service/checkout payments',
        },
      },
      {
        id: 'pr-checkout',
        type: 'pullRequest',
        timestamp: '2026-05-31T12:00:00.000Z',
        summary: 'Fix checkout error handling',
        description: 'Pull request adjusting checkout API error handling.',
        linkedService: 'checkout',
        metadata: { environment: 'staging', reviewers: 3, labels: 'service/checkout' },
      },
      {
        id: 'runbook-queue',
        type: 'runbook',
        timestamp: '2026-01-01T09:00:00.000Z',
        summary: 'Runbook for queue maintenance',
        description: 'General guidance on queue maintenance.',
        linkedService: 'identity',
        metadata: { labels: 'service/identity' },
      },
    ],
  },
  {
    incident: {
      key: 'OPS-101',
      summary: 'Login latency after identity provider change',
      description: 'Identity service is slow after a provider configuration change.',
      created: '2026-06-01T12:00:00.000Z',
      labels: ['service/identity', 'latency'],
      service: 'identity',
    },
    candidates: [
      {
        id: 'dep-identity',
        type: 'deployment',
        timestamp: '2026-06-01T07:00:00.000Z',
        summary: 'Identity provider config change',
        description: 'Identity service latency after config change.',
        linkedService: 'identity',
        metadata: { environment: 'production', reviewers: 3, labels: 'service/identity latency' },
      },
      {
        id: 'flag-identity',
        type: 'featureFlag',
        timestamp: '2026-06-01T11:30:00.000Z',
        summary: 'Identity provider config change',
        description: 'Identity service latency after config change.',
        linkedService: 'identity',
        metadata: { reviewers: 3, labels: 'service/identity latency' },
      },
    ],
  },
  {
    incident: {
      key: 'OPS-102',
      summary: 'Cache misses spike after traffic change',
      description: 'Elevated cache misses following a traffic routing change.',
      created: '2026-06-01T12:00:00.000Z',
      labels: ['service/cache'],
      service: 'cache',
    },
    candidates: [
      {
        id: 'cache-same',
        type: 'deployment',
        timestamp: '2026-06-01T11:30:00.000Z',
        summary: 'Traffic routing change',
        description: 'Traffic routing change affecting cache layer.',
        linkedService: 'cache',
        metadata: { labels: 'service/cache' },
      },
      {
        id: 'cache-linked',
        type: 'deployment',
        timestamp: '2026-06-01T11:30:00.000Z',
        summary: 'Traffic routing change',
        description: 'Traffic routing change affecting cache layer.',
        linkedService: 'billing',
        metadata: { linked: true, labels: 'service/cache' },
      },
      {
        id: 'cache-unrelated',
        type: 'deployment',
        timestamp: '2026-06-01T11:30:00.000Z',
        summary: 'Traffic routing change',
        description: 'Traffic routing change affecting cache layer.',
        linkedService: 'identity',
        metadata: { labels: 'service/cache' },
      },
    ],
  },
  {
    incident: {
      key: 'OPS-103',
      summary: 'Payment failures after release',
      description: 'Payments are failing in production after the latest release.',
      created: '2026-06-01T12:00:00.000Z',
      labels: ['service/payments'],
      service: 'payments',
    },
    candidates: [
      {
        id: 'pay-risky',
        type: 'deployment',
        timestamp: '2026-06-01T22:00:00.000Z',
        summary: 'Payments release with hotfix',
        description: 'Payments service release in production.',
        linkedService: 'payments',
        metadata: {
          environment: 'production',
          linesChanged: 200,
          reviewers: 1,
          buildStatus: 'failed',
          labels: 'service/payments',
        },
      },
      {
        id: 'pay-clean',
        type: 'deployment',
        timestamp: '2026-06-01T22:00:00.000Z',
        summary: 'Payments release with hotfix',
        description: 'Payments service release in production.',
        linkedService: 'payments',
        metadata: { environment: 'staging', reviewers: 3, labels: 'service/payments' },
      },
    ],
  },
  {
    incident: {
      key: 'OPS-104',
      summary: 'Background job retries',
      description: 'Minor retry noise in the worker queue.',
      created: '2026-06-01T12:00:00.000Z',
      labels: ['service/worker'],
      service: 'worker',
    },
    candidates: [
      {
        id: 'runbook-old',
        type: 'runbook',
        timestamp: '2024-01-01T00:00:00.000Z',
        summary: 'Queue maintenance runbook',
        description: 'General queue maintenance guidance.',
        linkedService: 'other',
        metadata: { labels: 'service/other' },
      },
      {
        id: 'incident-old',
        type: 'pastIncident',
        timestamp: '2024-06-01T00:00:00.000Z',
        summary: 'Database outage postmortem',
        description: 'An old database outage and its resolution.',
        linkedService: 'other',
        metadata: { labels: 'service/other' },
      },
    ],
  },
];

test('five seeded incidents are well formed', () => {
  assert.equal(SEEDED.length, 5);
  for (const { incident, candidates } of SEEDED) {
    assert.ok(incident.key && incident.summary && incident.description && incident.service);
    assert.ok(!Number.isNaN(Date.parse(incident.created)));
    assert.ok(candidates.length >= 2);
    for (const candidate of candidates) {
      assert.ok(!Number.isNaN(Date.parse(candidate.timestamp)));
    }
  }
});

test('ranks a recent same-service deployment first for the checkout incident', () => {
  const result = rankCauses(SEEDED[0].incident, SEEDED[0].candidates);
  assert.ok(result);
  assert.equal(result.incidentKey, 'OPS-100');
  assert.equal(result.top.candidate.id, 'dep-payments');
  assert.equal(result.top.graphHops, 0);
  assert.ok(result.top.score > result.ranked[1].score);
});

test('the type prior makes a deployment outrank a newer feature flag', () => {
  const result = rankCauses(SEEDED[1].incident, SEEDED[1].candidates);
  assert.ok(result);
  assert.equal(result.top.candidate.id, 'dep-identity');
  assert.ok(result.top.prior > result.ranked[1].prior);
});

test('graph distance orders same service, linked, then unrelated evidence', () => {
  const result = rankCauses(SEEDED[2].incident, SEEDED[2].candidates);
  assert.ok(result);
  assert.deepEqual(result.ranked.map((item) => item.candidate.id), [
    'cache-same',
    'cache-linked',
    'cache-unrelated',
  ]);
  assert.deepEqual(result.ranked.map((item) => item.graphHops), [0, 1, 2]);
});

test('risk flags accumulate and raise the score', () => {
  const { incident, candidates } = SEEDED[3];
  assert.ok(Math.abs(riskScore(candidates[0]) - 0.8) < 1e-9);
  assert.ok(Math.abs(riskScore(candidates[1]) - 0.1) < 1e-9);

  const result = rankCauses(incident, candidates);
  assert.ok(result);
  assert.equal(result.top.candidate.id, 'pay-risky');
  assert.ok(result.top.score > result.ranked[1].score);
});

test('scoreCandidates returns the full ranking without abstaining', () => {
  const { incident, candidates } = SEEDED[4];
  const ranked = scoreCandidates(incident, candidates);
  assert.equal(ranked.length, candidates.length);
  assert.ok(ranked[0].score < 0.35);
  assert.deepEqual(ranked, [...ranked].sort((a, b) => b.score - a.score));
});

test('abstains when the top score is below the threshold', () => {
  const { incident, candidates } = SEEDED[4];
  assert.equal(rankCauses(incident, candidates), null);

  const strong = SEEDED[0];
  assert.equal(rankCauses(strong.incident, strong.candidates, { minScore: 0.99 }), null);
  assert.equal(ABSTAIN_BELOW, 0.35);
});

test('abstains with fewer than two evidence objects', () => {
  const { incident, candidates } = SEEDED[0];
  assert.equal(rankCauses(incident, candidates.slice(0, 1)), null);
  assert.equal(rankCauses(incident, []), null);
});

test('the final score is the prior times the four weighted components', () => {
  const result = rankCauses(SEEDED[0].incident, SEEDED[0].candidates);
  assert.ok(result);
  const { score, prior, components } = result.top;
  const inner = components.time + components.proximity + components.similarity + components.risk;
  assert.ok(Math.abs(score - prior * inner) < 1e-12);
});

test('ranking is deterministic for identical input', () => {
  const { incident, candidates } = SEEDED[1];
  assert.deepEqual(rankCauses(incident, candidates), rankCauses(incident, candidates));
});

test('time decay uses per-type tau and similarity stays in 0..1', () => {
  assert.ok(Math.abs(timeDecay('deployment', 6) - Math.exp(-1)) < 1e-12);
  assert.equal(timeDecay('pullRequest', 0), 1);

  const { incident, candidates } = SEEDED[0];
  const context = buildContext(incident, candidates);
  for (const candidate of candidates) {
    const similarity = textSimilarity(incident, candidate, context);
    assert.ok(similarity >= 0 && similarity <= 1);
  }
});
