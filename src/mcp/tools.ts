/** MCP tool handlers: same resolver pipeline, strict JSON output. */

import { relativeTime, whyItMatters } from '../rovo/actions';
import { scoreHandler, type RankedCauseView, type ScoreResolverResult } from '../resolvers/scoreHandler';

export interface McpToolPayload {
  incidentKey?: string;
  issueKey?: string;
  context?: {
    issueKey?: string;
    extension?: { issue?: { key?: string } };
  };
}

export interface McpCitation {
  title: string;
  url: string;
  type: string;
}

export interface BlastRadiusItem {
  rank: number;
  id: string;
  type: string;
  summary: string;
  score: number;
  confidence: string;
  url: string;
  timeBeforeIncident: string;
  why: string;
}

export interface DeploymentContextItem {
  timestamp: string;
  type: string;
  summary: string;
  url: string;
  timeBeforeIncident: string;
}

export interface SimilarIncidentItem {
  rank: number;
  id: string;
  summary: string;
  resolution: string;
  similarity: number;
  url: string;
}

export interface McpSuccess<T = unknown[]> {
  success: true;
  incidentKey: string;
  service: string;
  provider: string;
  data: T;
  abstain: boolean;
  citations: McpCitation[];
  candidates?: BlastRadiusItem[];
}

export interface McpFailure {
  success: false;
  error: string;
}

export type McpResponse<T = unknown[]> = McpSuccess<T> | McpFailure;

const PROVIDER_LABELS: Record<string, string> = {
  'teamwork-graph': 'Teamwork Graph',
  'jira-rest': 'Jira REST Fallback',
  jira: 'Jira REST Fallback',
  none: 'No provider',
};

const CITATION_TYPES: Record<RankedCauseView['type'], string> = {
  deployment: 'deployment',
  pullRequest: 'pull_request',
  featureFlag: 'feature_flag',
  pastIncident: 'jira_issue',
  runbook: 'confluence_page',
};

function asPercent(score: number): number {
  return Math.round(Math.max(0, Math.min(1, score)) * 100);
}

function citations(items: RankedCauseView[]): McpCitation[] {
  return items.map((item) => ({
    title: item.id.split(':').pop() ?? item.id,
    url: item.url,
    type: CITATION_TYPES[item.type] ?? item.type,
  }));
}

function shell(result: ScoreResolverResult) {
  return {
    success: true as const,
    incidentKey: result.incident.key,
    service: result.incident.service,
    provider: PROVIDER_LABELS[result.provider] ?? result.provider,
    abstain: result.abstain,
    citations: citations(result.ranked),
  };
}

function blastItem(item: RankedCauseView, rank: number, incidentCreated: string): BlastRadiusItem {
  return {
    rank,
    id: item.id.split(':').pop() ?? item.id,
    type: item.type,
    summary: item.summary,
    score: asPercent(item.score),
    confidence: item.confidence,
    url: item.url,
    timeBeforeIncident: relativeTime(incidentCreated, item.timestamp).text,
    why: whyItMatters(item, incidentCreated),
  };
}

export function buildBlastRadiusJson(result: ScoreResolverResult): McpResponse<BlastRadiusItem[]> {
  const ranked = result.ranked.slice(0, 5);
  const items = ranked.map((item, index) => blastItem(item, index + 1, result.incident.created));
  return {
    ...shell(result),
    data: result.abstain ? [] : items,
    ...(result.abstain ? { candidates: items } : {}),
  };
}

export function buildDeploymentContextJson(result: ScoreResolverResult): McpResponse<DeploymentContextItem[]> {
  const changes = result.ranked.slice()
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
    .map((item) => ({
      timestamp: item.timestamp,
      type: item.type,
      summary: item.summary,
      url: item.url,
      timeBeforeIncident: relativeTime(result.incident.created, item.timestamp).text,
    }));
  return { ...shell(result), data: changes };
}

export function buildSimilarIncidentsJson(result: ScoreResolverResult): McpResponse<SimilarIncidentItem[]> {
  const similar = result.ranked
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.type === 'pastIncident')
    .map(({ item, index }) => ({
      rank: index + 1,
      id: item.id.split(':').pop() ?? item.id,
      summary: item.summary,
      resolution: item.metadata.resolution ?? 'Unknown',
      similarity: asPercent(item.score),
      url: item.url,
    }));
  return { ...shell(result), data: similar };
}

async function runTool<T>(
  payload: McpToolPayload,
  context: unknown,
  build: (result: ScoreResolverResult) => McpResponse<T>,
): Promise<McpResponse<T>> {
  try {
    const result = await scoreHandler(
      {
        issueKey: payload.incidentKey ?? payload.issueKey,
        context: payload.context,
      },
      context,
    );
    return build(result);
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** MCP tool: get_blast_radius. */
export function getBlastRadiusTool(
  payload: McpToolPayload,
  context?: unknown,
): Promise<McpResponse<BlastRadiusItem[]>> {
  return runTool(payload, context, buildBlastRadiusJson);
}

/** MCP tool: get_deployment_context. */
export function getDeploymentContextTool(
  payload: McpToolPayload,
  context?: unknown,
): Promise<McpResponse<DeploymentContextItem[]>> {
  return runTool(payload, context, buildDeploymentContextJson);
}

/** MCP tool: get_similar_incidents. */
export function getSimilarIncidentsTool(
  payload: McpToolPayload,
  context?: unknown,
): Promise<McpResponse<SimilarIncidentItem[]>> {
  return runTool(payload, context, buildSimilarIncidentsJson);
}

/** Tool names used by external MCP clients, mapped to manifest action keys. */
export const MCP_TOOLS = {
  get_blast_radius: 'get-blast-radius',
  get_deployment_context: 'get-deployment-context',
  get_similar_incidents: 'get-similar-incidents',
} as const;
