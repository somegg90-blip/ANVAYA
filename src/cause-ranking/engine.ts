/**
 * Deterministic incident-cause ranking.
 *
 *   score(c) = w_type × (0.40·exp(-dt/tau_type) + 0.30·(1/(1+d))
 *                        + 0.20·sim(c) + 0.10·risk(c))
 *
 * Pure functions only: no clocks, no network, no randomness. The same incident
 * and the same candidates always produce the same ranking.
 */

import { buildBM25Index, bm25Score, normalise, tokenize } from '../utils/bm25';
import { jaccard } from '../utils/jaccard';
import type {
  CandidateCause,
  CauseType,
  Incident,
  MetadataValue,
  RankedCause,
  RankingOptions,
  RankingResult,
  ScoringContext,
} from './types';

/** Decay constant in hours, per cause type. */
export const TYPE_TAU_HOURS: Record<CauseType, number> = {
  deployment: 6,
  pullRequest: 24,
  runbook: 72,
  featureFlag: 12,
  pastIncident: 48,
};

/** Base prior per cause type. */
export const TYPE_PRIORS: Record<CauseType, number> = {
  deployment: 1.0,
  pullRequest: 0.9,
  featureFlag: 0.7,
  pastIncident: 0.8,
  runbook: 0.5,
};

/** Risk flag contributions; their sum is clamped to 1.0. */
export const RISK_WEIGHTS = {
  production: 0.3,
  largeChange: 0.2,
  fewReviewers: 0.2,
  afterHours: 0.1,
  failedBuild: 0.2,
} as const;

export const ABSTAIN_BELOW = 0.35;
export const MIN_EVIDENCE = 2;

const HOUR_IN_MS = 3_600_000;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function metaString(value: MetadataValue | undefined): string {
  if (typeof value === 'string') return value.trim().toLowerCase();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).toLowerCase();
  return '';
}

function metaNumber(value: MetadataValue | undefined): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function metaBool(value: MetadataValue | undefined): boolean {
  if (typeof value === 'boolean') return value;
  const text = metaString(value);
  return text === 'true' || text === 'yes' || text === '1';
}

function normalisedLabels(value: MetadataValue | undefined): string[] {
  if (Array.isArray(value)) return value.map((label) => String(label).trim().toLowerCase()).filter(Boolean);
  if (typeof value === 'string') {
    return value.split(/[,\s]+/).map((label) => label.trim().toLowerCase()).filter(Boolean);
  }
  return [];
}

/** Labels carried by a candidate live in `metadata.labels`. */
export function candidateLabels(candidate: CandidateCause): string[] {
  return normalisedLabels(candidate.metadata.labels);
}

export function labelJaccard(incident: Incident, candidate: CandidateCause): number {
  return jaccard(
    incident.labels.map((label) => label.trim().toLowerCase()),
    candidateLabels(candidate),
  );
}

/** 0 for the same service, 1 for a linked service, 2 otherwise. */
export function graphHops(incident: Incident, candidate: CandidateCause): 0 | 1 | 2 {
  const service = incident.service.trim().toLowerCase();
  if (candidate.linkedService.trim().toLowerCase() === service) return 0;

  const metadata = candidate.metadata;
  const related = [
    ...normalisedLabels(metadata.relatedServices),
    ...normalisedLabels(metadata.linkedServices),
    ...normalisedLabels(metadata.linkedTo),
  ];
  if (related.includes(service)) return 1;
  if (metaBool(metadata.linked) || metaBool(metadata.graphLinked)) return 1;
  return 2;
}

/** Sum of the five risk flags. */
export function riskScore(candidate: CandidateCause): number {
  const metadata = candidate.metadata;
  let risk = 0;

  const environment = metaString(metadata.environment ?? metadata.env);
  if (environment === 'production' || environment === 'prod') risk += RISK_WEIGHTS.production;

  const linesChanged = metaNumber(metadata.linesChanged ?? metadata.changedLines);
  const filesChanged = metaNumber(metadata.changedFiles ?? metadata.filesChanged);
  const size = metaString(metadata.size);
  if (
    (linesChanged !== undefined && linesChanged >= 500) ||
    (filesChanged !== undefined && filesChanged >= 20) ||
    size === 'large' ||
    metaBool(metadata.large)
  ) {
    risk += RISK_WEIGHTS.largeChange;
  }

  const reviewers = metaNumber(metadata.reviewers ?? metadata.reviewCount);
  if (reviewers !== undefined && reviewers <= 1) risk += RISK_WEIGHTS.fewReviewers;

  const timestamp = Date.parse(candidate.timestamp);
  const hour = Number.isNaN(timestamp) ? 12 : new Date(timestamp).getUTCHours();
  if (metaBool(metadata.afterHours) || hour < 8 || hour >= 18) risk += RISK_WEIGHTS.afterHours;

  const buildStatus = metaString(metadata.buildStatus ?? metadata.build ?? metadata.ciStatus);
  if (buildStatus === 'failed' || buildStatus === 'failure' || metaBool(metadata.buildFailed ?? metadata.ciFailed)) {
    risk += RISK_WEIGHTS.failedBuild;
  }

  return clamp01(risk);
}

