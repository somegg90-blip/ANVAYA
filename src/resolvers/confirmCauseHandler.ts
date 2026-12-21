/** Resolver that records a human-confirmed root cause on the incident. */

import type { Candidate } from '../scoring/types';
import {
  CONFIRMED_PROPERTY,
  isValidIssueKey,
  writeIssueProperty,
  type Confirmation,
} from './scoreHandler';

export interface ConfirmCauseRequest {
  issueKey?: string;
  candidateId?: string;
  title?: string;
  url?: string;
  source?: string;
  candidate?: Partial<Candidate>;
}

function candidateFrom(request: ConfirmCauseRequest): Partial<Candidate> {
  return {
    id: request.candidateId ?? request.candidate?.id,
    title: request.title ?? request.candidate?.title,
    url: request.url ?? request.candidate?.url,
    source: (request.source ?? request.candidate?.source) as Candidate['source'] ?? 'jira',
  };
}

export async function confirmCause(request: ConfirmCauseRequest): Promise<Confirmation> {
  const issueKey = request.issueKey ?? '';
  if (!isValidIssueKey(issueKey)) throw new Error('A valid issueKey is required.');

  const candidate = candidateFrom(request);
  if (!candidate.id || !candidate.title || !candidate.url) {
    throw new Error('candidateId, title and url are required.');
  }

  const value: Confirmation = {
    candidateId: candidate.id,
    title: candidate.title,
    url: candidate.url,
    source: candidate.source ?? 'jira',
    confirmedAt: new Date().toISOString(),
    confirmedBy: null,
  };

  await writeIssueProperty(issueKey, CONFIRMED_PROPERTY, value);
  return value;
}

export async function clearConfirmedCause(issueKey: string): Promise<void> {
  if (!isValidIssueKey(issueKey)) throw new Error('A valid issueKey is required.');
  await writeIssueProperty(issueKey, CONFIRMED_PROPERTY, {
    cleared: true,
    clearedAt: new Date().toISOString(),
  });
}
