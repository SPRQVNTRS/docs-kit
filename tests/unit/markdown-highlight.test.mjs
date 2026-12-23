import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractCopyableCode,
  highlightCode,
  parseInlineText,
  parseMarkdown,
  slugify,
} from '@sprqvntrs/docs/build';

test('slugify and parseInlineText preserve SNAKE_CASE and strip backticks cleanly', () => {
  assert.equal(slugify('Run `darius pair` on `CONTROL_PLANE`'), 'run-darius-pair-on-control_plane'.replaceAll('_', ''));

  const spans = parseInlineText('Set `FOO_BAR_BAZ` or **bold `code`** and _italic_');
  const emNodes = spans.filter((span) => span.kind === 'em');
  assert.equal(emNodes.length, 1);
  assert.equal(spans.some((span) => span.kind === 'code' && span.text === 'FOO_BAR_BAZ'), true);
});

test('parseMarkdown parses frontmatter, headings, callouts, lists with nested code, tables, links, and raw HTML drops', () => {
  const md = `---
title: Quickstart Guide
description: Launch Darius in two minutes.
---

# Quickstart Guide

Read [Concepts](architecture.md#djinns) and [External](https://example.org) and [Repo](../README.md).

## Install \`darius\`

> [!NOTE]
> Plain note callout body.

> [!APPROVE|label=A person must act|tone=warn|icon=seal]
> Agents stop here until you approve.

:::tip
Use local mode first.
:::

3. Run the command:

   \`\`\`console name=terminal
   # Start local server
   $ darius serve --host https://darius.example.internal --name <workspace>
   Listening on 127.0.0.1:4747 (won't bind public)
   \`\`\`

| Scope | Allowed |
| --- | --- |
| \`read\` | Agents |
| \`approve\` | Humans |

![Topology](./images/topology.svg)

<div class="raw-html">dropped</div>

## Install \`darius\`

### Verify status
`;

  const parsed = parseMarkdown({
    markdown: md,
    base: {
      repo: 'https://github.com/AltanS/darius',
      sha: 'abc1234',
      dir: 'docs/v2',
      routes: {
        'docs/v2/architecture.md': '/concepts',
      },
    },
  });

  assert.equal(parsed.title, 'Quickstart Guide');
  assert.equal(parsed.description, 'Launch Darius in two minutes.');
  assert.equal(parsed.toc.length, 3);
  assert.equal(parsed.toc[0]?.id, 'install-darius');
  assert.equal(parsed.toc[1]?.id, 'install-darius-2');
  assert.equal(parsed.toc[2]?.depth, 3);
  assert.equal(parsed.dropped.length, 1);

  const firstPara = parsed.blocks.find((block) => block.kind === 'paragraph');
  assert.ok(firstPara && firstPara.kind === 'paragraph');
  const links = firstPara.spans.filter((span) => span.kind === 'link');
  assert.equal(links[0]?.href, '/concepts#djinns');
  assert.equal(links[1]?.href, 'https://example.org');
  assert.equal(links[2]?.href, 'https://github.com/AltanS/darius/blob/abc1234/docs/README.md');

  const callouts = parsed.blocks.filter((block) => block.kind === 'callout');
  assert.equal(callouts.length, 3);
  assert.equal(callouts[1]?.label, 'A person must act');
  assert.equal(callouts[1]?.tone, 'warn');
  assert.equal(callouts[1]?.icon, 'seal');

  const listBlock = parsed.blocks.find((block) => block.kind === 'list');
  assert.ok(listBlock && listBlock.kind === 'list');
  assert.equal(listBlock.ordered, true);
  assert.equal(listBlock.start, 3);
  assert.equal(listBlock.nested?.length, 1);
  const nestedCode = listBlock.nested?.[0]?.blocks[0];
  assert.ok(nestedCode && nestedCode.kind === 'code');
  assert.equal(nestedCode.name, 'terminal');
  assert.ok(nestedCode.lines && nestedCode.lines.length === 3);

  const tableBlock = parsed.blocks.find((block) => block.kind === 'table');
  assert.ok(tableBlock && tableBlock.kind === 'table');
  assert.equal(tableBlock.rows.length, 2);

  const imgBlock = parsed.blocks.find((block) => block.kind === 'image');
  assert.ok(imgBlock && imgBlock.kind === 'image');
  assert.equal(imgBlock.src, '/docs/v2/images/topology.svg');
});

test('highlightCode extracts prompts, skips output/notes on copy, and marks placeholders across languages', () => {
  const consoleLines = highlightCode({
    lang: 'console',
    code: [
      '# Comment line skipped on copy',
      '$ darius pair --url https://darius.example.internal --name <device>',
      "Paired successfully — won't prompt again",
    ].join('\n'),
  });

  assert.equal(consoleLines[0]?.isNote, true);
  assert.equal(consoleLines[1]?.prompt, '$');
  assert.equal(consoleLines[1]?.tokens.some((tok) => tok.kind === 'command' && tok.text === 'darius'), true);
  assert.equal(consoleLines[1]?.tokens.some((tok) => tok.kind === 'flag' && tok.text === '--url'), true);
  assert.equal(consoleLines[1]?.tokens.some((tok) => tok.kind === 'ph' && tok.text === 'https://darius.example.internal'), true);
  assert.equal(consoleLines[1]?.tokens.some((tok) => tok.kind === 'ph' && tok.text === '<device>'), true);
  assert.equal(consoleLines[2]?.isOutput, true);
  assert.equal(consoleLines[2]?.tokens.length, 1);
  assert.equal(consoleLines[2]?.tokens[0]?.kind, 'plain');

  assert.equal(
    extractCopyableCode(consoleLines),
    'darius pair --url https://darius.example.internal --name <device>',
  );

  const tomlLines = highlightCode({
    lang: 'toml',
    code: '[server]\nport = 4747 # port\nhost = "darius.example.internal"',
  });
  assert.equal(tomlLines[0]?.tokens.some((tok) => tok.kind === 'keyword'), true);
  assert.equal(tomlLines[1]?.tokens.some((tok) => tok.kind === 'key'), true);
  assert.equal(tomlLines[1]?.tokens.some((tok) => tok.kind === 'number'), true);
  assert.equal(tomlLines[2]?.tokens.some((tok) => tok.kind === 'ph'), true);

  const jsonLines = highlightCode({ lang: 'json', code: '{"enabled": true, "count": 42}' });
  assert.equal(jsonLines[0]?.tokens.some((tok) => tok.kind === 'key'), true);
  assert.equal(jsonLines[0]?.tokens.some((tok) => tok.kind === 'keyword' && tok.text === 'true'), true);
  assert.equal(jsonLines[0]?.tokens.some((tok) => tok.kind === 'number' && tok.text === '42'), true);

  const sqlLines = highlightCode({ lang: 'sql', code: '-- view\nSELECT event_id FROM v_workspace_events LIMIT 10;' });
  assert.equal(sqlLines[0]?.isNote, true);
  assert.equal(sqlLines[1]?.tokens.some((tok) => tok.kind === 'keyword' && tok.text === 'SELECT'), true);

  const nixLines = highlightCode({ lang: 'nix', code: 'let enabled = true; in { inherit enabled; }' });
  assert.equal(nixLines[0]?.tokens.some((tok) => tok.kind === 'keyword' && tok.text === 'let'), true);
});
