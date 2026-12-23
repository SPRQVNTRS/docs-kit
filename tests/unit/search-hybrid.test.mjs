import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  appendFrozenSemanticHits,
  buildSearchIndex,
  highlightMatches,
  mergeSearchResults,
  parseRefPage,
  searchKeyword,
  tokenizeIdentifier,
} from '@sprqvntrs/docs/build';
import { cosineSimilarity, createSearchHandler, rankSemanticHits } from '@sprqvntrs/docs/search-server';

const FIXTURE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/sample-ref');

test('tokenizeIdentifier splits _, -, ., /, and camelCase while keeping whole identifiers', () => {
  const tokens = tokenizeIdentifier('darius_candle_light --ttl-days /auth camelCaseId');
  assert.equal(tokens.includes('darius_candle_light'), true);
  assert.equal(tokens.includes('candle'), true);
  assert.equal(tokens.includes('--ttl-days'), true);
  assert.equal(tokens.includes('ttl'), true);
  assert.equal(tokens.includes('/auth'), true);
  assert.equal(tokens.includes('camel'), true);
  assert.equal(tokens.includes('case'), true);
});

test('searchKeyword enforces last-word-only prefix rule and strong exact identifier matches', async () => {
  const mcp = parseRefPage({
    raw: JSON.parse(await readFile(path.join(FIXTURE_DIR, 'mcp.json'), 'utf8')),
  });
  const env = parseRefPage({
    raw: JSON.parse(await readFile(path.join(FIXTURE_DIR, 'env.json'), 'utf8')),
  });
  const entries = buildSearchIndex({ references: [mcp, env] });

  const exact = searchKeyword({ entries, query: 'darius_candle_light' });
  assert.equal(exact.best[0]?.entry.id, 'reference/mcp#mcp-tool-darius-candle-light');

  // SPEC A6 regression: "too" is NOT the last word so it must NOT prefix-match "tools".
  const prefixCheck = searchKeyword({
    entries: [
      {
        id: 'mcp-tools',
        url: '/mcp',
        title: 'MCP tools guide',
        path: ['Learn', 'MCP'],
        text: 'Connect tools over MCP.',
        kind: 'page',
      },
      {
        id: 'budgets',
        url: '/budgets',
        title: 'Cost and budgets',
        path: ['Operate'],
        text: 'Spending too much cost per run.',
        kind: 'page',
      },
    ],
    query: 'too cost',
  });
  assert.equal(prefixCheck.best.some((hit) => hit.entry.id === 'mcp-tools'), false);
  assert.equal(prefixCheck.related.some((hit) => hit.entry.id === 'mcp-tools'), false);
  assert.equal(prefixCheck.related.some((hit) => hit.entry.id === 'budgets'), true);
});

test('mergeSearchResults keeps best stable and appendFrozenSemanticHits obeys freeze rule', () => {
  const entries = [
    { id: 'a', url: '/a', title: 'Candle approval', path: ['Start'], text: 'Approve candles.', kind: 'page' },
    { id: 'b', url: '/b', title: 'Security policy', path: ['Operate'], text: 'Human approval guide.', kind: 'page' },
    { id: 'c', url: '/c', title: 'Passkeys', path: ['Operate'], text: 'Step-up auth with WebAuthn.', kind: 'page' },
  ];

  const merged = mergeSearchResults({
    entries,
    query: 'candle',
    semanticHits: [
      { id: 'a', score: 0.99 },
      { id: 'c', score: 0.85 },
    ],
  });
  assert.equal(merged.best.length, 1);
  assert.equal(merged.best[0]?.entry.id, 'a');
  assert.equal(merged.related.length, 1);
  assert.equal(merged.related[0]?.entry.id, 'c');
  assert.equal(merged.related[0]?.source, 'semantic');

  const initial = searchKeyword({ entries, query: 'approval' });
  const frozen = appendFrozenSemanticHits({
    current: initial,
    entries,
    semanticHits: [
      { id: 'c', score: 0.95 },
      { id: 'a', score: 0.99 },
    ],
  });
  assert.deepEqual(
    frozen.best.map((r) => r.entry.id),
    initial.best.map((r) => r.entry.id),
  );
  assert.equal(frozen.related.at(-1)?.entry.id, 'c');
  assert.equal(frozen.related.at(-1)?.source, 'semantic');

  const segments = highlightMatches('Run darius_candle_light now', ['candle']);
  assert.equal(segments.some((seg) => seg.isMatch && seg.text === 'candle'), true);
});

test('createSearchHandler handles warmup, ranking, query capping, timeout 503, and 405', async () => {
  assert.ok(Math.abs(cosineSimilarity([1, 0], [1, 0]) - 1) < 1e-9);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);

  const vectors = [
    { id: 'doc-a', vector: new Float32Array([1, 0, 0]) },
    { id: 'doc-b', vector: new Float32Array([0.6, 0.8, 0]) },
    { id: 'doc-c', vector: new Float32Array([0, 0, 1]) },
  ];
  const ranked = rankSemanticHits({ queryVector: [1, 0, 0], vectors, minScore: 0.5 });
  assert.deepEqual(
    ranked.map((hit) => hit.id),
    ['doc-a', 'doc-b'],
  );

  let lastInput = '';
  const handler = createSearchHandler({
    vectors,
    timeoutMs: 50,
    embed: async (text) => {
      lastInput = text;
      if (text === 'slow') {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      return new Float32Array([1, 0, 0]);
    },
  });

  const warmup = await handler(new Request('http://localhost/api/search?q='));
  assert.equal(warmup.status, 200);
  assert.equal(lastInput, '');
  assert.deepEqual(await warmup.json(), { hits: [] });

  const longQuery = 'x'.repeat(250);
  const ok = await handler(new Request(`http://localhost/api/search?q=${longQuery}`));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.equal(lastInput.length, 200);
  const body = await ok.json();
  assert.equal(body.hits[0]?.id, 'doc-a');

  const timedOut = await handler(new Request('http://localhost/api/search?q=slow'));
  assert.equal(timedOut.status, 503);
  assert.deepEqual(await timedOut.json(), { hits: [] });

  const post = await handler(new Request('http://localhost/api/search?q=test', { method: 'POST' }));
  assert.equal(post.status, 405);
});
