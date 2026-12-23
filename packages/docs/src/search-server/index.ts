import type { SemanticHit, SemanticResponse, VectorEntry } from '../shared/types.js';

export type { SemanticHit, SemanticResponse, VectorEntry } from '../shared/types.js';

const DEFAULT_TIMEOUT_MS = 1200;
const DEFAULT_LIMIT = 10;
const DEFAULT_MIN_SCORE = 0;
const DEFAULT_MAX_QUERY_CHARS = 200;

export function cosineSimilarity(
  a: readonly number[] | Float32Array,
  b: readonly number[] | Float32Array,
): number {
  if (a.length !== b.length) {
    throw new Error(`Vector length mismatch: ${a.length} !== ${b.length}`);
  }
  if (a.length === 0) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }

  if (normA === 0 || normB === 0) {
    return 0;
  }

  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export interface RankSemanticHitsOptions {
  queryVector: readonly number[] | Float32Array;
  vectors: readonly VectorEntry[];
  limit?: number;
  minScore?: number;
}

export function rankSemanticHits(options: RankSemanticHitsOptions): SemanticHit[] {
  const limit = options.limit ?? DEFAULT_LIMIT;
  const minScore = options.minScore ?? DEFAULT_MIN_SCORE;

  if (limit <= 0 || options.queryVector.length === 0 || options.vectors.length === 0) {
    return [];
  }

  const scored: SemanticHit[] = [];
  for (const entry of options.vectors) {
    const score = cosineSimilarity(options.queryVector, entry.vector);
    if (!Number.isFinite(score) || score < minScore) {
      continue;
    }
    scored.push({ id: entry.id, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.id.localeCompare(b.id);
  });

  return scored.slice(0, limit);
}

function createJsonResponse(options: {
  body: SemanticResponse;
  status: number;
  extraHeaders?: Record<string, string>;
}): Response {
  return new Response(JSON.stringify(options.body), {
    status: options.status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...options.extraHeaders,
    },
  });
}

async function runWithTimeout<T>(options: {
  timeoutMs: number;
  task: (signal: AbortSignal) => Promise<T>;
}): Promise<T> {
  const controller = new AbortController();
  let timerId: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => {
      controller.abort();
      reject(new Error('Search embedding timed out'));
    }, options.timeoutMs);
  });

  const taskPromise = Promise.resolve().then(() => options.task(controller.signal));
  // Attach no-op catch handler so a late rejection after timeout never triggers unhandledRejection.
  taskPromise.catch(() => undefined);

  try {
    return await Promise.race([taskPromise, timeoutPromise]);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

export interface CreateSearchHandlerOptions {
  vectors: readonly VectorEntry[];
  embed: (text: string, signal?: AbortSignal) => Promise<Float32Array | number[]>;
  timeoutMs?: number;
  limit?: number;
  minScore?: number;
  maxQueryChars?: number;
}

export function createSearchHandler(
  options: CreateSearchHandlerOptions,
): (request: Request) => Promise<Response> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const limit = options.limit ?? DEFAULT_LIMIT;
  const minScore = options.minScore ?? DEFAULT_MIN_SCORE;
  const maxQueryChars = options.maxQueryChars ?? DEFAULT_MAX_QUERY_CHARS;

  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`Invalid timeoutMs: ${String(timeoutMs)} (must be > 0)`);
  }
  if (!Number.isFinite(maxQueryChars) || maxQueryChars <= 0) {
    throw new Error(`Invalid maxQueryChars: ${String(maxQueryChars)} (must be > 0)`);
  }

  return async (request: Request): Promise<Response> => {
    if (request.method !== 'GET') {
      return createJsonResponse({
        body: { hits: [] },
        status: 405,
        extraHeaders: { allow: 'GET' },
      });
    }

    let query = '';
    try {
      const url = new URL(request.url);
      const rawQuery = url.searchParams.get('q') ?? '';
      query = rawQuery.trim().slice(0, maxQueryChars);
    } catch {
      return createJsonResponse({ body: { hits: [] }, status: 400 });
    }

    // SPEC A6: Empty query is a warmup call on dialog open; swallow errors and return 200.
    if (query.length === 0) {
      try {
        await runWithTimeout({
          timeoutMs,
          task: (signal) => options.embed('', signal),
        });
      } catch {
        // Best-effort warmup; client ignores warmup failures.
      }
      return createJsonResponse({ body: { hits: [] }, status: 200 });
    }

    try {
      const queryVector = await runWithTimeout({
        timeoutMs,
        task: (signal) => options.embed(query, signal),
      });

      const hits = rankSemanticHits({
        queryVector,
        vectors: options.vectors,
        limit,
        minScore,
      });

      return createJsonResponse({ body: { hits }, status: 200 });
    } catch {
      return createJsonResponse({ body: { hits: [] }, status: 503 });
    }
  };
}
