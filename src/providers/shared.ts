/** Small shared helpers for the Forge data providers. */

import api from '@forge/api';

/** Use the current user for panel/action calls, or the app for event triggers. */
export type AuthMode = { kind: 'user'; accountId?: string } | { kind: 'app' };

export type Requester = ReturnType<typeof api.asUser>;

export function getRequester(auth: AuthMode = { kind: 'user' }): Requester {
  if (auth.kind === 'app') return api.asApp() as unknown as Requester;
  if (auth.accountId) return api.asUser(auth.accountId);
  return api.asUser();
}

/** Remove characters that would break a JQL/CQL string literal. */
export function sanitizeSearchTerm(raw: string): string {
  return (raw ?? '')
    .replace(/["\\;(){}[\]\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

export function sanitizeProjectKey(raw: string): string {
  return (raw ?? '').replace(/[^A-Za-z0-9_]/g, '').toUpperCase().slice(0, 20);
}

/** Convert an Atlassian Document Format node tree to plain text. */
export function adfToText(node: unknown): string {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(adfToText).join(' ');
  if (typeof node === 'object') {
    const record = node as Record<string, unknown>;
    const ownText = typeof record.text === 'string' ? record.text : '';
    const childText = Array.isArray(record.content) ? adfToText(record.content) : '';
    return [ownText, childText].filter(Boolean).join(' ');
  }
  return '';
}

/** Convert stored Confluence XHTML to plain text without a HTML library. */
export function stripHtml(html: string): string {
  if (!html) return '';
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Optional base URL used to build links for graph results. */
export function siteBaseUrl(): string {
  return (process.env.ANVAYA_SITE_URL ?? 'https://example.atlassian.net').replace(/\/$/, '');
}

/** Bound every provider call so a stalled API cannot block incident triage. */
export async function withTimeout<T>(work: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** True when a timestamp falls in the 08:00–18:00 UTC window. */
export function isAfterHours(timestamp: string): boolean {
  const parsed = Date.parse(timestamp);
  if (Number.isNaN(parsed)) return false;
  const hour = new Date(parsed).getUTCHours();
  return hour < 8 || hour >= 18;
}

/** Escape a value used inside a quoted JQL string literal. */
export function escapeJqlValue(raw: string): string {
  return (raw ?? '').replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}
