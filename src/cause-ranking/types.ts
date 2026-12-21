/** Domain types for the deterministic incident-cause ranking engine. */

import type { BM25Index } from '../utils/bm25';

export type CauseType = 'deployment' | 'pullRequest' | 'featureFlag' | 'pastIncident' | 'runbook';

export type MetadataValue = string | number | boolean | string[] | undefined;

export interface Incident {
  key: string;
  summary: string;
  description: string;
  /** ISO-8601 timestamp. */
  created: string;
  labels: string[];
  service: string;
}

export interface CandidateCause {
  id?: string;
  type: CauseType;
  /** ISO-8601 timestamp. */
  timestamp: string;
  summary: string;
  description: string;
  linkedService: string;
  metadata: Record<string, MetadataValue>;
}

/** The four unweighted terms inside the parentheses of the scoring formula. */
export interface ScoreComponents {
  time: number;
  proximity: number;
  similarity: number;
  risk: number;
}

export interface RankedCause {
  candidate: CandidateCause;
  /** Final score after multiplying by the type prior. */
  score: number;
  prior: number;
  components: ScoreComponents;
  /** Absolute hours between candidate and incident timestamps. */
  dtHours: number;
  graphHops: number;
  /** Sum of risk flags in the range 0..1. */
  risk: number;
  /** BM25 + label Jaccard in the range 0..1. */
  similarity: number;
}

export interface RankingResult {
  incidentKey: string;
  top: RankedCause;
  ranked: RankedCause[];
}

export interface RankingOptions {
  /** Default 0.35. */
  minScore?: number;
  /** Default 2. */
  minEvidence?: number;
}

/** Built once per ranking call so IDF is computed over the whole evidence set. */
export interface ScoringContext {
  incidentTime: number;
  incidentTokens: string[];
  incidentLabels: string[];
  index: BM25Index;
}
