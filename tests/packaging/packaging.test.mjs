import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import tailwindcss from '@tailwindcss/vite';
import { build as viteBuild } from 'vite';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DOCS_PKG_DIR = path.join(REPO_ROOT, 'packages/docs');
const DOCS_DIST_DIR = path.join(DOCS_PKG_DIR, 'dist');

async function walkFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(full)));
      continue;
    }
    if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

test('@sprqvntrs/docs ships zero runtime dependencies and zero .css imports in compiled dist/**/*.js', async () => {
  const pkgJson = JSON.parse(await readFile(path.join(DOCS_PKG_DIR, 'package.json'), 'utf8'));
  assert.deepEqual(pkgJson.dependencies ?? {}, {});
  assert.equal(pkgJson.license, 'MIT');
  assert.equal(pkgJson.publishConfig?.access, 'public');

  const jsFiles = (await walkFiles(DOCS_DIST_DIR)).filter((file) => file.endsWith('.js'));
  assert.ok(jsFiles.length >= 10, 'Expected compiled JS files in packages/docs/dist');

  for (const file of jsFiles) {
    const content = await readFile(file, 'utf8');
    assert.doesNotMatch(
      content,
      /(?:import\s+[^;]*\.css['"]|import\(['"][^'"]*\.css['"]\))/,
      `Found prohibited .css import in ${path.relative(DOCS_DIST_DIR, file)}`,
    );
  }
});

test('all @sprqvntrs/docs JS exports load via ESM import() and asset exports exist', async () => {
  const pkgJson = JSON.parse(await readFile(path.join(DOCS_PKG_DIR, 'package.json'), 'utf8'));

  for (const [sub, target] of Object.entries(pkgJson.exports)) {
    if (sub.endsWith('.css') || sub.endsWith('.js')) {
      const assetPath = path.join(DOCS_PKG_DIR, String(target));
      const assetText = await readFile(assetPath, 'utf8');
      assert.ok(assetText.length > 50, `Expected non-empty asset at ${sub}`);
      continue;
    }
    const spec = sub === '.' ? '@sprqvntrs/docs' : `@sprqvntrs/docs/${sub.slice(2)}`;
    const mod = await import(spec);
    assert.ok(Object.keys(mod).length > 0, `ESM import of ${spec} returned no exports`);
  }
});

test('real Vite 8 + Tailwind v4 consumer build preserves @layer dk, light-dark(), and builds lean client JS', async () => {
  const fixtureDir = await mkdtemp(path.join(os.tmpdir(), 'docs-kit-vite-'));
  try {
    await mkdir(path.join(fixtureDir, 'src'), { recursive: true });
    await mkdir(path.join(fixtureDir, 'node_modules/@sprqvntrs'), { recursive: true });
    await symlink(DOCS_PKG_DIR, path.join(fixtureDir, 'node_modules/@sprqvntrs/docs'));
    for (const dep of ['tailwindcss', 'react', 'react-dom', 'react-router']) {
      await symlink(path.join(REPO_ROOT, 'node_modules', dep), path.join(fixtureDir, 'node_modules', dep));
    }

    await writeFile(
      path.join(fixtureDir, 'package.json'),
      JSON.stringify({ name: 'fixture-docs-site', private: true, type: 'module' }, null, 2),
    );
    await writeFile(
      path.join(fixtureDir, 'index.html'),
      `<!doctype html>
<html>
  <head><meta charset="utf-8" /></head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
    );
    await writeFile(
      path.join(fixtureDir, 'src/theme.css'),
      `:root {
  --dk-accent: light-dark(#8a6217, #d4a44a);
  --dk-radius: 0px;
}
`,
    );
    await writeFile(
      path.join(fixtureDir, 'src/app.css'),
      `@layer theme, base, dk, components, utilities;
@import 'tailwindcss';
@import '@sprqvntrs/docs/contract.css';
@import '@sprqvntrs/docs/styles.css';
@import './theme.css';
`,
    );
    await writeFile(
      path.join(fixtureDir, 'src/main.tsx'),
      `import './app.css';
import {
  DocsProvider,
  DocsViewTransition,
  DocsLayout,
  DocBlocks,
  RefPage,
  Callout,
  Chain,
  Command,
  CodeBlock,
  Tabs,
  Tab,
  Steps,
  Diagram,
  DataTable,
  SearchDialog,
  ThemeToggle,
  MotionToggle,
  ThemeImage,
  Topology,
  TopologyNode,
  TopologyZone,
} from '@sprqvntrs/docs';

export const siteShell = () => (
  <div className="mx-auto max-w-4xl px-4">
    {[
      DocsProvider,
      DocsViewTransition,
      DocsLayout,
      DocBlocks,
      RefPage,
      Callout,
      Chain,
      Command,
      CodeBlock,
      Tabs,
      Tab,
      Steps,
      Diagram,
      DataTable,
      SearchDialog,
      ThemeToggle,
      MotionToggle,
      ThemeImage,
      Topology,
      TopologyNode,
      TopologyZone,
    ].length}
  </div>
);
`,
    );

    await viteBuild({
      root: fixtureDir,
      logLevel: 'silent',
      plugins: [tailwindcss()],
      build: {
        outDir: 'dist',
        minify: true,
        rollupOptions: {
          external: ['react', 'react-dom', 'react/jsx-runtime', 'react-router'],
        },
      },
    });

    const assetDir = path.join(fixtureDir, 'dist/assets');
    const assets = await readdir(assetDir);
    const cssFile = assets.find((name) => name.endsWith('.css'));
    const jsFile = assets.find((name) => name.endsWith('.js'));
    assert.ok(cssFile, 'Expected emitted CSS bundle');
    assert.ok(jsFile, 'Expected emitted JS bundle');

    const css = await readFile(path.join(assetDir, cssFile), 'utf8');
    // SPEC A2: Verify Vite 8 + Tailwind v4 either leaves light-dark() intact or lowers it
    // cleanly via Lightning CSS (--lightningcss-light / --lightningcss-dark + data-theme toggles).
    assert.match(css, /@layer dk/);
    const hasNativeLightDark = css.includes('light-dark(');
    const hasLoweredLightDark =
      css.includes('--lightningcss-light') &&
      css.includes('--lightningcss-dark') &&
      css.includes('[data-theme=light]') &&
      css.includes('[data-theme=dark]');
    assert.equal(
      hasNativeLightDark || hasLoweredLightDark,
      true,
      'Expected light-dark() to be preserved or cleanly lowered with data-theme toggles',
    );
    assert.match(css, /--dk-bg:/);
    assert.match(css, /--dk-accent:/);
    assert.match(css, /--dk-play:/);
    assert.match(css, /\.dk-header/);
    assert.match(css, /\.dk-topo/);
    assert.match(css, /\.dk-motion/);
    assert.match(css, /\.dk-pic/);
    assert.match(css, /\.dk-search/);
    // Site's own Tailwind utility still compiles alongside kit CSS
    assert.match(css, /\.max-w-4xl/);

    // SPEC A8: Verify full kit client bundle (excluding React, including topology engine) stays compact.
    const jsBytes = await readFile(path.join(assetDir, jsFile));
    const gzipBytes = gzipSync(jsBytes).byteLength;
    assert.ok(
      gzipBytes < 26 * 1024,
      `Expected lean kit client bundle without React, got ${gzipBytes} bytes gzip`,
    );
  } finally {
    await rm(fixtureDir, { recursive: true, force: true });
  }
});
