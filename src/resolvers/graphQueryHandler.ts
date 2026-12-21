/** Resolver for read-only Teamwork Graph queries invoked by Rovo actions. */

import { getRequester } from '../providers/shared';

export interface GraphQueryRequest {
  query?: string;
  variables?: string | Record<string, unknown>;
}

/** Guard rail: this module is deliberately read-only. */
export function assertReadOnlyQuery(query: string): void {
  if (!query.trim()) throw new Error('A GraphQL query is required.');
  if (/^\s*(mutation|subscription)\b/i.test(query)) {
    throw new Error('Only read-only GraphQL queries are allowed.');
  }
  if (/\bmutation\s*\(/i.test(query)) {
    throw new Error('Only read-only GraphQL queries are allowed.');
  }
}

export async function runGraphQuery(request: GraphQueryRequest): Promise<unknown> {
  const query = (request.query ?? '').trim();
  assertReadOnlyQuery(query);

  let variables: Record<string, unknown> = {};
  if (typeof request.variables === 'string') {
    variables = JSON.parse(request.variables) as Record<string, unknown>;
  } else if (request.variables && typeof request.variables === 'object') {
    variables = request.variables;
  }

  const response = await getRequester({ kind: 'user' }).requestTeamworkGraph(query, variables);
  const body = await response.json() as { data?: unknown; errors?: Array<{ message?: string }> };
  if (Array.isArray(body.errors) && body.errors.length > 0) {
    throw new Error(body.errors.map((error) => error.message ?? 'GraphQL error').join('; '));
  }
  return body.data ?? null;
}
