/** Presentational components for the ANVAYA Custom UI panel. */

import React from 'react';

import type { CauseType, Confidence, Incident, RankedCandidate } from './types.ts';

export const TYPE_COLOURS: Record<CauseType, string> = {
  deployment: '#0c66e4',
  pullRequest: '#8270db',
  featureFlag: '#ff8b00',
  pastIncident: '#e2483d',
  runbook: '#8993a4',
};

export const TYPE_ICONS: Record<CauseType, string> = {
  deployment: '🚀',
  pullRequest: '🔀',
  featureFlag: '🚩',
  pastIncident: '🔥',
  runbook: '📘',
};

export const TYPE_LABELS: Record<CauseType, string> = {
  deployment: 'Deployment',
  pullRequest: 'Pull request',
  featureFlag: 'Feature flag',
  pastIncident: 'Past incident',
  runbook: 'Runbook',
};

const styles: Record<string, React.CSSProperties> = {
  header: { marginBottom: 16 },
  headerTop: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  title: {
    fontSize: 18, fontWeight: 700, letterSpacing: '0.12em', lineHeight: 1.1,
    color: 'var(--anvaya-text)',
  },
  subtitle: { fontSize: 11, color: 'var(--anvaya-subtle)', marginTop: 3 },
  providerBadge: {
    flex: '0 0 auto', fontSize: 10, fontWeight: 600, padding: '4px 8px', borderRadius: 999,
    color: 'var(--anvaya-accent)', background: 'var(--anvaya-accent-soft)',
    border: '1px solid var(--anvaya-border)', whiteSpace: 'nowrap',
  },
  incidentLine: { display: 'flex', alignItems: 'center', gap: 6, marginTop: 10, fontSize: 12, color: 'var(--anvaya-subtle)' },
  incidentKey: { fontWeight: 700, color: 'var(--anvaya-text)' },
  separator: { color: 'var(--anvaya-border)' },

  section: { marginBottom: 16 },
  sectionLabel: {
    fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', color: 'var(--anvaya-subtle)',
    marginBottom: 8,
  },
  timelineScroll: { overflowX: 'auto', padding: '4px 2px 8px' },
  timelineTrack: { position: 'relative', display: 'flex', alignItems: 'flex-start', gap: 18, minWidth: 'max-content', paddingTop: 4 },
  timelineLine: { position: 'absolute', top: 9, left: 4, right: 4, height: 2, background: 'var(--anvaya-border)' },
  timelineItem: {
    position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
    gap: 4, minWidth: 54,
  },
  timelineDot: {
    width: 12, height: 12, borderRadius: '50%', border: '2px solid var(--anvaya-surface)',
    boxShadow: '0 0 0 1px var(--anvaya-border)',
  },
  timelineTime: { fontSize: 10, fontWeight: 600, color: 'var(--anvaya-text)', whiteSpace: 'nowrap' },
  timelineType: { fontSize: 11, lineHeight: 1 },

  suspectList: { display: 'flex', flexDirection: 'column', gap: 8 },
  suspect: {
    border: '1px solid var(--anvaya-border)', borderRadius: 8, padding: '10px 12px',
    background: 'var(--anvaya-surface)',
  },
  suspectTop: { display: 'flex', alignItems: 'flex-start', gap: 8 },
  typeIcon: {
    flex: '0 0 22px', height: 22, borderRadius: 6, display: 'flex', alignItems: 'center',
    justifyContent: 'center', fontSize: 12, background: 'var(--anvaya-accent-soft)',
  },
  rank: {
    flex: '0 0 auto', minWidth: 24, fontSize: 11, fontWeight: 700, color: 'var(--anvaya-subtle)',
    paddingTop: 3,
  },
  suspectBody: { flex: 1, minWidth: 0 },
  summary: {
    fontSize: 13, fontWeight: 600, color: 'var(--anvaya-text)', lineHeight: 1.35,
    display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
  } as React.CSSProperties,
  metaLine: { fontSize: 10, color: 'var(--anvaya-subtle)', marginTop: 3, overflowWrap: 'anywhere' },
  confidenceBadge: {
    flex: '0 0 auto', fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 999,
    border: '1px solid currentColor',
  },
  scoreRow: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 9 },
  scoreTrack: {
    flex: 1, height: 5, borderRadius: 3, background: 'var(--anvaya-border)', overflow: 'hidden',
  },
  scoreFill: { height: '100%', borderRadius: 3 },
  scoreValue: { flex: '0 0 22px', textAlign: 'right', fontSize: 10, fontWeight: 700, color: 'var(--anvaya-subtle)' },
  link: { display: 'inline-block', marginTop: 7, fontSize: 11, fontWeight: 600, color: 'var(--anvaya-accent)', textDecoration: 'none' },

  abstain: {
    fontSize: 12, fontWeight: 600, color: 'var(--anvaya-amber)',
    background: 'var(--anvaya-amber-soft)', border: '1px solid var(--anvaya-amber)',
    borderRadius: 8, padding: '9px 12px', marginBottom: 14,
  },
  warning: {
    fontSize: 11, color: 'var(--anvaya-amber)', background: 'var(--anvaya-amber-soft)',
    border: '1px solid var(--anvaya-amber)', borderRadius: 6, padding: '7px 10px', marginBottom: 12,
  },
  loading: { display: 'flex', flexDirection: 'column', gap: 8 },
  loadingText: { fontSize: 12, color: 'var(--anvaya-subtle)', marginBottom: 4 },
  skeletonRow: {
    border: '1px solid var(--anvaya-border)', borderRadius: 8, padding: 12,
    display: 'flex', flexDirection: 'column', gap: 7, minHeight: 68,
  },
  skeletonBlock: { height: 8, borderRadius: 4, display: 'block', background: 'var(--anvaya-border)' },
  empty: {
    fontSize: 12, lineHeight: 1.6, color: 'var(--anvaya-subtle)',
    border: '1px dashed var(--anvaya-border)', borderRadius: 8, padding: '18px 14px', textAlign: 'center',
  },
  retry: {
    background: 'transparent', border: 0, padding: 0, marginLeft: 6,
    fontSize: 11, fontWeight: 700, color: 'var(--anvaya-accent)', cursor: 'pointer',
  },
};

