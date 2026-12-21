/**
 * Primary provider: Atlassian Teamwork Graph via Forge's GraphQL bridge.
 *
 * Register a persisted Cypher query in the Atlassian Query Builder and set its
 * key in ANVAYA_TWG_QUERY_KEY. The saved query should project the fields used
 * below. Missing key or unavailable scopes degrade to an empty result; the
 * router then falls back to Jira and Confluence REST.
 */

import type { Candidate as PanelCandidate } from '../scoring/types';
import type { AuthMode } from './shared';
import {
  getRequester,
  isAfterHours,
  sanitizeProjectKey,
  sanitizeSearchTerm,
  siteBaseUrl,
  stripHtml,
  withTimeout,
} from './shared';
import type { Candidate, CandidateMetadata, GraphClient, GraphResponse, ProviderContext } from './types';

export interface GraphProviderQuery {
  text: string;
  title: string;
  projectKey?: string;
  limit?: number;
  auth?: AuthMode;
}

export const SIMILAR_EVIDENCE_QUERY = `
query anvayaSimilarEvidence($queryKey: String!, $queryParams: CypherRequestParams) {
  customQuery(queryKey: $queryKey, queryParams: $queryParams, first: 25) {
    edges {
      node {
        columns {
          key
          value {
            __typename
            ... on CypherQueryResultListNode {
              nodes {
                id
                data {
                  __typename
                  ... on JiraWorkItem {
                    id
                    key
                    title
                    createdAt
                  }
                  ... on ConfluencePage {
                    id
                    title
                    createdAt
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}
`;

type GraphObject = Record<string, any>;

function stringValue(value: unknown): string {
  if (typeof value === 'string') return stripHtml(value);
  if (value && typeof value === 'object') {
    const record = value as GraphObject;
    if (typeof record.text === 'string') return stripHtml(record.text);
    if (typeof record.value === 'string') return stripHtml(record.value);
  }
  return '';
}

/** Normalise one Teamwork Graph object into a scorable candidate. */
export function normaliseGraphObject(data: GraphObject): PanelCandidate | null {
  if (!data || typeof data !== 'object') return null;
  const typename = typeof data.__typename === 'string' ? data.__typename : '';
  const base = siteBaseUrl();

  if (typename === 'JiraWorkItem') {
    const key = stringValue(data.key) || stringValue(data.id);
    if (!key) return null;
    const title = stringValue(data.title) || key;
    return {
      id: `teamwork-graph:${key}`,
      kind: 'incident',
      title,
      text: stringValue(data.description) || title,
      url: `${base}/browse/${key}`,
      source: 'teamwork-graph',
      createdAt: stringValue(data.createdAt) || undefined,
      projectKey: stringValue(data.project?.key) || undefined,
      labels: [],
      meta: {
        priority: stringValue(data.priority?.name),
        status: stringValue(data.status?.name),
      },
    };
  }

  if (typename === 'ConfluencePage') {
    const id = stringValue(data.id);
    if (!id) return null;
    const title = stringValue(data.title) || 'Untitled page';
    return {
      id: `teamwork-graph:page:${id}`,
      kind: 'page',
      title,
      text: stringValue(data.body) || title,
      url: stringValue(data.url) || `${base}/wiki/pages/${id}`,
      source: 'teamwork-graph',
      createdAt: stringValue(data.createdAt) || undefined,
      labels: [],
      meta: { space: stringValue(data.space?.key) },
    };
  }

  return null;
}

/** Pull candidates out of the customQuery GraphQL response shape. */
export function extractGraphCandidates(payload: unknown): PanelCandidate[] {
  const data = payload as GraphObject | null;
  const edges = data?.data?.customQuery?.edges;
  if (!Array.isArray(edges)) return [];

  const candidates: PanelCandidate[] = [];
  for (const edge of edges) {
    const columns = edge?.node?.columns;
    if (!Array.isArray(columns)) continue;
    for (const column of columns) {
      const nodes = column?.value?.nodes;
      const values = Array.isArray(nodes)
        ? nodes.map((node: GraphObject) => node?.data)
        : [column?.value?.data];
      for (const value of values) {
        const candidate = normaliseGraphObject(value);
        if (candidate) candidates.push(candidate);
      }
    }
  }
  return candidates;
}

