/** Fallback provider: Jira REST v3 search for similar incidents. */

import { route } from '@forge/api';
import type { Candidate as PanelCandidate } from '../scoring/types';
import type { AuthMode } from './shared';
import {
  adfToText,
  escapeJqlValue,
  getRequester,
  isAfterHours,
  sanitizeProjectKey,
  sanitizeSearchTerm,
  siteBaseUrl,
  withTimeout,
} from './shared';
import type { Candidate, CandidateType, JiraClient, JiraIssue, ProviderContext } from './types';

export interface JiraProviderQuery {
  text: string;
  projectKey?: string;
  limit?: number;
  auth?: AuthMode;
}

interface LegacyJiraIssue {
  id: string;
  key: string;
  fields?: {
    summary?: string;
    description?: unknown;
    created?: string;
    project?: { key?: string };
    labels?: string[];
    priority?: { name?: string };
    status?: { name?: string };
    issuetype?: { name?: string };
  };
}

export function normaliseJiraIssue(issue: LegacyJiraIssue): PanelCandidate {
  const fields = issue.fields ?? {};
  const title = fields.summary || issue.key;
  return {
    id: `jira:${issue.key}`,
    kind: 'incident',
    title,
    text: adfToText(fields.description) || title,
    url: `${siteBaseUrl()}/browse/${issue.key}`,
    source: 'jira',
    createdAt: fields.created,
    projectKey: fields.project?.key,
    labels: Array.isArray(fields.labels) ? fields.labels : [],
    meta: {
      priority: fields.priority?.name ?? '',
      status: fields.status?.name ?? '',
      type: fields.issuetype?.name ?? '',
    },
  };
}

export async function fetchJiraCandidates(query: JiraProviderQuery): Promise<PanelCandidate[]> {
  const term = sanitizeSearchTerm(query.text);
  if (!term) return [];

  const project = sanitizeProjectKey(query.projectKey ?? '');
  const clauses = [`text ~ "${term}"`];
  if (project) clauses.push(`project = ${project}`);
  const jql = `${clauses.join(' AND ')} ORDER BY created DESC`;
  const fields = 'summary,description,created,project,labels,priority,status,issuetype';
  const limit = String(query.limit ?? 12);

  const response = await getRequester(query.auth).requestJira(
    route`/rest/api/3/search/jql?jql=${jql}&fields=${fields}&maxResults=${limit}`,
  );
  if (!response.ok) {
    throw new Error(`Jira search failed with status ${response.status}`);
  }

  const body = await response.json() as { issues?: LegacyJiraIssue[] };
  return (body.issues ?? []).map(normaliseJiraIssue);
}

/* ------------------------------------------------------------------------- *
 * Incident-context provider (Candidate contract used by the cause engine)
 * ------------------------------------------------------------------------- */

