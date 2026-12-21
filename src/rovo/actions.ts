/** Rovo action handlers. They reuse the score-resolver pipeline and format it for chat. */

import { scoreHandler, type RankedCauseView, type ScoreResolverResult } from '../resolvers/scoreHandler';

export interface RovoActionPayload {
  issueKey?: string;
  context?: {
    issueKey?: string;
    extension?: { issue?: { key?: string } };
  };
}

const TYPE_LABELS: Record<RankedCauseView['type'], string> = {
  deployment: 'deployment',
  pullRequest: 'pull request',
  featureFlag: 'feature flag',
  pastIncident: 'past incident',
  runbook: 'runbook',
};

const PROVIDER_LABELS: Record<string, string> = {
  'teamwork-graph': 'Teamwork Graph',
  'jira-rest': 'Jira REST Fallback',
  jira: 'Jira REST Fallback',
  none: 'No provider',
};

export function asPercent(score: number): number {
  return Math.round(Math.max(0, Math.min(1, score)) * 100);
}

export function relativeTime(incidentCreated: string, timestamp: string): { text: string; after: boolean } {
  const incidentTime = Date.parse(incidentCreated);
  const candidateTime = Date.parse(timestamp);
  if (Number.isNaN(incidentTime) || Number.isNaN(candidateTime)) return { text: 'some time', after: false };

  const minutes = (candidateTime - incidentTime) / 60_000;
  const value = Math.abs(minutes);
  const text = value < 60
    ? `${Math.round(value)} min`
    : value < 2_880
      ? `${(value / 60).toFixed(1)} hours`
      : `${Math.round(value / 1_440)} days`;
  return { text, after: minutes >= 0 };
}

export function whyItMatters(item: RankedCauseView, incidentCreated: string): string {
  const relative = relativeTime(incidentCreated, item.timestamp);
  const meta = item.metadata;
  const parts = [
    `This ${TYPE_LABELS[item.type]} occurred ${relative.text} ${relative.after ? 'after' : 'before'} the incident`,
  ];
  if (meta.environment) parts.push(`in ${meta.environment}`);
  if (meta.buildStatus) parts.push(`with a ${meta.buildStatus.toLowerCase()} build`);
  if (meta.prSize !== undefined) parts.push(`(${meta.prSize} lines changed`);
  if (meta.reviewerCount !== undefined) {
    if (meta.prSize !== undefined) parts.push(`, ${meta.reviewerCount} reviewers)`);
    else parts.push(`(${meta.reviewerCount} reviewers)`);
  } else if (meta.prSize !== undefined) {
    parts.push(')');
  }
  if (meta.resolution) parts.push(`with resolution: ${meta.resolution}`);
  return `${parts.join(' ')}.`;
}

/** Ranked suspects with citations. */
export function formatBlastRadius(result: ScoreResolverResult): string {
  const key = result.incident.key || 'this incident';
  const topScore = result.ranked.length > 0 ? asPercent(result.ranked[0].score) : 0;

  if (result.abstain || result.ranked.length === 0) {
    const lines = result.ranked.slice(0, 3).map((item, index) =>
      `${index + 1}. [${item.type}] ${item.summary} — [View](${item.url})`);
    return [
      `I don't have enough evidence to determine a likely cause for **${key}**.`,
      `The top candidate scored ${topScore}/100, which is below the confidence threshold.`,
      'Here are the closest possibilities:',
      ...lines,
    ].join('\n');
  }

  const lines = result.ranked.map((item, index) => [
    `${index + 1}. **[${item.type}]** ${item.summary} — Confidence: ${item.confidence} — [View evidence](${item.url})`,
    `   Score: ${asPercent(item.score)}/100`,
  ].join('\n'));

  return [
    `Here are the ranked suspects for **${key}** (${result.incident.service}):`,
    ...lines,
    '',
    `Why this matters: ${whyItMatters(result.ranked[0], result.incident.created)}`,
    '',
    `Data source: ${PROVIDER_LABELS[result.provider] ?? result.provider}`,
  ].join('\n');
}

/** Chronological change timeline with citations. */
export function formatDeploymentContext(result: ScoreResolverResult): string {
  const key = result.incident.key || 'this incident';
  const changes = result.ranked.slice().sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  if (changes.length === 0) {
    return `No deployments, pull requests, or feature flag changes were found in the 48 hours before ${key}.`;
  }

  const lines = changes.map((item) => {
    const relative = relativeTime(result.incident.created, item.timestamp);
    return `- ${relative.text} ${relative.after ? 'after' : 'before'} incident: [${item.type}] ${item.summary} — [View](${item.url})`;
  });
  return [`Changes in the 48 hours before ${key}:`, ...lines].join('\n');
}

/** Similar past incidents with resolutions and citations. */
export function formatSimilarIncidents(result: ScoreResolverResult): string {
  const key = result.incident.key || 'this incident';
  const similar = result.ranked.filter((item) => item.type === 'pastIncident');
  if (similar.length === 0) {
    return `No similar past incidents were found for the **${result.incident.service}** service.`;
  }

  const lines = similar.map((item, index) => [
    `${index + 1}. **${item.summary}** (${item.id}) — Resolution: ${item.metadata.resolution ?? 'Unknown'} — [View](${item.url})`,
    `   Similarity: ${asPercent(item.score)}/100`,
  ].join('\n'));
  return [`Historically similar incidents to **${key}**:`, ...lines].join('\n');
}

async function runAction(
  payload: RovoActionPayload,
  context: unknown,
  formatter: (result: ScoreResolverResult) => string,
): Promise<string> {
  try {
    const result = await scoreHandler(
      { issueKey: payload.issueKey, context: payload.context },
      context,
    );
    return formatter(result);
  } catch (error) {
    return `I encountered an error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

export async function getBlastRadiusAction(payload: RovoActionPayload, context?: unknown): Promise<string> {
  return runAction(payload, context, formatBlastRadius);
}

export async function getDeploymentContextAction(payload: RovoActionPayload, context?: unknown): Promise<string> {
  return runAction(payload, context, formatDeploymentContext);
}

export async function getSimilarIncidentsAction(payload: RovoActionPayload, context?: unknown): Promise<string> {
  return runAction(payload, context, formatSimilarIncidents);
}