export async function fetchGraphCandidates(query: GraphProviderQuery): Promise<PanelCandidate[]> {
  const queryKey = process.env.ANVAYA_TWG_QUERY_KEY;
  if (!queryKey) return [];

  const projectKey = sanitizeProjectKey(query.projectKey ?? '');
  const variables = {
    queryKey,
    queryParams: {
      text: sanitizeSearchTerm(query.text),
      issueKey: sanitizeSearchTerm(query.title),
      projectKey,
      limit: query.limit ?? 12,
    },
  };

  const response = await getRequester(query.auth).requestTeamworkGraph(SIMILAR_EVIDENCE_QUERY, variables);
  const body = await response.json() as GraphObject;
  if (Array.isArray(body?.errors) && body.errors.length > 0) {
    throw new Error(body.errors.map((error: GraphObject) => error.message ?? 'GraphQL error').join('; '));
  }
  return extractGraphCandidates(body);
}

/* ------------------------------------------------------------------------- *
 * Incident-context provider (Candidate contract used by the cause engine)
 * ------------------------------------------------------------------------- */

/**
 * Persisted Cypher query projection. Register the query in the Atlassian Query
 * Builder and set ANVAYA_TWG_SERVICE_QUERY_KEY. Set ANVAYA_TWG_SERVICE_QUERY
 * to override this document if your workspace schema differs.
 */
export const SERVICE_CONTEXT_QUERY = `
query anvayaServiceContext($queryKey: String!, $queryParams: CypherRequestParams, $first: Int!) {
  customQuery(queryKey: $queryKey, queryParams: $queryParams, first: $first) {
    edges {
      node {
        columns {
          value {
            __typename
            ... on CypherQueryResultListNode {
              nodes {
                id
                data {
                  __typename
                  ... on ExternalCommit {
                    id message description committedAt url repository { name }
                  }
                  ... on ExternalPullRequest {
                    id title description mergedAt url state
                    additions deletions changedFiles reviewerCount buildStatus
                  }
                  ... on ExternalDeployment {
                    id name description createdAt url environment status buildStatus
                  }
                  ... on ExternalFeatureFlag {
                    id name description updatedAt url environment
                  }
                  ... on JiraWorkItem {
                    id key summary description createdAt webUrl
                    status { name } resolution { name } labels
                  }
                  ... on ConfluencePage {
                    id title createdAt url
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}
`;

type AnyRecord = Record<string, any>;

function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function firstText(value: AnyRecord | undefined, keys: string[]): string {
  if (!value) return '';
  for (const key of keys) {
    const found = text(value[key]);
    if (found) return found;
  }
  return '';
}

