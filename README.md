# SPRQVNTRS Docs Kit

Open-source monorepo (MIT) for the shared `@sprqvntrs/docs` documentation kit used by SPRQVNTRS public docs sites (`darius.sprqvntrs.com`, and future standalone docs sites).

- **Zero runtime dependencies** in `@sprqvntrs/docs` (React 19 and React Router 7/8 are optional peer dependencies).
- **Compiled `@layer dk` CSS** (`contract.css` + `styles.css`): sites theme via 19 tier-1 `--dk-*` `light-dark()` tokens plus tier-2 diagram and motion tokens, and still use Tailwind v4 for their own pages without `node_modules` `@source` scanning.
- **Zero-dep interactive topology engine** (`@sprqvntrs/docs/topology`): real HTML nodes on a site-owned CSS grid with measured SVG lines, directional flow steps, hover highlight, Pause/Play, and global `--dk-play` calm mode.
- **Zero-dep build pipeline** (`@sprqvntrs/docs/build`): structured Markdown AST, build-time code lexer, `schemaVersion: 1` reference JSON validator (`cli`, `mcp`, `env`, `model`), keyword search index builder, `llms.txt` / `llms-full.txt` / raw `.md` mirrors, broken-link + `#anchor` gate, content gates, `checkTopologySpec`, `checkMotionLoops`, and WCAG 2.1 `checkContrast`.
- **Model-free hybrid search server** (`@sprqvntrs/docs/search-server`): `createSearchHandler({ vectors, embed, timeoutMs })` keeps ML dependencies out of the kit so sites can launch static keyword-only first and wire semantic search later.

## Quickstart

### 1. Install

```bash
pnpm add @sprqvntrs/docs
```

### 2. Wire `app/app.css`

Declare the cascade layer order first so Tailwind preflight stays below the kit, Tailwind utilities stay above it, and your unlayered theme file overrides kit tokens without `!important`:

```css
@layer theme, base, dk, components, utilities;
@import 'tailwindcss';
@import '@sprqvntrs/docs/contract.css';
@import '@sprqvntrs/docs/styles.css';
@import './theme.css';
```

Never import `@sprqvntrs/docs/*.css` from `.ts`/`.tsx` files so Vite SSR works without `ssr.noExternal`.

### 3. Load the blocking head script (CSP-clean)

Copy or serve `@sprqvntrs/docs/theme-init.js` from `/theme-init.js` and reference it in `<head>`. It sets `data-js`, `data-theme`, and `data-calm` before first paint:

```html
<script src="/theme-init.js"></script>
```

### 4. Wrap your app in `<DocsProvider>` and `<DocsViewTransition>`

```tsx
import { Link, Outlet } from 'react-router';
import { DocsProvider, DocsViewTransition } from '@sprqvntrs/docs';

export default function RootLayout() {
  return (
    <DocsProvider config={docsConfig} Link={Link}>
      <DocsViewTransition>
        <Outlet />
      </DocsViewTransition>
    </DocsProvider>
  );
}
```

## Package Exports (`@sprqvntrs/docs`)

| Subpath | Purpose |
| --- | --- |
| `@sprqvntrs/docs` | React 19 UI (`DocsProvider`, `DocsViewTransition`, `DocsLayout`, `DocBlocks`, `RefPage`, `SearchDialog`, `Topology`, `TopologyNode`, `TopologyZone`, `Chain`, `ThemeImage`, `Callout`, `Command`, `CodeBlock`, `Tabs`, `Steps`, `Diagram`, `DataTable`, `Pager`, `ThemeToggle`, `MotionToggle`, `CopyMarkdown`, `copyTextToClipboard`) |
| `@sprqvntrs/docs/topology` | Zero-dep DOM/SVG topology engine (`mountTopology`) and safe scroll reveal (`initReveal`) |
| `@sprqvntrs/docs/contract.css` | 19 tier-1 `--dk-*` `light-dark()` tokens plus tier-2 diagram and motion defaults inside `@layer dk` |
| `@sprqvntrs/docs/styles.css` | Compiled `dk-*` component styles inside `@layer dk` |
| `@sprqvntrs/docs/theme-init.js` | Blocking external script that sets `data-js`, `data-theme`, and `data-calm` before paint |
| `@sprqvntrs/docs/build` | `parseMarkdown`, `highlightCode`, `parseRefManifest`, `parseRefPage`, `buildSearchIndex`, `buildLlmsTxt`, `buildLlmsFullTxt`, `checkLinks`, `checkContentGates`, `checkContrast`, `checkTopologySpec`, `checkMotionLoops` |
| `@sprqvntrs/docs/search-server` | `createSearchHandler`, `cosineSimilarity`, `rankSemanticHits` |

## Build Gates

Validate contrast (86 WCAG 2.1 light/dark pairs including diagram flow tones), topology limits, and `--dk-play` motion loops in your site's check script:

```ts
import { readFileSync } from 'node:fs';
import { checkContrast, checkMotionLoops, checkTopologySpec } from '@sprqvntrs/docs/build';

const contrast = checkContrast(readFileSync('app/theme.css', 'utf8'));
if (!contrast.ok) throw new Error(JSON.stringify(contrast.failures, null, 2));

const loops = checkMotionLoops(readFileSync('app/theme.css', 'utf8'));
if (!loops.ok) throw new Error(JSON.stringify(loops.violations, null, 2));

const topo = checkTopologySpec({ spec: myTopologySpec });
if (!topo.ok) throw new Error(JSON.stringify(topo.violations, null, 2));
```

## Publishing (npmjs.com OIDC)

`.github/workflows/release.yml` runs `pnpm check`, applies Changesets bumps, and publishes `@sprqvntrs/docs` publicly to `npmjs.com` using npm Trusted Publishing (OIDC) with provenance and no long-lived npm token.

## Development

```bash
pnpm install
pnpm run check   # oxlint + tsc -b + asset copy + unit tests + Vite 8 / Tailwind v4 packaging tests
```
