/** View models returned by the `score-resolver` Forge resolver. */

export type CauseType = 'deployment' | 'pullRequest' | 'featureFlag' | 'pastIncident' | 'runbook';

export type Confidence = 'High' | 'Medium' | 'Low';

export interface Incident {
  key: string;
  summary: string;
  description: string;
  created: string;
  labels: string[];
  service: string;
}

export interface CandidateMetadata {
  environment?: string;
  prSize?: number;
  reviewerCount?: number;
  isAfterHours?: boolean;
  buildStatus?: string;
  resolution?: string;
  labels?: string[];
}

export interface RankedCandidate {
  id: string;
  type: CauseType;
  timestamp: string;
  summary: string;
  description: string;
  url: string;
  /** 0..1 — the panel renders this as a percentage-width bar. */
  score: number;
  confidence: Confidence;
  metadata: CandidateMetadata;
}

export interface ScoreResult {
  incident: Incident;
  ranked: RankedCandidate[];
  provider: string;
  errors: string[];
  abstain: boolean;
}