function numberValue(value: unknown): number | undefined {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function labelList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((label) => text(label)).filter(Boolean);
  if (typeof value === 'string') return value.split(/[,\s]+/).map((label) => label.trim()).filter(Boolean);
  return [];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toServiceCandidate(
  node: AnyRecord,
  serviceName: string,
  incidentKey: string,
  cutoff: number,
  site: string,
): Candidate | null {
  const typename = text(node.__typename);
  const id = firstText(node, ['id', 'key']);
  const timestamp = firstText(node, ['createdAt', 'committedAt', 'mergedAt', 'updatedAt', 'timestamp']);
  if (!id || !timestamp || Number.isNaN(Date.parse(timestamp))) return null;
  const isRecent = Date.parse(timestamp) >= cutoff;

  const base = {
    timestamp,
    linkedService: firstText(node, ['service', 'linkedService']) || serviceName,
    url: firstText(node, ['webUrl', 'url', 'htmlUrl']) || `${site}/browse/${id}`,
    isAfterHours: isAfterHours(timestamp),
  };

  const candidate = ((): Candidate | null => {
    switch (typename) {
    case 'ExternalCommit': {
      if (!isRecent) return null;
      const summary = firstText(node, ['message', 'title']) || `Commit ${id.slice(0, 8)}`;
      return {
        ...base,
        id: `commit:${id}`,
        type: 'pullRequest',
        summary,
        description: firstText(node, ['description']) || summary,
        metadata: { kind: 'commit', repository: text(node.repository?.name) },
      };
    }
    case 'ExternalPullRequest': {
      if (!isRecent) return null;
      const summary = firstText(node, ['title', 'name']) || `Pull request ${id}`;
      const additions = numberValue(node.additions);
      const deletions = numberValue(node.deletions);
      const size = additions !== undefined || deletions !== undefined
        ? (additions ?? 0) + (deletions ?? 0)
        : numberValue(node.changedFiles);
      return {
        ...base,
        id: `pullRequest:${id}`,
        type: 'pullRequest',
        summary,
        description: firstText(node, ['description']) || summary,
        metadata: {
          kind: 'pullRequest',
          ...(size !== undefined ? { prSize: size } : {}),
          ...(() => {
            const reviewers = numberValue(node.reviewerCount);
            return reviewers !== undefined ? { reviewerCount: reviewers } : {};
          })(),
          ...(firstText(node, ['buildStatus']) ? { buildStatus: firstText(node, ['buildStatus']) } : {}),
        },
      };
    }
    case 'ExternalDeployment': {
      if (!isRecent) return null;
      const summary = firstText(node, ['name', 'title']) || `Deployment ${id}`;
      return {
        ...base,
        id: `deployment:${id}`,
        type: 'deployment',
        summary,
        description: firstText(node, ['description']) || summary,
        metadata: {
          kind: 'deployment',
          ...(firstText(node, ['environment']) ? { environment: firstText(node, ['environment']) } : {}),
          ...(firstText(node, ['buildStatus', 'status'])
            ? { buildStatus: firstText(node, ['buildStatus', 'status']) }
            : {}),
        },
      };
    }
    case 'ExternalFeatureFlag': {
      if (!isRecent) return null;
      const summary = firstText(node, ['name', 'title']) || `Feature flag ${id}`;
      return {
        ...base,
        id: `featureFlag:${id}`,
        type: 'featureFlag',
        summary,
        description: firstText(node, ['description']) || summary,
        metadata: {
          kind: 'featureFlag',
          ...(firstText(node, ['environment']) ? { environment: firstText(node, ['environment']) } : {}),
        },
      };
    }
    case 'JiraWorkItem': {
      const key = firstText(node, ['key']);
      if (key && key === incidentKey) return null;
      const summary = firstText(node, ['summary', 'title']) || key || `Issue ${id}`;
      const resolution = text(node.resolution?.name);
      return {
        ...base,
        id: `pastIncident:${key || id}`,
        type: 'pastIncident',
        summary,
        description: firstText(node, ['description']) || summary,
        url: firstText(node, ['webUrl']) || `${site}/browse/${key || id}`,
        metadata: {
          kind: 'jira',
          ...(resolution ? { resolution } : {}),
          labels: labelList(node.labels),
        },
      };
    }
    case 'ConfluencePage': {
      const summary = firstText(node, ['title', 'name']) || `Runbook ${id}`;
      return {
        ...base,
        id: `runbook:${id}`,
        type: 'runbook',
        summary,
        description: firstText(node, ['description']) || summary,
        url: firstText(node, ['url', 'webUrl']) || `${site}/wiki/pages/${id}`,
        metadata: { kind: 'confluence', labels: labelList(node.labels) },
      };
    }
    default:
      return null;
    }
  })();
  if (!candidate) return null;
  return {
    ...candidate,
    metadata: { ...candidate.metadata, isAfterHours: base.isAfterHours },
  };
}

/** Convert a `customQuery` response into standardised context Candidates. */
export function normaliseServiceGraph(
  payload: unknown,
  serviceName: string,
  incidentKey = '',
  now = new Date(),
  site = siteBaseUrl(),
): Candidate[] {
  const data = payload as GraphResponse['data'] | undefined;
  const edges = (data as AnyRecord | undefined)?.customQuery?.edges;
  if (!Array.isArray(edges)) return [];

  const nodes: AnyRecord[] = [];
  for (const edge of edges) {
    const columns = (edge as AnyRecord)?.node?.columns;
    if (!Array.isArray(columns)) continue;
    for (const column of columns) {
      const values = (column as AnyRecord)?.value?.nodes;
      if (Array.isArray(values)) {
        for (const entry of values) {
          if (entry?.data) nodes.push(entry.data as AnyRecord);
        }
      } else if ((column as AnyRecord)?.value?.data) {
        nodes.push((column as AnyRecord).value.data as AnyRecord);
      }
    }
  }

  const cutoff = now.getTime() - 48 * HOUR_IN_MS;
  const candidates: Candidate[] = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    const candidate = toServiceCandidate(node, serviceName, incidentKey, cutoff, site);
    if (!candidate || seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    candidates.push(candidate);
  }
  return candidates;
}

const HOUR_IN_MS = 3_600_000;

function defaultGraphClient(context: ProviderContext): GraphClient {
  const auth: AuthMode = context.useAppAuth
    ? { kind: 'app' }
    : { kind: 'user', ...(context.accountId ? { accountId: context.accountId } : {}) };
  const requester = getRequester(auth);
  return {
    query: (query, variables) => withTimeout(
      (async () => {
        const response = await requester.requestTeamworkGraph(query, variables);
        return await response.json() as GraphResponse;
      })(),
      context.timeoutMs ?? 5000,
      'Teamwork Graph query',
    ),
  };
}

/** Teamwork Graph provider. Empty results and errors are logged, never thrown. */
export class TeamworkGraphProvider {
  readonly name = 'teamwork-graph';
  private readonly context: ProviderContext;
  /** Set when the provider degraded to an empty result; read by the router. */
  lastError?: string;

  constructor(context: ProviderContext = {}) {
    this.context = context;
  }

  async getCandidates(serviceName: string, incidentKey = ''): Promise<Candidate[]> {
    this.lastError = undefined;
    const queryKey = this.context.serviceQueryKey ?? process.env.ANVAYA_TWG_SERVICE_QUERY_KEY;
    if (!queryKey) {
      this.lastError = 'query key not configured';
      this.context.logger?.('Anvaya: Teamwork Graph query key not configured');
      return [];
    }

    const client = this.context.graphClient ?? defaultGraphClient(this.context);
    const query = process.env.ANVAYA_TWG_SERVICE_QUERY || SERVICE_CONTEXT_QUERY;
    let response: GraphResponse;
    try {
      response = await client.query(query, {
        queryKey,
        queryParams: { serviceName, incidentKey, since: 'PT48H' },
        first: 25,
      });
    } catch (error) {
      this.lastError = errorMessage(error);
      this.context.logger?.(`Anvaya: Teamwork Graph failed: ${this.lastError}`);
      return [];
    }

    if (response.errors?.length) {
      this.lastError = response.errors.map((e) => e.message ?? 'unknown').join('; ');
      this.context.logger?.(`Anvaya: Teamwork GraphQL errors: ${this.lastError}`);
      return [];
    }

    const candidates = normaliseServiceGraph(
      response.data,
      serviceName,
      incidentKey,
      this.context.now ?? new Date(),
      this.context.siteUrl ?? siteBaseUrl(),
    );
    this.context.logger?.(`Anvaya: Teamwork Graph returned ${candidates.length} candidates`);
    return candidates;
  }
}