/** Map raw provider keys to readable badges. */
export function providerLabel(provider: string): string {
  const labels: Record<string, string> = {
    'teamwork-graph': 'Teamwork Graph',
    'jira-rest': 'Jira REST Fallback',
    jira: 'Jira REST Fallback',
    none: 'No provider',
  };
  return (labels[provider] ?? provider) || 'Unknown provider';
}

/** Format a candidate timestamp relative to the incident, e.g. `-18 min`. */
export function relativeToIncident(incidentCreated: string, candidateTimestamp: string): string {
  const incidentTime = Date.parse(incidentCreated);
  const candidateTime = Date.parse(candidateTimestamp);
  if (Number.isNaN(incidentTime) || Number.isNaN(candidateTime)) return '—';

  const minutes = (candidateTime - incidentTime) / 60_000;
  const sign = minutes < 0 ? '-' : '+';
  const absolute = Math.abs(minutes);
  if (absolute < 60) return `${sign}${Math.round(absolute)} min`;
  const hours = absolute / 60;
  if (hours < 48) return `${sign}${hours.toFixed(1)} hours`;
  return `${sign}${Math.round(hours / 24)} days`;
}

export function Header({ incident, provider }: { incident: Incident; provider: string }): React.ReactElement {
  return (
    <header style={styles.header}>
      <div style={styles.headerTop}>
        <div>
          <div style={styles.title}>ANVAYA</div>
          <div style={styles.subtitle}>Incident Cause Analysis</div>
        </div>
        <span style={styles.providerBadge}>{providerLabel(provider)}</span>
      </div>
      <div style={styles.incidentLine}>
        <span style={styles.incidentKey}>{incident.key || '—'}</span>
        <span style={styles.separator}>·</span>
        <span>{incident.service || 'unknown service'}</span>
      </div>
    </header>
  );
}

