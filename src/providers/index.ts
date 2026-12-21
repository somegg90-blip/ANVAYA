/**
 * Provider router: Teamwork Graph first, then Jira REST v3, then Confluence REST.
 * Every provider is independent — one failing never blocks the others.
 */

import type { Candidate as PanelCandidate } from '../scoring/types';
import type { AuthMode } from './shared';
import { withTimeout } from './shared';
import { fetchConfluenceCandidates } from './confluence-rest';
import { fetchGraphCandidates, TeamworkGraphProvider } from './teamwork-graph';
import { fetchJiraCandidates, JiraRestProvider } from './jira-rest';
import type { Candidate, ProviderContext, ProviderOutcome } from './types';

export type ProviderName = 'teamwork-graph' | 'jira' | 'confluence';

export interface ProviderQuery {
  text: string;
  title: string;
  projectKey?: string;
  limit?: number;
  auth?: AuthMode;
}

export interface ProviderStatus {
  name: ProviderName;
  ok: boolean;
  count: number;
  error?: string;
  note?: string;
}

export interface ProviderResult {
  candidates: PanelCandidate[];
  sources: ProviderStatus[];
}

function dedupe(candidates: PanelCandidate[]): PanelCandidate[] {
  const seen = new Set<string>();
  const unique: PanelCandidate[] = [];
  for (const candidate of candidates) {
    const titleKey = candidate.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const key = candidate.id || `${candidate.source}:${titleKey}`;
    if (seen.has(key) || seen.has(`title:${titleKey}`)) continue;
    seen.add(key);
    seen.add(`title:${titleKey}`);
    unique.push(candidate);
  }
  return unique;
}

export async function fetchCandidates(query: ProviderQuery): Promise<ProviderResult> {
  const limit = query.limit ?? 12;
  const candidates: PanelCandidate[] = [];
  const sources: ProviderStatus[] = [];

  const plans: Array<{ name: ProviderName; run: () => Promise<PanelCandidate[]>; note?: string }> = [
    {
      name: 'teamwork-graph',
      run: () => fetchGraphCandidates({ ...query, limit }),
      note: process.env.ANVAYA_TWG_QUERY_KEY ? undefined : 'ANVAYA_TWG_QUERY_KEY is not set',
    },
    { name: 'jira', run: () => fetchJiraCandidates({ ...query, limit }) },
    { name: 'confluence', run: () => fetchConfluenceCandidates({ ...query, limit }) },
  ];

  for (const plan of plans) {
    try {
      const found = await plan.run();
      candidates.push(...found);
      sources.push({ name: plan.name, ok: true, count: found.length, ...(plan.note ? { note: plan.note } : {}) });
    } catch (error) {
      sources.push({
        name: plan.name,
        ok: false,
        count: 0,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { candidates: dedupe(candidates).slice(0, limit * 2), sources };
}

/* ------------------------------------------------------------------------- *
 * Incident-context router: Teamwork Graph first, Jira REST v3 as fallback
 * ------------------------------------------------------------------------- */

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Fetch standardised cause candidates for an incident and service.
 * Falls back to Jira when Teamwork Graph is empty, slow, or throws.
 */
export async function getCandidates(
  incidentKey: string,
  serviceName: string,
  context: ProviderContext = {},
): Promise<ProviderOutcome> {
  const errors: string[] = [];
  const log = context.logger ?? console.info;
  const timeoutMs = context.timeoutMs ?? 5000;

  const graphProvider = new TeamworkGraphProvider(context);
  let graphCandidates: Candidate[] = [];
  try {
    graphCandidates = await withTimeout(
      graphProvider.getCandidates(serviceName, incidentKey),
      timeoutMs,
      'TeamworkGraphProvider',
    );
  } catch (error) {
    errors.push(`teamwork-graph: ${errorMessage(error)}`);
    log(`Anvaya: TeamworkGraphProvider error: ${errorMessage(error)}`);
  }

  if (graphCandidates.length > 0) {
    log(`Anvaya: using TeamworkGraphProvider — ${graphCandidates.length} candidate(s) for ${serviceName}`);
    return { candidates: graphCandidates, provider: 'teamwork-graph', errors };
  }

  errors.push(`teamwork-graph: ${graphProvider.lastError ?? 'returned no candidates'}`);
  log(`Anvaya: TeamworkGraphProvider returned no candidates for ${serviceName} (${graphProvider.lastError ?? 'empty result'}); falling back to JiraRestProvider`);

  const jiraProvider = new JiraRestProvider(context);
  let jiraCandidates: Candidate[] = [];
  try {
    jiraCandidates = await withTimeout(
      jiraProvider.getCandidates(serviceName, incidentKey),
      timeoutMs,
      'JiraRestProvider',
    );
  } catch (error) {
    errors.push(`jira-rest: ${errorMessage(error)}`);
    log(`Anvaya: JiraRestProvider error: ${errorMessage(error)}`);
  }

  if (jiraCandidates.length > 0) {
    log(`Anvaya: using JiraRestProvider — ${jiraCandidates.length} candidate(s) for ${serviceName}`);
    return { candidates: jiraCandidates, provider: 'jira-rest', errors };
  }

  errors.push(`jira-rest: ${jiraProvider.lastError ?? 'returned no candidates'}`);
  log(`Anvaya: no provider returned candidates for ${serviceName}; rankings will abstain`);
  return { candidates: [], provider: 'jira-rest', errors };
}

export { TeamworkGraphProvider, JiraRestProvider };
export type { Candidate, CandidateMetadata, GraphClient, JiraClient, ProviderContext, ProviderOutcome } from './types';
