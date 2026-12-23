# SPRQVNTRS Docs Kit

Open-source monorepo (MIT) for the shared `@sprqvntrs/docs` documentation kit used by SPRQVNTRS public docs sites (`darius.sprqvntrs.com`, and future standalone docs sites).

- **Zero runtime dependencies** in `@sprqvntrs/docs` (React 19 and React Router 7/8 are optional peer dependencies).
- **Compiled `@layer dk` CSS** (`contract.css` + `styles.css`): sites theme via 19 tier-1 `--dk-*` `light-dark()` tokens and still use Tailwind v4 for their own pages without `node_modules` `@source` scanning.
- **Zero-dep build pipeline** (`@sprqvntrs/docs/build`): structured Markdown AST, build-time code lexer, `schemaVersion: 1` reference JSON validator (`cli`, `mcp`, `env`, `model`), keyword search index builder, `llms.txt` / `llms-full.txt` / raw `.md` mirrors, broken-link + `#anchor` gate, content gates, and WCAG contrast checker (`checkContrast`).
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

### 3. Load the blocking theme script (CSP-clean)

Copy or serve `@sprqvntrs/docs/theme-init.js` from `/theme-init.js` and reference it in `<head>`:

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
| `@sprqvntrs/docs` | React 19 UI components (`DocsProvider`, `DocsLayout`, `DocBlocks`, `RefPage`, `SearchDialog`, `Callout`, `Command`, `CodeBlock`, `Tabs`, `Steps`, `Diagram`, `DataTable`, `Pager`, `ThemeToggle`, `CopyMarkdown`) |
| `@sprqvntrs/docs/contract.css` | 19 tier-1 `--dk-*` `light-dark()` tokens and tier-2 derived defaults inside `@layer dk` |
| `@sprqvntrs/docs/styles.css` | Compiled `dk-*` component styles inside `@layer dk` |
| `@sprqvntrs/docs/theme-init.js` | Blocking external script that applies `data-theme` before paint |
| `@sprqvntrs/docs/build` | `parseMarkdown`, `highlightCode`, `parseRefManifest`, `parseRefPage`, `buildSearchIndex`, `buildLlmsTxt`, `buildLlmsFullTxt`, `checkLinks`, `checkContentGates`, `checkContrast` |
| `@sprqvntrs/docs/search-server` | `createSearchHandler`, `cosineSimilarity`, `rankSemanticHits` |

## Theme Contract and Contrast Gate

A site theme overrides the 19 tier-1 `--dk-*` CSS variables in `theme.css` (unlayered) and can decorate `.dk-header::after` and `[data-dk="frame"]::after` (the kit reserves `::before`). Validate WCAG 2.1 contrast ratios in both light and dark modes in your site's check script:

```ts
import { readFileSync } from 'node:fs';
import { checkContrast } from '@sprqvntrs/docs/build';

const result = checkContrast(readFileSync('app/theme.css', 'utf8'));
if (!result.ok) {
  throw new Error(JSON.stringify(result.failures, null, 2));
}
```

## Publishing (npmjs.com OIDC)

`.github/workflows/release.yml` runs `pnpm check`, applies Changesets bumps, and publishes `@sprqvntrs/docs` publicly to `npmjs.com` using npm Trusted Publishing (OIDC) with provenance and no long-lived npm token.

## Development

```bash
pnpm install
pnpm run check   # oxlint + tsc -b + asset copy + unit tests + Vite 8 / Tailwind v4 packaging tests
```
