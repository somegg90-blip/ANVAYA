import assert from 'node:assert/strict';
import test from 'node:test';

import {
  asPercent,
  formatBlastRadius,
  formatDeploymentContext,
  formatSimilarIncidents,
  relativeTime,
} from './actions';
import type { ScoreResolverResult } from '../resolvers/scoreHandler';

const result: ScoreResolverResult = {
  incident: {
    key: 'INC-101',
    summary: 'Checkout 500s',
    description: 'Checkout failed',
    created: '2026-06-01T12:00:00.000Z',
    labels: ['service/checkout'],
    service: 'checkout',
  },
  ranked: [
    {
      id: 'deployment:d1',
      type: 'deployment',
      timestamp: '2026-06-01T11:42:00.000Z',
      summary: 'Deploy payments-api v2.4.1',
      description: 'Production deployment',
      url: 'https://example.atlassian.net/deploy/d1',
      score: 0.71,
      confidence: 'High',
      metadata: { environment: 'production', buildStatus: 'failed' },
    },
    {
      id: 'pastIncident:OPS-99',
      type: 'pastIncident',
      timestamp: '2026-05-01T09:00:00.000Z',
      summary: 'Checkout outage last month',
      description: 'Old outage',
      url: 'https://example.atlassian.net/browse/OPS-99',
      score: 0.48,
      confidence: 'Medium',
      metadata: { resolution: 'Done', labels: ['checkout'] },
    },
  ],
  provider: 'jira-rest',
  errors: [],
  abstain: false,
};

test('blast radius formats ranked suspects with citations and a why sentence', () => {
  const text = formatBlastRadius(result);
  assert.match(text, /ranked suspects for \*\*INC-101\*\* \(checkout\)/);
  assert.match(text, /Score: 71\/100/);
  assert.match(text, /\[View evidence\]\(https:\/\/example\.atlassian\.net\/deploy\/d1\)/);
  assert.match(text, /Why this matters: This deployment occurred 18 min before the incident in production with a failed build\./);
  assert.match(text, /Data source: Jira REST Fallback/);
});

test('abstention formats the threshold message with closest possibilities', () => {
  const text = formatBlastRadius({ ...result, abstain: true });
  assert.match(text, /I don't have enough evidence to determine a likely cause for \*\*INC-101\*\*\./);
  assert.match(text, /top candidate scored 71\/100/);
  assert.match(text, /\[View\]\(https:\/\/example\.atlassian\.net\/deploy\/d1\)/);
});

test('timeline is chronological with relative times and links', () => {
  const text = formatDeploymentContext(result);
  assert.match(text, /Changes in the 48 hours before INC-101:/);
  assert.ok(text.indexOf('month') < text.indexOf('18 min'));
  assert.match(text, /18 min before incident: \[deployment\]/);
  assert.match(text, /\[View\]\(https:\/\/example\.atlassian\.net\/browse\/OPS-99\)/);
});

test('similar incidents only includes past incidents with resolutions', () => {
  const text = formatSimilarIncidents(result);
  assert.match(text, /Historically similar incidents to \*\*INC-101\*\*:/);
  assert.match(text, /\*\*Checkout outage last month\*\* \(pastIncident:OPS-99\) — Resolution: Done/);
  assert.match(text, /Similarity: 48\/100/);
  assert.ok(!text.includes('Deploy payments-api'));
});

test('empty and helper paths are handled', () => {
  assert.match(formatDeploymentContext({ ...result, ranked: [] }), /No deployments, pull requests, or feature flag changes/);
  assert.match(formatSimilarIncidents({ ...result, ranked: [] }), /No similar past incidents were found for the \*\*checkout\*\* service\./);
  assert.equal(asPercent(0.715), 72);
  assert.deepEqual(relativeTime('2026-06-01T12:00:00.000Z', '2026-06-01T11:42:00.000Z'), { text: '18 min', after: false });
});
