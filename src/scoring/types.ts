/** Shared domain types for the scoring engine and data providers. */

export type CandidateSource = 'teamwork-graph' | 'jira' | 'confluence';

export type CandidateKind = 'incident' | 'page' | 'change' | 'runbook';

/** A normalised piece of workspace evidence that can be scored. */
export interface Candidate {
  /** Stable identifier, e.g. `jira:OPS-17` or `confluence:43891`. */
  id: string;
  kind: CandidateKind;
  title: string;
  /** Plain text (no markup) used for similarity. */
  text: string;
  url: string;
  source: CandidateSource;
  createdAt?: string;
  projectKey?: string;
  labels: string[];
  /** Extra source-specific attributes such as status, priority or service. */
  meta: Record<string, string>;
}

export type SignalName =
  | 'similarity'
  | 'overlap'
  | 'recency'
  | 'sameProject'
  | 'sameService'
  | 'authority'
  | 'severity';

/** One normalised contribution to a candidate's score. */
export interface Signal {
  name: SignalName;
  /** Normalised value in the range 0..1. */
  value: number;
  /** Relative weight; weights across a score sum to 1. */
  weight: number;
  /** Human-readable explanation shown in the UI. */
  note: string;
}

export interface Score {
  /** Weighted total in the range 0..100. */
  total: number;
  confidence: 'high' | 'medium' | 'low';
  breakdown: Signal[];
}

export interface ScoredCandidate {
  candidate: Candidate;
  score: Score;
  reasons: string[];
}

export interface ScoreQuery {
  title: string;
  description: string;
  projectKey?: string;
  service?: string;
  severity?: string;
  labels?: string[];
  /** Evaluation time; injected in tests for deterministic recency. */
  now?: Date;
}

export type SignalWeights = Record<SignalName, number>;