export function Timeline({
  ranked,
  incidentCreated,
}: {
  ranked: RankedCandidate[];
  incidentCreated: string;
}): React.ReactElement | null {
  const ordered = [...ranked].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  if (ordered.length === 0) return null;

  return (
    <section style={styles.section} aria-label="Change timeline">
      <div style={styles.sectionLabel}>CHANGE TIMELINE</div>
      <div style={styles.timelineScroll}>
        <div style={styles.timelineTrack}>
          <div style={styles.timelineLine} />
          {ordered.map((candidate) => {
            const relative = relativeToIncident(incidentCreated, candidate.timestamp);
            return (
              <div
                key={candidate.id}
                style={styles.timelineItem}
                title={`${candidate.summary} — ${relative}`}
              >
                <span style={{ ...styles.timelineDot, background: TYPE_COLOURS[candidate.type] }} />
                <span style={styles.timelineTime}>{relative}</span>
                <span style={styles.timelineType}>{TYPE_ICONS[candidate.type]}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function SuspectItem({
  candidate,
  position,
  possible = false,
}: {
  candidate: RankedCandidate;
  position: number | null;
  possible?: boolean;
}): React.ReactElement {
  const colour = candidate.confidence === 'High'
    ? 'var(--anvaya-accent)'
    : candidate.confidence === 'Medium'
      ? 'var(--anvaya-amber)'
      : 'var(--anvaya-muted)';
  const width = `${Math.max(0, Math.min(1, candidate.score)) * 100}%`;
  const detail = [candidate.metadata.environment, candidate.metadata.buildStatus, candidate.metadata.resolution]
    .filter(Boolean)
    .join(' · ');

  return (
    <article style={styles.suspect}>
      <div style={styles.suspectTop}>
        <span style={styles.typeIcon}>{TYPE_ICONS[candidate.type]}</span>
        <span style={styles.rank}>{possible ? 'Possible' : `#${position}`}</span>
        <div style={styles.suspectBody}>
          <div style={styles.summary}>{candidate.summary}</div>
          <div style={styles.metaLine}>
            {TYPE_LABELS[candidate.type]}{detail ? ` · ${detail}` : ''}
          </div>
        </div>
        <span style={{ ...styles.confidenceBadge, color: colour }}>{candidate.confidence}</span>
      </div>
      <div style={styles.scoreRow}>
        <div style={styles.scoreTrack}>
          <div className="anvaya-bar" style={{ ...styles.scoreFill, width, background: colour }} />
        </div>
        <span style={styles.scoreValue}>{Math.round(candidate.score * 100)}</span>
      </div>
      <a style={styles.link} href={candidate.url} target="_blank" rel="noreferrer">
        Open evidence ↗
      </a>
    </article>
  );
}

export function SuspectList({
  ranked,
  abstain,
}: {
  ranked: RankedCandidate[];
  abstain: boolean;
}): React.ReactElement | null {
  const items = [...ranked]
    .sort((a, b) => b.score - a.score)
    .slice(0, abstain ? 3 : 5);
  if (items.length === 0) return null;

  return (
    <section style={styles.section} aria-label={abstain ? 'Possible causes' : 'Ranked suspects'}>
      <div style={styles.sectionLabel}>{abstain ? 'POSSIBLE CAUSES' : 'RANKED SUSPECTS'}</div>
      <div style={styles.suspectList}>
        {items.map((candidate, index) => (
          <SuspectItem
            key={candidate.id}
            candidate={candidate}
            position={index + 1}
            possible={abstain}
          />
        ))}
      </div>
    </section>
  );
}

export function LoadingState(): React.ReactElement {
  return (
    <div style={styles.loading} aria-live="polite">
      <div style={styles.loadingText}>Analyzing incident context…</div>
      {[0, 1, 2].map((row) => (
        <div key={row} className="anvaya-skeleton" style={styles.skeletonRow}>
          <span style={{ ...styles.skeletonBlock, width: '42%' }} />
          <span style={{ ...styles.skeletonBlock, width: '88%' }} />
          <span style={{ ...styles.skeletonBlock, width: '65%' }} />
        </div>
      ))}
    </div>
  );
}

export function EmptyState(): React.ReactElement {
  return (
    <div style={styles.empty}>
      No incident context found. Ensure this issue has a service label (e.g., 'checkout') and linked
      changes exist in your development tools.
    </div>
  );
}

export function ErrorBanner({ message }: { message: string }): React.ReactElement {
  return <div style={styles.warning} role="status">{message}</div>;
}

export function AbstentionBanner(): React.ReactElement {
  return <div style={styles.abstain}>Insufficient evidence to determine a likely cause.</div>;
}

export function RetryButton({ onClick }: { onClick: () => void }): React.ReactElement {
  return (
    <button type="button" style={styles.retry} onClick={onClick}>Try again</button>
  );
}
