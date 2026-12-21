import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildBlastRadiusJson,
  buildDeploymentContextJson,
  buildSimilarIncidentsJson,
  MCP_TOOLS,
} from './tools';
import type { ScoreResolverResult } from '../resolvers/scoreHandler';

const result: ScoreResolverResult = {
  incident: {
    key: 'MOBL-58',
    summary: 'Checkout 500s',
    description: 'Checkout failed',
    created: '2026-06-01T12:00:00.000Z',
    labels: ['checkout'],
    service: 'checkout',
  },
  ranked: [
    {
      id: 'pastIncident:MOBL-59',
      type: 'pastIncident',
      timestamp: '2026-06-01T11:42:00.000Z',
      summary: 'Checkout timeout',
      description: 'Timeout at payment step',
      url: 'https://site.atlassian.net/browse/MOBL-59',
      score: 0.71,
      confidence: 'High',
      metadata: { resolution: 'Done', labels: ['checkout'] },
    },
    {
      id: 'deployment:d1',
      type: 'deployment',
      timestamp: '2026-06-01T11:50:00.000Z',
      summary: 'Deploy payments-api',
      description: 'Production deploy',
      url: 'https://site.atlassian.net/deploy/d1',
      score: 0.6,
      confidence: 'Medium',
      metadata: { environment: 'production' },
    },
  ],
  provider: 'jira-rest',
  errors: [],
  abstain: false,
};

test('blast radius returns strict JSON with citations', () => {
  const response = buildBlastRadiusJson(result);
  assert.equal(response.success, true);
  if (!response.success) return;
  assert.equal(response.incidentKey, 'MOBL-58');
  assert.equal(response.service, 'checkout');
  assert.equal(response.provider, 'Jira REST Fallback');
  assert.equal(response.abstain, false);
  assert.deepEqual(response.data[0], {
    rank: 1,
    id: 'MOBL-59',
    type: 'pastIncident',
    summary: 'Checkout timeout',
    score: 71,
    confidence: 'High',
    url: 'https://site.atlassian.net/browse/MOBL-59',
    timeBeforeIncident: '18 min',
    why: 'This past incident occurred 18 min before the incident with resolution: Done.',
  });
  assert.deepEqual(response.citations, [
    { title: 'MOBL-59', url: 'https://site.atlassian.net/browse/MOBL-59', type: 'jira_issue' },
    { title: 'd1', url: 'https://site.atlassian.net/deploy/d1', type: 'deployment' },
  ]);
});

test('abstention moves closest candidates into the candidates field', () => {
  const response = buildBlastRadiusJson({ ...result, abstain: true });
  assert.equal(response.success, true);
  if (!response.success) return;
  assert.deepEqual(response.data, []);
  assert.equal(response.abstain, true);
  assert.equal(response.candidates?.length, 2);
});

test('deployment context is chronological', () => {
  const response = buildDeploymentContextJson(result);
  assert.equal(response.success, true);
  if (!response.success) return;
  assert.deepEqual(response.data.map((item) => item.type), ['pastIncident', 'deployment']);
  assert.equal(response.data[0].timeBeforeIncident, '18 min');
});

test('similar incidents include resolution and similarity', () => {
  const response = buildSimilarIncidentsJson(result);
  assert.equal(response.success, true);
  if (!response.success) return;
  assert.deepEqual(response.data, [{
    rank: 1,
    id: 'MOBL-59',
    summary: 'Checkout timeout',
    resolution: 'Done',
    similarity: 71,
    url: 'https://site.atlassian.net/browse/MOBL-59',
  }]);
});

test('tool name mapping is available to external clients', () => {
  assert.deepEqual(MCP_TOOLS, {
    get_blast_radius: 'get-blast-radius',
    get_deployment_context: 'get-deployment-context',
    get_similar_incidents: 'get-similar-incidents',
  });
});
