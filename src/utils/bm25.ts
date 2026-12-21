/**
 * Small, dependency-free BM25 implementation.
 * Pure functions only so the scoring engine stays deterministic and testable.
 */

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'were', 'was', 'are',
  'has', 'had', 'have', 'but', 'not', 'you', 'your', 'its', 'into', 'about',
  'when', 'what', 'which', 'who', 'how', 'can', 'will', 'would', 'could',
  'should', 'been', 'being', 'they', 'them', 'their', 'our', 'out', 'get',
  'got', 'all', 'any', 'some', 'than', 'then', 'also', 'after', 'before',
]);

/** Lowercase, strip punctuation, drop stop words and one-character tokens. */
export function tokenize(text: string): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

export interface BM25Index {
  idf: Map<string, number>;
  avgDocLength: number;
  documentCount: number;
}

/** Build an inverted-document-frequency index from pre-tokenised documents. */
export function buildBM25Index(docs: string[][]): BM25Index {
  const documentCount = docs.length;
  const documentFrequency = new Map<string, number>();
  let totalLength = 0;

  for (const doc of docs) {
    totalLength += doc.length;
    for (const term of new Set(doc)) {
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    }
  }

  const idf = new Map<string, number>();
  for (const [term, frequency] of documentFrequency) {
    idf.set(term, Math.log(1 + (documentCount - frequency + 0.5) / (frequency + 0.5)));
  }

  return {
    idf,
    avgDocLength: documentCount > 0 ? totalLength / documentCount : 0,
    documentCount,
  };
}

/** Robertson/Sparck Jones BM25 score for one query against one document. */
export function bm25Score(
  query: string[],
  doc: string[],
  index: BM25Index,
  k1 = 1.5,
  b = 0.75,
): number {
  if (doc.length === 0 || index.avgDocLength === 0) return 0;

  const termFrequency = new Map<string, number>();
  for (const term of doc) {
    termFrequency.set(term, (termFrequency.get(term) ?? 0) + 1);
  }

  let score = 0;
  for (const term of query) {
    const frequency = termFrequency.get(term);
    if (!frequency) continue;
    const inverseDocumentFrequency = index.idf.get(term) ?? 0;
    const lengthNorm = 1 - b + (b * doc.length) / index.avgDocLength;
    score += inverseDocumentFrequency * ((frequency * (k1 + 1)) / (frequency + k1 * lengthNorm));
  }
  return score;
}

/** Map an unbounded raw score into 0..1 using a saturating curve. */
export function normalise(raw: number, knee = 3): number {
  return raw <= 0 ? 0 : raw / (raw + knee);
}