/** exp(-dt / tau_type); dt is measured in hours. */
export function timeDecay(type: CauseType, dtHours: number): number {
  return Math.exp(-Math.max(0, dtHours) / TYPE_TAU_HOURS[type]);
}

/** BM25 text similarity + Jaccard label overlap, clamped to 0..1. */
export function textSimilarity(
  incident: Incident,
  candidate: CandidateCause,
  context: ScoringContext,
): number {
  const candidateTokens = tokenize(`${candidate.summary} ${candidate.description}`);
  const rawBm25 = bm25Score(context.incidentTokens, candidateTokens, context.index);
  return clamp01(normalise(rawBm25) + labelJaccard(incident, candidate));
}

export function buildContext(incident: Incident, candidates: CandidateCause[]): ScoringContext {
  const incidentTime = Date.parse(incident.created);
  if (Number.isNaN(incidentTime)) throw new Error(`Invalid incident timestamp: ${incident.created}`);
  for (const candidate of candidates) {
    if (Number.isNaN(Date.parse(candidate.timestamp))) {
      throw new Error(`Invalid candidate timestamp: ${candidate.timestamp}`);
    }
  }

  const incidentText = `${incident.summary} ${incident.description}`;
  const corpus = [incidentText, ...candidates.map((candidate) => `${candidate.summary} ${candidate.description}`)];
  return {
    incidentTime,
    incidentTokens: tokenize(incidentText),
    incidentLabels: incident.labels.map((label) => label.trim().toLowerCase()),
    index: buildBM25Index(corpus.map(tokenize)),
  };
}

/** Score one candidate. `dt` is the absolute gap between the two timestamps. */
export function scoreCause(
  incident: Incident,
  candidate: CandidateCause,
  context: ScoringContext = buildContext(incident, [candidate]),
): RankedCause {
  const candidateTime = Date.parse(candidate.timestamp);
  const dtHours = Math.abs(candidateTime - context.incidentTime) / HOUR_IN_MS;
  const hops = graphHops(incident, candidate);
  const similarity = textSimilarity(incident, candidate, context);
  const risk = riskScore(candidate);
  const prior = TYPE_PRIORS[candidate.type];

  const components = {
    time: 0.4 * timeDecay(candidate.type, dtHours),
    proximity: 0.3 * (1 / (1 + hops)),
    similarity: 0.2 * similarity,
    risk: 0.1 * risk,
  };
  const score = prior * (components.time + components.proximity + components.similarity + components.risk);

  return { candidate, score, prior, components, dtHours, graphHops: hops, risk, similarity };
}

function tieBreaker(item: RankedCause): string {
  return `${item.candidate.id ?? ''}|${item.candidate.timestamp}|${item.candidate.summary}`;
}

/** Score every candidate and sort by score; no abstention is applied here. */
export function scoreCandidates(incident: Incident, candidates: CandidateCause[]): RankedCause[] {
  if (candidates.length === 0) return [];
  const context = buildContext(incident, candidates);
  return candidates
    .map((candidate) => scoreCause(incident, candidate, context))
    .sort((a, b) => b.score - a.score || a.dtHours - b.dtHours || tieBreaker(a).localeCompare(tieBreaker(b)));
}

/** Rank all candidates, or return null when the engine should abstain. */
export function rankCauses(
  incident: Incident,
  candidates: CandidateCause[],
  options: RankingOptions = {},
): RankingResult | null {
  const minScore = options.minScore ?? ABSTAIN_BELOW;
  const minEvidence = options.minEvidence ?? MIN_EVIDENCE;
  if (candidates.length < minEvidence) return null;

  const ranked = scoreCandidates(incident, candidates);
  if (ranked[0].score < minScore) return null;
  return { incidentKey: incident.key, top: ranked[0], ranked };
}
