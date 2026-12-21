/** Handlers behind the Rovo action modules. They return text for the agent. */

import { formatCitations } from '../utils/formatters';
import { confirmCause } from '../resolvers/confirmCauseHandler';
import { runGraphQuery } from '../resolvers/graphQueryHandler';
import { getScoreData } from '../resolvers/scoreHandler';

export interface ActionPayload {
  issueKey?: string;
  query?: string;
  variables?: string | Record<string, unknown>;
  candidateId?: string;
  title?: string;
  url?: string;
  source?: string;
  context?: {
    accountId?: string;
    jira?: { issueKey?: string };
  };
}

export interface ActionContext {
  accountId?: string;
}

export async function analyzeIncidentAction(payload: ActionPayload, context: ActionContext = {}): Promise<string> {
  const issueKey = payload.issueKey ?? payload.context?.jira?.issueKey ?? '';
  if (!issueKey) return 'An issue key is required, for example OPS-42.';

  const data = await getScoreData({ issueKey });
  if (data.scored.length === 0) {
    return `No likely root causes found for ${issueKey}. Check that the Teamwork Graph scopes are granted and that this issue has a summary and description.`;
  }

  const lines = data.scored.map((item, index) => {
    const reasonText = item.reasons.length > 0 ? ` Why: ${item.reasons.join('; ')}.` : '';
    return `${index + 1}. ${item.candidate.title} — ${item.score.total}/100 (${item.score.confidence} confidence).${reasonText}`;
  });

  return [
    `${issueKey}: ${data.scored.length} likely root cause candidate(s).`,
    ...lines,
    '',
    'Evidence:',
    formatCitations(data.scored.slice(0, 3)),
  ].join('\n');
}

export async function confirmCauseAction(payload: ActionPayload, context: ActionContext = {}): Promise<string> {
  const issueKey = payload.issueKey ?? payload.context?.jira?.issueKey ?? '';
  const value = await confirmCause({
    issueKey,
    candidateId: payload.candidateId,
    title: payload.title,
    url: payload.url,
    source: payload.source,
  });
  return `Recorded ${value.source} candidate "${value.title}" as the confirmed root cause for ${issueKey} at ${value.confirmedAt}.`;
}

export async function queryGraphAction(payload: ActionPayload, context: ActionContext = {}): Promise<string> {
  const data = await runGraphQuery({ query: payload.query, variables: payload.variables });
  return JSON.stringify(data ?? {});
}

/** Exported for parity with the manifest action keys. */
export const ACTION_HANDLERS = {
  'analyze-incident': analyzeIncidentAction,
  'confirm-root-cause': confirmCauseAction,
  'query-teamwork-graph': queryGraphAction,
} as const;
