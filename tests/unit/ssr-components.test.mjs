import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Callout,
  Chain,
  Command,
  DataTable,
  Diagram,
  DocBlocks,
  DocsLayout,
  DocsProvider,
  DocsViewTransition,
  RefPage,
  Steps,
  Tab,
  Tabs,
  ThemeImage,
  Topology,
  TopologyNode,
  TopologyZone,
} from '@sprqvntrs/docs';
import { parseMarkdown, parseRefPage, refPageToToc } from '@sprqvntrs/docs/build';

const FIXTURE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/sample-ref');

const DOCS_CONFIG = {
  name: 'Darius',
  homeHref: '/',
  version: 'v0.180.0',
  changelogHref: '/changelog',
  headerLinks: [
    { label: 'Docs', href: '/quickstart' },
    { label: 'Reference', href: '/reference/mcp' },
  ],
  nav: [
    {
      id: 'start',
      title: 'Start',
      items: [
        { title: 'Quickstart', href: '/quickstart' },
        { title: 'Install', href: '/install' },
      ],
    },
    {
      id: 'reference',
      title: 'Reference',
      items: [
        { title: 'CLI commands', href: '/reference/cli' },
        { title: 'MCP tools', href: '/reference/mcp' },
        { title: 'Configuration', href: '/reference/configuration' },
        { title: 'Data model', href: '/reference/data-model' },
      ],
    },
  ],
  search: {
    startHere: [{ title: 'Quickstart', href: '/quickstart' }],
  },
  footerLinks: [{ label: 'llms.txt', href: '/llms.txt' }],
};

