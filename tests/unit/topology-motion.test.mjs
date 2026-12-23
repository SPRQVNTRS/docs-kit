import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { copyTextToClipboard } from '@sprqvntrs/docs';
import { checkMotionLoops, checkTopologySpec } from '@sprqvntrs/docs/build';

const DIST_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../packages/docs/dist');

test('checkTopologySpec validates A9/B6 limits on valid and invalid specs', () => {
  const validSpec = {
    guides: { mid: ['cp.r', 'mach.l'] },
    edges: {
      run: ['cp.r', 'x=mid', 'mach.l='],
      reply: { wide: ['mach.l', 'cp.r='], narrow: ['mach.t', 'cp.b='] },
    },
    flows: [
      {
        name: 'Run a check',
        steps: [
          { e: ['run'], nodes: ['cp', 'mach'], tone: 'work', text: 'Control Plane dispatches check' },
          { e: ['reply'], nodes: ['mach', 'cp'], tone: 'data', text: 'Sandbox returns exit code' },
        ],
      },
    ],
    words: { run: 'order' },
  };

  const ok = checkTopologySpec({ spec: validSpec });
  assert.equal(ok.ok, true, JSON.stringify(ok.violations));
  assert.equal(ok.nodeCount, 2);

  const bad = checkTopologySpec({
    spec: {
      edges: {
        e1: ['n1.r', 'x=missingGuide', 'n2.l'],
        e2: ['badtoken', 'n3.l'],
      },
      flows: [
        {
          name: 'Broken flow',
          steps: [
            {
              e: ['unknownEdge'],
              nodes: ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7'],
              text: 'This step intentionally has way more than ten plain English words',
            },
          ],
        },
      ],
    },
  });
  assert.equal(bad.ok, false);
  const rules = new Set(bad.violations.map((v) => v.rule));
  assert.equal(rules.has('max-nodes'), true);
  assert.equal(rules.has('missing-guide'), true);
  assert.equal(rules.has('invalid-token'), true);
  assert.equal(rules.has('min-steps'), true);
  assert.equal(rules.has('missing-edge'), true);
  assert.equal(rules.has('step-words'), true);
});

test('checkMotionLoops passes styles.css and flags infinite animations missing var(--dk-play)', async () => {
  const stylesCss = await readFile(path.join(DIST_DIR, 'styles.css'), 'utf8');
  const ok = checkMotionLoops(stylesCss);
  assert.equal(ok.ok, true, JSON.stringify(ok.violations));

  const badCss = `.a { animation: pulse 2s infinite var(--dk-play); }\n.b {\n  animation: spin 3s linear infinite;\n}\n`;
  const bad = checkMotionLoops(badCss);
  assert.equal(bad.ok, false);
  assert.equal(bad.violations.length, 1);
  assert.equal(bad.violations[0]?.line, 3);
});

test('theme-init.js sets data-js, data-theme, and data-calm from localStorage', async () => {
  const scriptText = await readFile(path.join(DIST_DIR, 'theme-init.js'), 'utf8');
  const attrs = new Map();
  const sandbox = {
    document: {
      documentElement: {
        setAttribute: (key, val) => attrs.set(key, val),
        removeAttribute: (key) => attrs.delete(key),
      },
    },
    window: {
      localStorage: {
        getItem: (key) => (key === 'dk-theme' ? 'dark' : key === 'dk-calm' ? '1' : null),
      },
    },
  };
  vm.runInNewContext(scriptText, sandbox);

  assert.equal(attrs.get('data-js'), '');
  assert.equal(attrs.get('data-theme'), 'dark');
  assert.equal(attrs.get('data-calm'), '');
});

test('copyTextToClipboard falls back cleanly on plain HTTP via execCommand and Range selection', async () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  let execCopyResult = true;
  let selectedRange = null;
  let appended = 0;
  let removed = 0;

  try {
    globalThis.window = {
      isSecureContext: false,
      getSelection: () => ({
        removeAllRanges: () => {
          selectedRange = null;
        },
        addRange: (range) => {
          selectedRange = range;
        },
      }),
    };
    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
      writable: true,
    });
    globalThis.document = {
      body: {
        append: () => {
          appended += 1;
        },
        appendChild: () => {
          appended += 1;
        },
        removeChild: () => {
          removed += 1;
        },
      },
      createElement: () => ({
        value: '',
        style: {},
        setAttribute: () => undefined,
        focus: () => undefined,
        select: () => undefined,
        setSelectionRange: () => undefined,
        remove: () => {
          removed += 1;
        },
      }),
      execCommand: () => execCopyResult,
      createRange: () => ({
        selectNodeContents: () => undefined,
      }),
    };

    const httpOutcome = await copyTextToClipboard({ text: 'bay deploy' });
    assert.equal(httpOutcome, 'copied');
    assert.equal(appended, 1);
    assert.equal(removed, 1);

    execCopyResult = false;
    const selectOutcome = await copyTextToClipboard({
      text: 'bay deploy',
      fallbackElement: {},
    });
    assert.equal(selectOutcome, 'selected');
    assert.notEqual(selectedRange, null);
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    if (prevNavigatorDesc) {
      Object.defineProperty(globalThis, 'navigator', prevNavigatorDesc);
    }
  }
});
