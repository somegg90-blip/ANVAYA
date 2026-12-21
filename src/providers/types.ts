/**
 * Types for the incident-context provider layer.
 *
 * `Candidate` is the contract shared by every provider and by the cause-ranking
 * engine in `src/cause-ranking`. It is structurally compatible with
 * `CandidateCause`, so results can be passed straight to `rankCauses()`.
 */

import type { MetadataValue } from '../cause-ranking/types';

export type CandidateType =
  | 'deployment'
  | 'pullRequest'
  | 'featureFlag'
  | 'pastIncident'
  | 'runbook';

export interface CandidateMetadata {
  environment?: string;
  prSize?: number;
  reviewerCount?: number;
  isAfterHours?: boolean;
  buildStatus?: string;
  resolution?: string;
  labels?: string[];
  /** Source-specific detail, e.g. `commit` for a commit mapped to pullRequest. */
  kind?: string;
  [key: string]: MetadataValue;
}

export interface Candidate {
  id: string;
  type: CandidateType;
  /** ISO-8601 timestamp. */
  timestamp: string;
  summary: string;
  description: string;
  linkedService: string;
  url: string;
  metadata: CandidateMetadata;
}

export interface GraphResponse {
  data?: Record<string, unknown>;
  errors?: Array<{ message?: string }>;
}

export interface GraphClient {
  query(query: string, variables: Record<string, unknown>): Promise<GraphResponse>;
}

export interface JiraLink {
  type?: { name?: string };
  inwardIssue?: JiraIssue;
  outwardIssue?: JiraIssue;
}

export interface JiraIssue {
  id?: string;
  key?: string;
  fields?: {
    summary?: string;
    description?: unknown;
    created?: string;
    updated?: string;
    labels?: string[];
    components?: Array<{ name?: string }>;
    resolution?: { name?: string };
    status?: { name?: string };
    issuelinks?: JiraLink[];
    comment?: { comments?: Array<{ created?: string; body?: unknown }> };
    [key: string]: unknown;
  };
}

export interface JiraClient {
  search(jql: string, maxResults: number): Promise<JiraIssue[]>;
}

/** Dependencies can be injected in tests; defaults use the Forge API. */
export interface ProviderContext {
  accountId?: string;
  useAppAuth?: boolean;
  /** Hard deadline for each provider call. Default 5000 ms. */
  timeoutMs?: number;
  siteUrl?: string;
  graphClient?: GraphClient;
  jiraClient?: JiraClient;
  serviceQueryKey?: string;
  /** Injected for deterministic time-window filtering in tests. */
  now?: Date;
  logger?: (message: string) => void;
}

export interface ProviderOutcome {
  candidates: Candidate[];
  provider: 'teamwork-graph' | 'jira-rest' | 'none';
  errors: string[];
}
