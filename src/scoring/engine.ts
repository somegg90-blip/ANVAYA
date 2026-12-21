/**
 * Deterministic, pure scoring engine.
 *
 * total = Σ (normalised signal × weight) × 100
 * No ML, no network calls, no hidden state — the same inputs always produce
 * the same output, which makes the ranking easy to test and explain.
 */

import type {
  Candidate,
  CandidateSource,
  Score,
  ScoreQuery,
  ScoredCandidate,
  Signal,
  SignalName,
  SignalWeights,
} from './types';
import { buildBM25Index, bm25Score, normalise, tokenize } from '../utils/bm25';
import { jaccard } from '../utils/jaccard';

/** Weights sum to 1.0. Change them in one place to retune the engine. */
export const DEFAULT_WEIGHTS: SignalWeights = {
  similarity: 0.36,
  overlap: 0.14,
  recency: 0.12,
  sameProject: 0.1,
  sameService: 0.1,
  authority: 0.1,
  severity: 0.08,
};

const AUTHORITY: Record<CandidateSource, number> = {
  jira: 1,
  'teamwork-graph': 0.95,
  confluence: 0.8,
};

const SEVERITY_RANK: Record<string, number> = {
  highest: 4,
  high: 3,
  medium: 2,
  low: 1,
  lowest: 0,
};

/** Evidence loses half its value every 180 days. */
const RECENCY_HALF_LIFE_DAYS = 180;

const REASON_BY_SIGNAL: Partial<Record<SignalName, string>> = {
  similarity: 'strong text similarity to this incident',
  overlap: 'shares key vocabulary with this incident',
  recency: 'recent evidence',
  sameProject: 'same project',
  sameService: 'mentions the same service',
  severity: 'matching or higher severity',
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function recencyValue(createdAt: string | undefined, now: Date): number {
  if (!createdAt) return 0;
  const timestamp = Date.parse(createdAt);
  if (Number.isNaN(timestamp)) return 0;
  const ageInDays = Math.max(0, (now.getTime() - timestamp) / 86_400_000);
  return Math.pow(0.5, ageInDays / RECENCY_HALF_LIFE_DAYS);
}

function severityValue(querySeverity: string | undefined, candidateSeverity: string | undefined): number {
  if (!querySeverity) return 0.5;
  const queryRank = SEVERITY_RANK[querySeverity.toLowerCase()] ?? 2;
  const candidateRank = SEVERITY_RANK[(candidateSeverity ?? '').toLowerCase()];
  if (candidateRank === undefined) return 0.25;
  return clamp01(candidateRank / queryRank);
}

function matchesService(query: ScoreQuery, candidate: Candidate): number {
  const service = (query.service ?? '').trim().toLowerCase();
  if (!service) return 0;
  const haystack = [
    candidate.meta.service,
    candidate.labels.join(' '),
    candidate.title,
    candidate.text,
  ].join(' ').toLowerCase();
  return haystack.includes(service) ? 1 : 0;
}

function confidenceFor(total: number): Score['confidence'] {
  if (total >= 68) return 'high';
  if (total >= 42) return 'medium';
  return 'low';
}

function scoreFor(
  query: ScoreQuery,
  candidate: Candidate,
  queryTokens: string[],
  titleTokens: string[],
  documentTokens: string[],
  index: ReturnType<typeof buildBM25Index>,
  now: Date,
  weights: SignalWeights,
): ScoredCandidate {
  const rawSimilarity = bm25Score(queryTokens, documentTokens, index);
  const titleOverlap = jaccard(titleTokens, tokenize(candidate.title));
  const bodyOverlap = jaccard(queryTokens, documentTokens);
  const sameProjectValue = query.projectKey && candidate.projectKey === query.projectKey ? 1 : 0;

  const signals: Signal[] = [
    {
      name: 'similarity',
      value: clamp01(normalise(rawSimilarity)),
      weight: weights.similarity,
      note: `BM25 similarity ${rawSimilarity.toFixed(2)}`,
    },
    {
      name: 'overlap',
      value: clamp01(titleOverlap * 0.7 + bodyOverlap * 0.3),
      weight: weights.overlap,
      note: 'token overlap',
    },
    {
      name: 'recency',
      value: recencyValue(candidate.createdAt, now),
      weight: weights.recency,
      note: 'recency (180-day half-life)',
    },
    {
      name: 'sameProject',
      value: sameProjectValue,
      weight: weights.sameProject,
      note: sameProjectValue ? `project ${candidate.projectKey}` : 'different or unknown project',
    },
    {
      name: 'sameService',
      value: matchesService(query, candidate),
      weight: weights.sameService,
      note: query.service ? `service ${query.service}` : 'no service provided',
    },
    {
      name: 'authority',
      value: AUTHORITY[candidate.source] ?? 0.5,
      weight: weights.authority,
      note: candidate.source,
    },
    {
      name: 'severity',
      value: severityValue(query.severity, candidate.meta.priority),
      weight: weights.severity,
      note: `priority ${candidate.meta.priority ?? 'unknown'}`,
    },
  ];

  const total = Math.round(signals.reduce((sum, signal) => sum + signal.value * signal.weight, 0) * 100);
  const reasons = signals
    .filter((signal) => signal.value >= 0.6 && REASON_BY_SIGNAL[signal.name])
    .map((signal) => REASON_BY_SIGNAL[signal.name] as string);

  return {
    candidate,
    score: { total, confidence: confidenceFor(total), breakdown: signals },
    reasons,
  };
}

/** Score and rank candidates. Ties break on ID so the order is stable. */
export function scoreCandidates(
  query: ScoreQuery,
  candidates: Candidate[],
  weights: SignalWeights = DEFAULT_WEIGHTS,
): ScoredCandidate[] {
  if (candidates.length === 0) return [];

  const now = query.now ?? new Date();
  const queryTokens = tokenize(`${query.title} ${query.description}`);
  const titleTokens = tokenize(query.title);
  const documents = candidates.map((candidate) => tokenize(`${candidate.title} ${candidate.text}`));
  const index = buildBM25Index(documents);

  return candidates
    .map((candidate, position) =>
      scoreFor(query, candidate, queryTokens, titleTokens, documents[position], index, now, weights))
    .sort((a, b) => b.score.total - a.score.total || a.candidate.id.localeCompare(b.candidate.id));
}
