/** Forge function entry point: resolver, trigger, and Rovo action handlers. */

import { route } from '@forge/api';
import Resolver from '@forge/resolver';

import {
  getBlastRadiusTool,
  getDeploymentContextTool,
  getSimilarIncidentsTool,
} from './mcp/tools';
import { fetchCandidates } from './providers/index';
import { adfToText, getRequester } from './providers/shared';
import { confirmCause, clearConfirmedCause, type ConfirmCauseRequest } from './resolvers/confirmCauseHandler';
import { runGraphQuery, type GraphQueryRequest } from './resolvers/graphQueryHandler';
import {
  CONFIRMED_PROPERTY,
  SUGGESTION_PROPERTY,
  getScoreData,
  isValidIssueKey,
  scoreHandler,
  serviceFromLabels,
  type PanelRequest,
  type ScoreResolverRequest,
  type Suggestion,
} from './resolvers/scoreHandler';
import {
  getBlastRadiusAction,
  getDeploymentContextAction,
  getSimilarIncidentsAction,
} from './rovo/actions';
import { scoreCandidates } from './scoring/engine';
import type { ScoreQuery } from './scoring/types';

const resolver = new Resolver();

resolver.define('getScoreData', async (request) => getScoreData(request as PanelRequest));
resolver.define('score-resolver', async (request) => scoreHandler(request as ScoreResolverRequest));
resolver.define('confirmCause', async (request) => confirmCause(request as ConfirmCauseRequest));
resolver.define('clearConfirmedCause', async (request) => {
  const issueKey = typeof request === 'string' ? request : (request as { issueKey?: string })?.issueKey ?? '';
  await clearConfirmedCause(issueKey);
  return { issueKey, cleared: true };
});
resolver.define('runGraphQuery', async (request) => runGraphQuery(request as GraphQueryRequest));

export const handler = resolver.getDefinitions();

interface TriggerIssueFields {
  summary?: string;
  description?: unknown;
  project?: { key?: string };
  labels?: string[];
  priority?: { name?: string };
  issuetype?: { name?: string };
  issueType?: { name?: string };
}

interface TriggerEvent {
  issue?: { key?: string; fields?: TriggerIssueFields };
}

/** `avi:jira:created:issue`, filtered in the manifest and re-checked here. */
export async function onIncidentCreated(event: TriggerEvent, context: unknown): Promise<void> {
  void context;
  try {
    const fields = event?.issue?.fields ?? {};
    const issueType = fields.issueType ?? fields.issuetype;
    const priorityName = fields.priority?.name ?? '';

    if (issueType?.name !== 'Incident' || priorityName !== 'Highest') return;

    const issueKey = event?.issue?.key ?? '';
    if (!isValidIssueKey(issueKey)) return;

    const labels = Array.isArray(fields.labels) ? fields.labels : [];
    const query: ScoreQuery = {
      title: fields.summary ?? issueKey,
      description: adfToText(fields.description),
      projectKey: fields.project?.key,
      severity: priorityName,
      labels,
      service: serviceFromLabels(labels),
    };

    const { candidates } = await fetchCandidates({
      text: `${query.title} ${query.description}`,
      title: query.title,
      projectKey: query.projectKey,
      limit: 12,
      auth: { kind: 'app' },
    });

    const scored = scoreCandidates(query, candidates).slice(0, 5);
    if (scored.length === 0) return;

    const suggestion: Suggestion = { issueKey, generatedAt: new Date().toISOString(), scored };
    const response = await getRequester({ kind: 'app' }).requestJira(
      route`/rest/api/3/issue/${issueKey}/properties/${SUGGESTION_PROPERTY}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(suggestion),
      },
    );
    if (!response.ok) console.error(`Anvaya could not cache suggestions for ${issueKey}: ${response.status}`);
  } catch (error) {
    console.error('Anvaya trigger failed', error);
  }
}

export { analyzeIncidentAction, confirmCauseAction, queryGraphAction } from './rovo/agent';
export { getBlastRadiusAction, getDeploymentContextAction, getSimilarIncidentsAction };
export { getBlastRadiusTool, getDeploymentContextTool, getSimilarIncidentsTool };
export const scoreResolver = scoreHandler;
export type { RankedCauseView, ScoreResolverRequest, ScoreResolverResult } from './resolvers/scoreHandler';
export { CONFIRMED_PROPERTY, SUGGESTION_PROPERTY };
