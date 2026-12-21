/** Main resolver: builds the data returned to the Custom UI issue panel. */

import api, { route } from '@forge/api';
import { fetchCandidates, getCandidates, type ProviderStatus } from '../providers/index';
import { adfToText, getRequester } from '../providers/shared';
import type { CandidateMetadata, ProviderContext } from '../providers/types';
import { scoreCandidates as rankCandidates } from '../cause-ranking/engine';
import type { CauseType, Incident } from '../cause-ranking/types';
import { scoreCandidates } from '../scoring/engine';
import type { ScoredCandidate, ScoreQuery } from '../scoring/types';

export const SUGGESTION_PROPERTY = 'anvaya-suggestion';
export const CONFIRMED_PROPERTY = 'anvaya-confirmed-cause';

export interface PanelRequest {
  issueKey?: string;
  context?: {
    issueKey?: string;
    extension?: { issue?: { key?: string } };
    jira?: { issueKey?: string };
  };
}

export interface Confirmation {
  candidateId: string;
  title: string;
  url: string;
  source: string;
  confirmedAt: string;
  confirmedBy?: string | null;
}

export interface Suggestion {
  issueKey: string;
  generatedAt: string;
  scored: ScoredCandidate[];
}

export interface PanelData {
  issueKey: string;
  generatedAt: string;
  scored: ScoredCandidate[];
  sources: ProviderStatus[];
  confirmed: Confirmation | null;
  note?: string;
}

interface JiraIssue {
  key?: string;
  fields?: {
    summary?: string;
    description?: unknown;
    project?: { key?: string };
    labels?: string[];
    priority?: { name?: string };
    issuetype?: { name?: string };
  };
}

export function isValidIssueKey(issueKey: string): boolean {
  return /^[A-Z][A-Z0-9_]*-\d+$/i.test(issueKey);
}

export function resolveIssueKey(request: PanelRequest = {}): string {
  return (
    request.issueKey ??
    request.context?.extension?.issue?.key ??
    request.context?.issueKey ??
    request.context?.jira?.issueKey ??
    ''
  );
}

