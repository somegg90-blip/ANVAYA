/** Fallback provider: Confluence REST search for postmortems and runbooks. */

import { route } from '@forge/api';
import type { Candidate } from '../scoring/types';
import type { AuthMode } from './shared';
import { getRequester, sanitizeSearchTerm, siteBaseUrl, stripHtml } from './shared';

export interface ConfluenceProviderQuery {
  text: string;
  limit?: number;
  auth?: AuthMode;
}

interface ConfluencePage {
  id: string;
  title?: string;
  body?: { storage?: { value?: string } };
  space?: { key?: string };
  _links?: { webUI?: string; base?: string };
}

export function normaliseConfluencePage(page: ConfluencePage): Candidate {
  const base = siteBaseUrl();
  const webUi = page._links?.webUI;
  const linkBase = page._links?.base?.replace(/\/$/, '') ?? `${base}/wiki`;
  const url = webUi ? `${linkBase}${webUi}` : `${base}/wiki/pages/${page.id}`;
  const title = page.title || 'Untitled page';
  return {
    id: `confluence:${page.id}`,
    kind: 'page',
    title,
    text: stripHtml(page.body?.storage?.value ?? '') || title,
    url,
    source: 'confluence',
    labels: [],
    meta: { space: page.space?.key ?? '' },
  };
}

export async function fetchConfluenceCandidates(query: ConfluenceProviderQuery): Promise<Candidate[]> {
  const term = sanitizeSearchTerm(query.text);
  if (!term) return [];

  const cql = `type = page AND text ~ "${term}" ORDER BY lastmodified DESC`;
  const limit = String(query.limit ?? 12);
  const response = await getRequester(query.auth).requestConfluence(
    route`/wiki/rest/api/content/search?cql=${cql}&expand=body.storage,space&limit=${limit}`,
  );
  if (!response.ok) {
    throw new Error(`Confluence search failed with status ${response.status}`);
  }

  const body = await response.json() as { results?: ConfluencePage[] };
  return (body.results ?? []).map(normaliseConfluencePage);
}