/** `labels in (serviceName) OR component = serviceName`, safely quoted. */
export function buildServiceJql(serviceName: string): string {
  const service = escapeJqlValue(serviceName);
  if (!service) return '';
  return `labels in ("${service}") OR component = "${service}" ORDER BY created DESC`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function defaultJiraClient(context: ProviderContext): JiraClient {
  const auth: AuthMode = context.useAppAuth
    ? { kind: 'app' }
    : { kind: 'user', ...(context.accountId ? { accountId: context.accountId } : {}) };
  const requester = getRequester(auth);
  return {
    search: (jql, maxResults) => withTimeout(
      (async () => {
        const fields = 'summary,description,created,updated,labels,components,resolution,status,issuelinks,comment';
        const response = await requester.requestJira(
          route`/rest/api/3/search/jql?jql=${jql}&fields=${fields}&maxResults=${String(maxResults)}`,
        );
        if (!response.ok) throw new Error(`Jira search failed with status ${response.status}`);
        const body = await response.json() as { issues?: JiraIssue[] };
        return body.issues ?? [];
      })(),
      context.timeoutMs ?? 5000,
      'Jira REST search',
    ),
  };
}

/** Map Jira issues, issue links and recent comments into context Candidates. */
export function normaliseServiceIssues(
  issues: JiraIssue[],
  serviceName: string,
  incidentKey: string,
  site = siteBaseUrl(),
): Candidate[] {
  const candidates: Candidate[] = [];
  const seen = new Set<string>();
  const add = (candidate: Candidate): void => {
    if (seen.has(candidate.id)) return;
    seen.add(candidate.id);
    candidates.push(candidate);
  };

  for (const issue of issues) {
    const fields = issue.fields ?? {};
    const key = issue.key ?? '';
    if (key && key === incidentKey) continue;

    const timestamp = fields.created ?? fields.updated ?? '';
    if (!timestamp || Number.isNaN(Date.parse(timestamp))) continue;

    const comments = Array.isArray(fields.comment?.comments) ? fields.comment?.comments ?? [] : [];
    const recentComments = [...comments]
      .sort((a, b) => String(b.created ?? '').localeCompare(String(a.created ?? '')))
      .slice(0, 2)
      .map((comment) => adfToText(comment.body))
      .filter(Boolean);

    const labels = Array.isArray(fields.labels) ? fields.labels : [];
    const summary = fields.summary || key || 'Untitled issue';
    add({
      id: `pastIncident:${key || issue.id || 'unknown'}`,
      type: 'pastIncident',
      timestamp,
      summary,
      description: [adfToText(fields.description), ...recentComments.map((text) => `Comment: ${text}`)]
        .filter(Boolean)
        .join('\n') || summary,
      linkedService: serviceName,
      url: `${site}/browse/${key}`,
      metadata: {
        kind: 'jira',
        labels,
        ...(fields.resolution?.name ? { resolution: fields.resolution.name } : {}),
        isAfterHours: isAfterHours(timestamp),
      },
    });

    for (const link of Array.isArray(fields.issuelinks) ? fields.issuelinks : []) {
      const target = link.outwardIssue ?? link.inwardIssue;
      if (!target) continue;
      const linkType = link.type?.name ?? '';
      let type: CandidateType | undefined;
      if (/deploy|release/i.test(linkType)) type = 'deployment';
      else if (/pull request|\bpr\b|commit/i.test(linkType)) type = 'pullRequest';
      if (!type) continue;

      const targetFields = target.fields ?? {};
      const linkedTimestamp = targetFields.created ?? '';
      if (!linkedTimestamp || Number.isNaN(Date.parse(linkedTimestamp))) continue;
      const linkedKey = target.key ?? '';
      add({
        id: `${type}:${linkedKey || linkType}`,
        type,
        timestamp: linkedTimestamp,
        summary: targetFields.summary || linkedKey || `${type} ${linkType}`,
        description: adfToText(targetFields.description) || `${type} linked from ${key}`,
        linkedService: serviceName,
        url: `${site}/browse/${linkedKey}`,
        metadata: { kind: 'issue-link', labels: [], isAfterHours: isAfterHours(linkedTimestamp) },
      });
    }

    // Some instances expose deployments via custom fields (e.g. customfield_12345).
    for (const [fieldKey, value] of Object.entries(fields)) {
      if (!/deployment/i.test(fieldKey)) continue;
      const entries = Array.isArray(value) ? value : [value];
      for (const entry of entries) {
        if (!entry || typeof entry !== 'object') continue;
        const record = entry as Record<string, unknown>;
        const deploymentTimestamp = String(record.createdAt ?? record.created ?? record.deployedAt ?? '');
        if (!deploymentTimestamp || Number.isNaN(Date.parse(deploymentTimestamp))) continue;
        add({
          id: `deployment:${String(record.id ?? record.name ?? deploymentTimestamp)}`,
          type: 'deployment',
          timestamp: deploymentTimestamp,
          summary: String(record.name ?? record.title ?? 'Deployment'),
          description: String(record.description ?? ''),
          linkedService: serviceName,
          url: String(record.url ?? `${site}/browse/${key}`),
          metadata: {
            kind: 'deployment-field',
            labels: [],
            ...(record.environment ? { environment: String(record.environment) } : {}),
            isAfterHours: isAfterHours(deploymentTimestamp),
          },
        });
      }
    }
  }

  return candidates;
}

/** Jira REST v3 fallback provider. Errors are logged and become an empty result. */
export class JiraRestProvider {
  readonly name = 'jira-rest';
  private readonly context: ProviderContext;
  /** Set when the provider degraded to an empty result; read by the router. */
  lastError?: string;

  constructor(context: ProviderContext = {}) {
    this.context = context;
  }

  async getCandidates(serviceName: string, incidentKey = ''): Promise<Candidate[]> {
    this.lastError = undefined;
    const jql = buildServiceJql(serviceName);
    if (!jql) {
      this.lastError = 'no service name';
      this.context.logger?.('Anvaya: Jira fallback skipped, no service name');
      return [];
    }

    const client = this.context.jiraClient ?? defaultJiraClient(this.context);
    let issues: JiraIssue[];
    try {
      issues = await client.search(jql, 25);
    } catch (error) {
      this.lastError = errorMessage(error);
      this.context.logger?.(`Anvaya: Jira REST failed: ${this.lastError}`);
      return [];
    }
    if (!Array.isArray(issues)) return [];

    const candidates = normaliseServiceIssues(
      issues,
      serviceName,
      incidentKey,
      this.context.siteUrl ?? siteBaseUrl(),
    );
    this.context.logger?.(`Anvaya: Jira REST returned ${candidates.length} candidates`);
    return candidates;
  }
}