test('DocsProvider + DocsViewTransition + DocsLayout + DocBlocks + primitives render valid SSR markup', () => {
  const parsed = parseMarkdown({
    markdown: '# Quickstart\n\n## Run it\n\n```console\n$ darius serve\nReady\n```\n',
  });

  const html = renderToStaticMarkup(
    React.createElement(
      DocsProvider,
      {
        config: DOCS_CONFIG,
        currentPath: '/quickstart',
        icons: {
          search: () => React.createElement('svg', { 'data-custom-search-icon': 'yes', className: 'dk-ico' }),
        },
      },
      React.createElement(
        DocsViewTransition,
        null,
        React.createElement(
          DocsLayout,
          {
            page: {
              title: 'Quickstart',
              description: 'Start locally without a database.',
              section: 'Start',
              route: '/quickstart',
              markdownUrl: '/quickstart.md',
              toc: parsed.toc,
            },
          },
          React.createElement(DocBlocks, { blocks: parsed.blocks }),
          React.createElement(
            Callout,
            { kind: 'approve', tone: 'warn', icon: 'seal', label: 'A person must act' },
            'Human approval required.',
          ),
          React.createElement(Command, null, 'curl -fsSL https://darius.example.internal/install.sh'),
          React.createElement(
            Tabs,
            { sync: 'install' },
            React.createElement(Tab, { label: 'Script' }, 'curl -fsSL https://example.org/install.sh'),
            React.createElement(Tab, { label: 'Nix' }, 'nix profile install github:AltanS/darius'),
          ),
          React.createElement(Steps, null, React.createElement('li', null, React.createElement('h3', null, 'Pair'))),
          React.createElement(Chain, {
            items: [
              { icon: 'terminal', title: 'Schedule', description: 'Runs in sandbox' },
              { icon: 'seal', title: 'Approve', description: 'You decide' },
            ],
          }),
          React.createElement(ThemeImage, {
            lightSrc: '/img/vault-light.webp',
            darkSrc: '/img/vault-dark.webp',
            lightAvifSrc: '/img/vault-light.avif',
            darkAvifSrc: '/img/vault-dark.avif',
            width: 1344,
            height: 756,
            alt: 'Zero-secret wall',
          }),
          React.createElement(
            Topology,
            {
              title: 'System map',
              spec: {
                edges: { run: ['cp.r', 'mach.l='] },
                flows: [
                  {
                    name: 'Run a check',
                    steps: [
                      { e: ['run'], nodes: ['cp', 'mach'], tone: 'work', text: 'Run `darius check`' },
                      { e: ['-run'], nodes: ['mach', 'cp'], tone: 'data', text: 'Return exit code' },
                    ],
                  },
                ],
              },
              caption: 'Zero-secret wall keeps keys off worker machines.',
            },
            React.createElement(
              TopologyZone,
              { name: 'plane', label: 'Control Plane' },
              React.createElement(TopologyNode, {
                name: 'cp',
                kind: 'block',
                icon: 'gear',
                title: 'Control Plane',
                items: [{ name: 'vault', icon: 'seal', label: 'Key vault' }],
              }),
            ),
            React.createElement(TopologyNode, {
              name: 'mach',
              kind: 'sealed',
              href: '/concepts#sandboxes',
              icon: 'terminal',
              title: 'Your machines',
            }),
          ),
          React.createElement(
            Diagram,
            { title: 'Architecture', description: 'Control plane and workers', minWidth: '520px', frame: true },
            React.createElement('svg', { viewBox: '0 0 100 40' }),
          ),
          React.createElement(DataTable, {
            headers: ['Scope', 'Who'],
            rows: [['read', 'Agents']],
          }),
        ),
      ),
    ),
  );

  assert.match(html, /class="dk-header"/);
  assert.match(html, /class="dk-btn dk-motion"/);
  assert.match(html, /data-theme-toggle=""/);
  assert.match(html, /data-open=""/);
  assert.match(html, /data-copy-page=""/);
  assert.match(html, /data-custom-search-icon="yes"/);
  assert.match(html, /aria-current="page"/);
  assert.match(html, /A person must act/);
  assert.match(html, /data-prompt="\$/);
  assert.match(html, /<wbr\/>/);
  assert.match(html, /class="dk-tab-ink"/);
  assert.match(html, /data-label="Script"/);
  assert.match(html, /class="dk-chain"/);
  assert.match(html, /class="dk-pic"/);
  assert.match(html, /data-for="light"/);
  assert.match(html, /data-for="dark"/);
  assert.match(html, /type="image\/avif"/);
  assert.match(html, /class="dk-topo"/);
  assert.match(html, /data-n="vault"/);
  assert.match(html, /class="dk-flow-step"/);
  assert.match(html, /data-dk="frame"/);
  assert.match(html, /data-label="Scope"/);
  assert.match(html, /rel="next"/);
  assert.match(html, /\/quickstart\.md/);
});

function renderRef(data, route) {
  return renderToStaticMarkup(
    React.createElement(
      DocsProvider,
      { config: DOCS_CONFIG, currentPath: route },
      React.createElement(
        DocsLayout,
        {
          width: 'wide',
          page: {
            title: data.title,
            section: 'Reference',
            route,
            toc: refPageToToc(data),
          },
        },
        React.createElement(RefPage, { data }),
      ),
    ),
  );
}

test('RefPage renders all 4 real Darius reference JSON kinds while obeying SPEC A7 rules', async () => {
  const [cli, mcp, env, model] = await Promise.all(
    ['cli.json', 'mcp.json', 'env.json', 'data-model.json'].map(async (file) =>
      parseRefPage({ raw: JSON.parse(await readFile(path.join(FIXTURE_DIR, file), 'utf8')) }),
    ),
  );

  const cliHtml = renderRef(cli, '/reference/cli');
  assert.equal(cliHtml.includes('src/cli/commands.ts'), false, 'CLI intro must never be shown to readers');
  assert.match(cliHtml, /id="cli-box"/);
  assert.match(cliHtml, /<details[^>]*>[\s\S]*Deprecated/i);

  const mcpHtml = renderRef(mcp, '/reference/mcp');
  assert.equal(mcpHtml.includes('DARIUS_MCP_TOOLS'), false, 'MCP intro must never be shown to readers');
  assert.match(mcpHtml, /id="mcp-tool-darius-candle-light"/);
  assert.match(mcpHtml, /id="mcp-human-darius-candle-answer"/);
  assert.match(mcpHtml, /\/v2\/ui/);

  const envHtml = renderRef(env, '/reference/configuration');
  assert.equal(envHtml.includes('DARIUS_V2_ENV_SPECS'), false, 'Env intro must never be shown to readers');
  assert.equal(
    envHtml.includes('postgres://darius:password@127.0.0.1:5432/darius'),
    false,
    'Secret env example must never render',
  );
  assert.match(envHtml, /id="env-database-url"/);

  const modelHtml = renderRef(model, '/reference/data-model');
  assert.equal(modelHtml.includes('duckdb_views.sql'), false, 'Model intro must never be shown to readers');
  assert.match(modelHtml, /id="view-v-workspace-events"/);
  assert.match(modelHtml, /id="model-operation-scope"/);
});

test('RefPage, MobileDrawer, and SearchDialog effects never depend on whole controls object (regression for v0.2.0 loop)', async () => {
  const uiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../packages/docs/src/ui');
  for (const file of ['ref-page.tsx', 'layout.tsx', 'search-dialog.tsx']) {
    const src = await readFile(path.join(uiDir, file), 'utf8');
    assert.doesNotMatch(
      src,
      /useEffect\([\s\S]*?\],\s*\[[^\]]*\bcontrols\b[^\]]*\]\)/,
      `${file} has a useEffect depending on the whole controls object`,
    );
  }
  const refSrc = await readFile(path.join(uiDir, 'ref-page.tsx'), 'utf8');
  assert.match(refSrc, /const setVisibleRefGroupIds = useOptionalDocsControls\(\)\?\.setVisibleRefGroupIds;/);
});
