import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  checkContentGates,
  checkLinks,
  parseMarkdown,
  parseRefManifest,
  parseRefPage,
  refPageAnchors,
  refPageToMarkdown,
  refPageToToc,
  toMarkdownTwinPath,
} from '@sprqvntrs/docs/build';

const FIXTURE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/sample-ref');

async function loadFixture(name) {
  return JSON.parse(await readFile(path.join(FIXTURE_DIR, name), 'utf8'));
}

test('parseRefManifest and parseRefPage validate all 6 real Darius v0.180.0 sample-ref fixtures', async () => {
  const manifest = parseRefManifest(await loadFixture('manifest.json'));
  assert.equal(manifest.product, 'darius');
  assert.equal(manifest.sourceRef, 'v0.180.0');
  assert.equal(manifest.docs.length, 8);
  assert.equal(manifest.references.length, 5);

  for (const ref of manifest.references) {
    const raw = await loadFixture(ref.file);
    const page = parseRefPage({ raw, expectedSourceRef: manifest.sourceRef });
    assert.equal(page.kind, ref.kind);
    assert.equal(page.slug, ref.slug);
    assert.ok(page.items.length > 0);
  }
});

test('parseRefPage rejects unknown schemaVersion, sourceRef mismatch, and duplicate item ids', async () => {
  const envRaw = await loadFixture('env.json');

  assert.throws(
    () => parseRefPage({ raw: { ...envRaw, schemaVersion: 2 } }),
    /schemaVersion/i,
  );
  assert.throws(
    () => parseRefPage({ raw: envRaw, expectedSourceRef: 'v0.181.0' }),
    /sourceRef/i,
  );
  assert.throws(
    () => parseRefPage({ raw: { ...envRaw, items: [envRaw.items[0], envRaw.items[0]] } }),
    /duplicate/i,
  );
});

test('refPageToToc lists groups only and refPageToMarkdown omits intro and secret examples', async () => {
  const mcp = parseRefPage({ raw: await loadFixture('mcp.json'), expectedSourceRef: 'v0.180.0' });
  const mcpToc = refPageToToc(mcp);
  assert.equal(mcpToc.length, mcp.groups.length);
  assert.ok(refPageAnchors(mcp).includes('mcp-tool-darius-candle-light'));

  const env = parseRefPage({ raw: await loadFixture('env.json'), expectedSourceRef: 'v0.180.0' });
  const envMd = refPageToMarkdown(env);
  assert.equal(envMd.includes('DARIUS_V2_ENV_SPECS'), false);
  assert.equal(envMd.includes('postgres://darius:password@127.0.0.1:5432/darius'), false);
  assert.equal(envMd.includes('`DATABASE_URL`'), true);
});

test('llms.txt, llms-full.txt, checkLinks, and checkContentGates verify docs and catch violations', async () => {
  assert.equal(toMarkdownTwinPath('/'), '/index.md');
  assert.equal(toMarkdownTwinPath('/quickstart'), '/quickstart.md');

  const mcp = parseRefPage({ raw: await loadFixture('mcp.json'), expectedSourceRef: 'v0.180.0' });
  const parsed = parseMarkdown({
    markdown: '# Concepts\n\n## Djinns\n\nSee [MCP tool](/reference/mcp#mcp-tool-darius-candle-light).\n',
  });
  const conceptsPage = {
    slug: 'concepts',
    route: '/concepts',
    title: parsed.title,
    section: 'Learn',
    description: 'Core architecture.',
    blocks: parsed.blocks,
    toc: parsed.toc,
    anchors: parsed.anchors,
    rawMarkdown: parsed.rawMarkdown,
  };

  const llms = buildLlmsTxt({
    siteName: 'Darius',
    siteUrl: 'https://darius.sprqvntrs.com',
    summary: 'Scheduled agents that stop and ask.',
    version: 'v0.180.0',
    pages: [{ title: 'Concepts', route: '/concepts', section: 'Learn', description: 'Core architecture.' }],
  });
  assert.match(llms, /https:\/\/darius\.sprqvntrs\.com\/concepts\.md/);

  const llmsFull = buildLlmsFullTxt({
    siteName: 'Darius',
    siteUrl: 'https://darius.sprqvntrs.com',
    version: 'v0.180.0',
    pages: [{ title: 'Concepts', route: '/concepts', rawMarkdown: conceptsPage.rawMarkdown }],
  });
  assert.match(llmsFull, /## Djinns/);

  const okLinks = checkLinks({
    pages: [conceptsPage],
    references: [mcp],
    extraRoutes: ['/'],
    extraLinks: [{ source: 'landing', href: '/concepts#djinns' }],
  });
  assert.equal(okLinks.ok, true);
  assert.equal(okLinks.violations.length, 0);

  const badLinks = checkLinks({
    pages: [conceptsPage],
    references: [mcp],
    extraLinks: [
      { source: 'landing', href: '/concepts#missing-anchor' },
      { source: 'landing', href: '/does-not-exist' },
    ],
  });
  assert.equal(badLinks.ok, false);
  assert.equal(badLinks.violations.length, 2);
  assert.equal(badLinks.violations[0]?.reason, 'broken-anchor');
  assert.equal(badLinks.violations[1]?.reason, 'broken-route');

  const gate = checkContentGates({
    files: [
      { source: 'page.md', text: 'Line one\nHas em dash \u2014 here\nMentions secretword and 100.64.0.5\n' },
    ],
    bannedWords: ['secretword'],
    forbidEmDash: true,
    forbidPrivateHosts: [/100\.64\.\d+\.\d+/],
  });
  assert.equal(gate.ok, false);
  assert.equal(gate.violations.length, 3);
  assert.equal(gate.violations[0]?.line, 2);
});