async function fetchIssue(issueKey: string): Promise<JiraIssue> {
  const fields = 'summary,description,project,labels,priority,issuetype';
  const response = await getRequester({ kind: 'user' }).requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=${fields}`,
  );
  if (!response.ok) throw new Error(`Could not read ${issueKey} (${response.status})`);
  return await response.json() as JiraIssue;
}

/** Labels such as `service/checkout` provide a light-weight service hint. */
export function serviceFromLabels(labels: string[]): string | undefined {
  for (const label of labels) {
    const match = /^(?:service|svc)[/:_-](.+)$/i.exec(label);
    if (match) return match[1];
  }
  return undefined;
}

export function toScoreQuery(issue: JiraIssue, fallbackKey: string): ScoreQuery {
  const fields = issue.fields ?? {};
  const labels = Array.isArray(fields.labels) ? fields.labels : [];
  return {
    title: fields.summary || fallbackKey,
    description: adfToText(fields.description),
    projectKey: fields.project?.key,
    severity: fields.priority?.name,
    labels,
    service: serviceFromLabels(labels),
  };
}

export async function readIssueProperty<T>(issueKey: string, propertyKey: string): Promise<T | null> {
  try {
    const response = await getRequester({ kind: 'user' }).requestJira(
      route`/rest/api/3/issue/${issueKey}/properties/${propertyKey}`,
    );
    if (response.status === 404) return null;
    if (!response.ok) return null;
    const body = await response.json() as { value?: T };
    return body.value ?? null;
  } catch {
    return null;
  }
}

export async function writeIssueProperty<T>(issueKey: string, propertyKey: string, value: T): Promise<void> {
  if (!isValidIssueKey(issueKey)) throw new Error(`Invalid issue key: ${issueKey}`);
  const response = await getRequester({ kind: 'user' }).requestJira(
    route`/rest/api/3/issue/${issueKey}/properties/${propertyKey}`,
    { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) },
  );
  if (!response.ok) throw new Error(`Could not write issue property (${response.status})`);
}

function emptyPanel(issueKey: string, note: string): PanelData {
  return {
    issueKey,
    generatedAt: new Date().toISOString(),
    scored: [],
    sources: [],
    confirmed: null,
    note,
  };
}

export async function getScoreData(request: PanelRequest = {}): Promise<PanelData> {
  const issueKey = resolveIssueKey(request);
  if (!issueKey) return emptyPanel('', 'Open this panel from a Jira incident to see candidates.');

  let query: ScoreQuery = { title: issueKey, description: '' };
  try {
    query = toScoreQuery(await fetchIssue(issueKey), issueKey);
  } catch {
    // Still attempt a search using the key when issue fields cannot be read.
  }

  const { candidates, sources } = await fetchCandidates({
    text: `${query.title} ${query.description}`,
    title: query.title,
    projectKey: query.projectKey,
    limit: 12,
    auth: { kind: 'user' },
  });

  let scored = scoreCandidates(query, candidates).slice(0, 5);
  const confirmed = await readIssueProperty<Confirmation>(issueKey, CONFIRMED_PROPERTY);
  const cached = await readIssueProperty<Suggestion>(issueKey, SUGGESTION_PROPERTY);

  let note: string | undefined;
  if (scored.length === 0 && cached?.scored?.length) {
    scored = cached.scored.slice(0, 5);
    note = 'Showing suggestions precomputed when this incident was created.';
  }

  return { issueKey, generatedAt: new Date().toISOString(), scored, sources, confirmed, ...(note ? { note } : {}) };
}

/* ------------------------------------------------------------------------- *
 * score-resolver — shared by the Custom UI panel and all Rovo actions
 * ------------------------------------------------------------------------- */

export interface ScoreResolverRequest {
  issueKey?: string;
  context?: {
    issueKey?: string;
    extension?: { issue?: { key?: string } };
  };
}

export interface RankedCauseView {
  id: string;
  type: CauseType;
  timestamp: string;
  summary: string;
  description: string;
  url: string;
  score: number;
  confidence: 'High' | 'Medium' | 'Low';
  metadata: CandidateMetadata;
}

export interface ScoreResolverResult {
  incident: Incident;
  ranked: RankedCauseView[];
  provider: string;
  errors: string[];
  abstain: boolean;
}

interface ScoreIssueFields {
  summary?: string;
  created?: string;
  labels?: string[];
  description?: { content?: Array<{ content?: Array<{ text?: string }> }> };
}

function toRankedCauseView(item: ReturnType<typeof rankCandidates>[number]): RankedCauseView {
  const source = item.candidate as import('../providers/types').Candidate;
  return {
    id: source.id ?? item.candidate.summary,
    type: source.type,
    timestamp: source.timestamp,
    summary: source.summary,
    description: source.description,
    url: source.url ?? '',
    score: Number(item.score.toFixed(3)),
    confidence: item.score >= 0.7 ? 'High' : item.score >= 0.45 ? 'Medium' : 'Low',
    metadata: source.metadata,
  };
}

/** Issue -> provider layer -> scoring engine -> top five ranked suspects. */
export const scoreHandler = async (
  payload: ScoreResolverRequest,
  context?: unknown,
): Promise<ScoreResolverResult> => {
  const issueKey = payload.issueKey
    ?? payload.context?.extension?.issue?.key
    ?? payload.context?.issueKey
    ?? '';
  const errors: string[] = [];
  console.log(`Anvaya score-resolver: issueKey=${issueKey}`);

  let fields: ScoreIssueFields = {};
  try {
    const response = await api.asUser().requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=summary,description,created,labels`,
    );
    if (!response.ok) throw new Error(`Jira returned ${response.status}`);
    const body = await response.json() as { fields?: ScoreIssueFields };
    fields = body.fields ?? {};
  } catch (error) {
    console.error('Anvaya issue lookup error:', error);
    errors.push(`Jira issue lookup failed for ${issueKey}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const labels = Array.isArray(fields.labels) ? fields.labels.map(String) : [];
  const serviceName = labels.find((label) => /^(service|svc)[/:_-]/i.test(label))?.split(/[:/-]/)[1]
    ?? labels[0]
    ?? 'unknown';

  const providerContext = {
    ...(context && typeof context === 'object' ? context : {}),
    useAppAuth: false,
  } as ProviderContext;
  const outcome = await getCandidates(issueKey, serviceName, providerContext);
  errors.push(...outcome.errors);

  const incident: Incident = {
    key: issueKey,
    summary: fields.summary ?? '',
    description: fields.description?.content?.[0]?.content?.[0]?.text || '',
    created: fields.created ?? '',
    labels,
    service: serviceName,
  };
  const ranked = rankCandidates(incident, outcome.candidates);

  return {
    incident,
    ranked: ranked.slice(0, 5).map(toRankedCauseView),
    provider: outcome.provider,
    errors,
    abstain: ranked.length === 0 || ranked[0].score < 0.35,
  };
};
