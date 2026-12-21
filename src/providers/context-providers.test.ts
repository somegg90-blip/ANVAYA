/**
 * Tests for the incident-context provider layer.
 * Stub clients replace the Forge API; no network calls are made.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { getCandidates } from './index';
import { normaliseServiceGraph, TeamworkGraphProvider } from './teamwork-graph';
import { buildServiceJql, JiraRestProvider } from './jira-rest';
import { rankCauses } from '../cause-ranking/engine';
import type { Incident } from '../cause-ranking/types';
import type { GraphClient, GraphResponse, JiraClient, JiraIssue, ProviderContext } from './types';

const NOW = new Date('2026-06-01T12:00:00.000Z');
const SILENT = { logger: () => {} };

type NodeRecord = Record<string, unknown>;

function graphResponse(nodes: NodeRecord[]): GraphResponse {
  return {
    data: {
      customQuery: {
        edges: [{
          node: {
            columns: [{
              key: 'evidence',
              value: { nodes: nodes.map((data) => ({ id: String(data.id), data })) },
            }],
          },
        }],
      },
    },
  };
}

function stubGraph(result: GraphResponse | Error | 'never'): GraphClient {
  return {
    query: () => {
      if (result === 'never') return new Promise<GraphResponse>(() => {});
      if (result instanceof Error) return Promise.reject(result);
      return Promise.resolve(result);
    },
  };
}

function stubJira(result: JiraIssue[] | Error): JiraClient {
  return {
    search: () => result instanceof Error ? Promise.reject(result) : Promise.resolve(result),
  };
}

const deploymentNode: NodeRecord = {
  __typename: 'ExternalDeployment',
  id: 'd-1',
  name: 'Deploy payments-api v2.4.1',
  description: 'Production deployment of payments-api',
  createdAt: '2026-06-01T11:00:00.000Z',
  url: 'https://example.atlassian.net/deploy/1',
  environment: 'production',
  status: 'SUCCESS',
};

const pullRequestNode: NodeRecord = {
  __typename: 'ExternalPullRequest',
  id: 'p-1',
  title: 'Fix checkout error handling',
  description: 'Handle 500 responses from checkout',
  mergedAt: '2026-06-01T10:00:00.000Z',
  url: 'https://example.atlassian.net/pr/1',
  additions: 400,
  deletions: 100,
  reviewerCount: 1,
};

const commitNode: NodeRecord = {
  __typename: 'ExternalCommit',
  id: 'c-1',
  message: 'Fix checkout handler',
  committedAt: '2026-06-01T09:00:00.000Z',
  url: 'https://example.atlassian.net/commit/1',
  repository: { name: 'payments-api' },
};

const oldCommitNode: NodeRecord = {
  __typename: 'ExternalCommit',
  id: 'c-old',
  message: 'Ancient commit',
  committedAt: '2025-01-01T09:00:00.000Z',
  url: 'https://example.atlassian.net/commit/old',
};

const pastIncidentNode: NodeRecord = {
  __typename: 'JiraWorkItem',
  id: '9001',
  key: 'OPS-99',
  summary: 'Checkout outage last month',
  description: 'Checkout was down for twenty minutes.',
  createdAt: '2026-05-01T09:00:00.000Z',
  webUrl: 'https://example.atlassian.net/browse/OPS-99',
  resolution: { name: 'Done' },
  labels: ['service/checkout'],
};

const runbookNode: NodeRecord = {
  __typename: 'ConfluencePage',
  id: 'page-1',
  title: 'Checkout rollback runbook',
  description: 'Steps to roll back checkout',
  createdAt: '2026-03-01T09:00:00.000Z',
  url: 'https://example.atlassian.net/wiki/spaces/OPS/pages/page-1',
};

const jiraIssues: JiraIssue[] = [
  {
    id: '10001',
    key: 'OPS-17',
    fields: {
      summary: 'Checkout API returns 500s',
      description: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Checkout failed after deploy' }] }],
      },
      created: '2026-05-25T09:00:00.000Z',
      labels: ['service/checkout', 'severity/highest'],
      components: [{ name: 'checkout' }],
      resolution: { name: 'Done' },
      issuelinks: [{
        type: { name: 'is deployed by' },
        outwardIssue: {
          key: 'DEP-9',
          fields: { summary: 'Deploy payments-api v2.3.0', created: '2026-05-25T08:00:00.000Z' },
        },
      }],
      comment: {
        comments: [{
          created: '2026-05-25T10:00:00.000Z',
          body: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Rollback restored checkout' }] }],
          },
        }],
      },
    },
  },
  {
    id: '10002',
    key: 'OPS-42',
    fields: { summary: 'Current incident', created: '2026-06-01T12:00:00.000Z', labels: ['service/checkout'] },
  },
];

const incident: Incident = {
  key: 'OPS-42',
  summary: 'Checkout API returns 500 after payments deploy',
  description: 'Checkout service intermittently returns 500 errors after the payments deploy.',
  created: NOW.toISOString(),
  labels: ['service/checkout', 'severity/highest'],
  service: 'checkout',
};

test('Teamwork Graph normalises change artefacts, past incidents and runbooks', async () => {
  const context: ProviderContext = {
    ...SILENT,
    now: NOW,
    serviceQueryKey: 'test-query-key',
    graphClient: stubGraph(graphResponse([
      deploymentNode, pullRequestNode, commitNode, oldCommitNode, pastIncidentNode, runbookNode,
    ])),
  };

  const candidates = await new TeamworkGraphProvider(context).getCandidates('checkout', 'OPS-42');
  const ids = candidates.map((candidate) => candidate.id);

  assert.deepEqual(ids, [
    'deployment:d-1',
    'pullRequest:p-1',
    'commit:c-1',
    'pastIncident:OPS-99',
    'runbook:page-1',
  ]);
  assert.ok(!ids.includes('commit:c-old'), 'commits older than 48 hours must be filtered');

  const deployment = candidates.find((candidate) => candidate.id === 'deployment:d-1');
  const pullRequest = candidates.find((candidate) => candidate.id === 'pullRequest:p-1');
  assert.equal(deployment?.metadata.environment, 'production');
  assert.equal(deployment?.linkedService, 'checkout');
  assert.equal(pullRequest?.metadata.prSize, 500);
  assert.equal(pullRequest?.metadata.reviewerCount, 1);
  assert.equal(pullRequest?.metadata.kind, 'pullRequest');

  for (const candidate of candidates) {
    assert.equal(typeof candidate.timestamp, 'string');
    assert.equal(typeof candidate.url, 'string');
    assert.equal(typeof candidate.metadata.isAfterHours, 'boolean');
  }
  assert.equal(deployment?.metadata.isAfterHours, false);
});

test('GraphQL errors and missing query keys degrade to an empty array', async () => {
  const withErrors = await new TeamworkGraphProvider({
    ...SILENT,
    serviceQueryKey: 'k',
    graphClient: stubGraph({ errors: [{ message: 'unknown field' }] }),
  }).getCandidates('checkout');
  assert.deepEqual(withErrors, []);

  const noKey = await new TeamworkGraphProvider({
    ...SILENT,
    graphClient: stubGraph(graphResponse([deploymentNode])),
  }).getCandidates('checkout');
  assert.deepEqual(noKey, []);
});

test('router uses Teamwork Graph when it returns evidence', async () => {
  const outcome = await getCandidates('OPS-42', 'checkout', {
    ...SILENT,
    now: NOW,
    serviceQueryKey: 'k',
    graphClient: stubGraph(graphResponse([deploymentNode])),
    jiraClient: stubJira(new Error('Jira must not be called')),
  });

  assert.equal(outcome.provider, 'teamwork-graph');
  assert.equal(outcome.candidates.length, 1);
  assert.deepEqual(outcome.errors, []);
});

test('router falls back to Jira when Teamwork Graph is empty', async () => {
  const outcome = await getCandidates('OPS-42', 'checkout', {
    ...SILENT,
    now: NOW,
    serviceQueryKey: 'k',
    graphClient: stubGraph(graphResponse([])),
    jiraClient: stubJira(jiraIssues),
  });

  assert.equal(outcome.provider, 'jira-rest');
  assert.ok(outcome.errors.some((error) => error.includes('returned no candidates')));
  assert.deepEqual(outcome.candidates.map((candidate) => candidate.id), [
    'pastIncident:OPS-17',
    'deployment:DEP-9',
  ]);
  assert.ok(outcome.candidates[0].description.includes('Rollback restored checkout'));
  assert.equal(outcome.candidates[0].metadata.resolution, 'Done');
});

test('router falls back to Jira when Teamwork Graph throws', async () => {
  const outcome = await getCandidates('OPS-42', 'checkout', {
    ...SILENT,
    now: NOW,
    serviceQueryKey: 'k',
    graphClient: stubGraph(new Error('graph unavailable')),
    jiraClient: stubJira(jiraIssues),
  });

  assert.equal(outcome.provider, 'jira-rest');
  assert.ok(outcome.errors.some((error) => error.includes('graph unavailable')));
});

test('router reports no provider when both sources fail', async () => {
  const outcome = await getCandidates('OPS-42', 'checkout', {
    ...SILENT,
    serviceQueryKey: 'k',
    graphClient: stubGraph(new Error('graph down')),
    jiraClient: stubJira(new Error('jira down')),
  });

  assert.equal(outcome.provider, 'jira-rest');
  assert.deepEqual(outcome.candidates, []);
  assert.equal(outcome.errors.length, 2);
});

test('router enforces the configured deadline', async () => {
  const started = Date.now();
  const outcome = await getCandidates('OPS-42', 'checkout', {
    ...SILENT,
    now: NOW,
    timeoutMs: 20,
    serviceQueryKey: 'k',
    graphClient: stubGraph('never'),
    jiraClient: stubJira(jiraIssues),
  });

  assert.equal(outcome.provider, 'jira-rest');
  assert.ok(outcome.errors.some((error) => error.includes('timed out')));
  assert.ok(Date.now() - started < 1000);
});

test('JQL uses the required label/component clauses and escapes input', () => {
  assert.equal(
    buildServiceJql('checkout'),
    'labels in ("checkout") OR component = "checkout" ORDER BY created DESC',
  );
  assert.ok(!buildServiceJql('a"b').includes('"a"b"'));
});

test('provider results feed the cause-ranking engine directly', async () => {
  const outcome = await getCandidates('OPS-42', 'checkout', {
    ...SILENT,
    now: NOW,
    serviceQueryKey: 'k',
    graphClient: stubGraph(graphResponse([deploymentNode, pullRequestNode])),
  });

  const ranked = rankCauses(incident, outcome.candidates);
  assert.ok(ranked, 'context candidates must satisfy the scoring engine contract');
  assert.equal(ranked.top.candidate.type, 'deployment');
});

test('normaliseServiceGraph is deterministic', () => {
  const payload = graphResponse([deploymentNode, pullRequestNode]);
  assert.deepEqual(
    normaliseServiceGraph(payload, 'checkout', 'OPS-42', NOW),
    normaliseServiceGraph(payload, 'checkout', 'OPS-42', NOW),
  );
});
