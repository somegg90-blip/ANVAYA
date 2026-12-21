/** Set overlap helpers, used as a cheap complementary signal to BM25. */

import { tokenize } from './bm25';

export function jaccard<T>(left: Iterable<T>, right: Iterable<T>): number {
  const a = new Set(left);
  const b = new Set(right);
  if (a.size === 0 && b.size === 0) return 0;

  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function textJaccard(left: string, right: string): number {
  return jaccard(tokenize(left), tokenize(right));
}
