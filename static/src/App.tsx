import { events, invoke, view } from '@forge/bridge';
import React, { useCallback, useEffect, useState } from 'react';

import {
  AbstentionBanner,
  EmptyState,
  ErrorBanner,
  Header,
  LoadingState,
  RetryButton,
  SuspectList,
  Timeline,
} from './components.tsx';
import type { ScoreResult } from './types.ts';

/** Fallback used when the panel is rendered outside a Jira issue context. */
const DEMO_ISSUE_KEY = 'INC-101';

const wrapper: React.CSSProperties = {
  maxHeight: 600,
  overflowY: 'auto',
  padding: '2px 4px 8px',
  color: 'var(--anvaya-text)',
  fontSize: 13,
};

const fatalLine: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  fontSize: 12,
  color: 'var(--anvaya-subtle)',
};

/** @forge/bridge v7 may wrap resolver results in `{ body, metadata }`. */
function unwrap<T>(response: unknown): T {
  if (response && typeof response === 'object' && 'body' in response) {
    return (response as { body: T }).body;
  }
  return response as T;
}

async function currentIssueKey(): Promise<string> {
  try {
    const context = await view.getContext() as {
      issueKey?: string;
      extension?: { issue?: { key?: string } };
    };
    const key = context.extension?.issue?.key ?? context.issueKey;
    if (typeof key === 'string' && key) return key;
  } catch {
    // Bridge context is unavailable in local preview; use the documented example.
  }
  return DEMO_ISSUE_KEY;
}

export function App(): React.ReactElement {
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<ScoreResult | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFatalError(null);
    try {
      const issueKey = await currentIssueKey();
      // Resolver call: invoke('score-resolver', { issueKey: 'INC-101' })
      const response = await invoke('score-resolver', { issueKey });
      setResult(unwrap<ScoreResult>(response));
    } catch (caught) {
      setFatalError(caught instanceof Error ? caught.message : 'Could not load incident analysis.');
      setResult(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const bridge = events as unknown as {
      on?: (name: string, callback: () => void) => (() => void) | void;
    };
    let unsubscribe: (() => void) | void;
    try {
      unsubscribe = bridge.on?.('JIRA_ISSUE_CHANGED', () => { void load(); });
    } catch {
      // No event bridge outside the Atlassian host.
    }
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [load]);

  return (
    <div style={wrapper}>
      {result && result.errors.length > 0 && <ErrorBanner message={result.errors[0]} />}
      {fatalError && <ErrorBanner message={fatalError} />}

      {loading ? (
        <LoadingState />
      ) : fatalError ? (
        <div style={fatalLine}>
          <span>Panel unavailable.</span>
          <RetryButton onClick={() => void load()} />
        </div>
      ) : !result ? (
        <EmptyState />
      ) : (
        <>
          <Header incident={result.incident} provider={result.provider} />
          {result.abstain && <AbstentionBanner />}
          <Timeline ranked={result.ranked} incidentCreated={result.incident.created} />
          {result.ranked.length === 0 ? (
            <EmptyState />
          ) : (
            <SuspectList ranked={result.ranked} abstain={result.abstain} />
          )}
        </>
      )}
    </div>
  );
}

export default App;
