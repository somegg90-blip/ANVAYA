/** Presentation helpers shared by the panel, Rovo actions and logs. */

import type { Candidate, ScoredCandidate } from '../scoring/types';

const SOURCE_LABELS: Record<Candidate['source'], string> = {
  'teamwork-graph': 'Teamwork Graph',
  jira: 'Jira',
  confluence: 'Confluence',
};

export function sourceLabel(source: Candidate['source']): string {
  return SOURCE_LABELS[source] ?? source;
}

export function truncate(text: string, max = 180): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

/** A compact, unambiguous citation: `[1] Title (Source) — url`. */
export function formatCitation(candidate: Candidate, rank?: number): string {
  const prefix = rank ? `[${rank}] ` : '';
  return `${prefix}${truncate(candidate.title, 90)} (${sourceLabel(candidate.source)}) — ${candidate.url}`;
}

export function formatCitations(items: ScoredCandidate[]): string {
  return items.map((item, index) => formatCitation(item.candidate, index + 1)).join('\n');
}

export function relativeTime(iso: string | undefined, now = new Date()): string {
  if (!iso) return 'unknown date';
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return 'unknown date';

  const days = Math.max(0, Math.floor((now.getTime() - timestamp) / 86_400_000));
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}
