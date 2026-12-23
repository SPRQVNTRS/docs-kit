import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkContrast } from '@sprqvntrs/docs/build';

const CONTRACT_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../packages/docs/dist/contract.css',
);

test('checkContrast passes all 86 WCAG pairs on the default @sprqvntrs/docs/contract.css', async () => {
  const contractCss = await readFile(CONTRACT_PATH, 'utf8');
  const result = checkContrast(contractCss, { contractCss });
  assert.equal(result.ok, true, JSON.stringify(result.failures, null, 2));
  assert.equal(result.missingTokens.length, 0);
  assert.equal(result.checkedPairs, 86);
});

test('checkContrast passes a custom accessible light-dark theme override', async () => {
  const contractCss = await readFile(CONTRACT_PATH, 'utf8');
  const themeCss = `
:root {
  --dk-bg: light-dark(#fbf8f1, #141210);
  --dk-surface: light-dark(#f3ede0, #1c1916);
  --dk-raised: light-dark(#e9e0ce, #27221d);
  --dk-inset: light-dark(#efe7d7, #0f0d0b);
  --dk-text: light-dark(#1c1814, #f0e8da);
  --dk-text-muted: light-dark(#564c3f, #b8ac98);
  --dk-border: light-dark(#d8ccb5, #3a332a);
  --dk-border-strong: light-dark(#7a6646, #8d7b5e);
  --dk-accent: light-dark(#8a6217, #d4a44a);
  --dk-accent-text: light-dark(#6d4b0c, #e2b968);
  --dk-on-accent: light-dark(#ffffff, #141210);
  --dk-info: light-dark(#1a5c73, #73c5de);
  --dk-ok: light-dark(#245f36, #7fd091);
  --dk-warn: light-dark(#854408, #f0a756);
  --dk-danger: light-dark(#a6221b, #f38c84);
  --dk-font-display: "Cinzel", serif;
  --dk-font-body: "Source Sans 3", sans-serif;
  --dk-font-mono: "JetBrains Mono", monospace;
  --dk-radius: 0px;
}
`;
  const result = checkContrast(themeCss, { contractCss });
  assert.equal(result.ok, true, JSON.stringify(result.failures, null, 2));
  assert.equal(result.checkedPairs, 86);
});

test('checkContrast reports failing pairs when accent-text, border-strong, or flow tones lack contrast', async () => {
  const contractCss = await readFile(CONTRACT_PATH, 'utf8');
  const brokenTheme = `
:root {
  --dk-accent-text: light-dark(#d8b664, #9db8ff);
  --dk-border-strong: light-dark(#dddddd, #787b83);
  --dk-flow-work: light-dark(#e5e5e5, #7ea2ff);
}
`;
  const result = checkContrast(brokenTheme, { contractCss });
  assert.equal(result.ok, false);
  assert.equal(result.failures.some((f) => f.mode === 'light' && f.token === '--dk-accent-text'), true);
  assert.equal(result.failures.some((f) => f.mode === 'light' && f.token === '--dk-border-strong'), true);
  assert.equal(result.failures.some((f) => f.mode === 'light' && f.token === '--dk-flow-work'), true);
});
