import { parseInlineText, slugify, spansText } from '../shared/slug.js';
import type {
  Block,
  CalloutKind,
  CalloutTone,
  IconName,
  Inline,
  LinkBase,
  ParsedDoc,
  TocItem,
} from '../shared/types.js';
import { highlightCode } from './highlight.js';

const VALID_TONES: ReadonlySet<CalloutTone> = new Set(['info', 'ok', 'warn', 'danger']);
const VALID_ICONS: ReadonlySet<IconName> = new Set([
  'search',
  'menu',
  'close',
  'copy',
  'check',
  'chevron',
  'sun',
  'moon',
  'system',
  'info',
  'tip',
  'warning',
  'danger',
  'seal',
  'terminal',
  'protocol',
  'anchor',
  'external',
  'arrow',
  'page',
  'hash',
  'table',
  'play',
  'pause',
  'halt',
  'person',
  'phone',
  'qr',
  'globe',
  'gear',
  'send',
  'script',
]);

function normalizePosixPath(input: string): string {
  const segments = input.split('/');
  const resolved: string[] = [];

  for (const seg of segments) {
    if (seg === '' || seg === '.') {
      continue;
    }
    if (seg === '..') {
      resolved.pop();
      continue;
    }
    resolved.push(seg);
  }

  return resolved.join('/');
}

function createHrefResolver(base?: LinkBase): (href: string) => string {
  return (rawHref: string): string => {
    const trimmed = rawHref.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      return trimmed;
    }
    if (/^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(trimmed)) {
      return trimmed;
    }

    const hashIdx = trimmed.indexOf('#');
    const pathPart = hashIdx === -1 ? trimmed : trimmed.slice(0, hashIdx);
    const hashPart = hashIdx === -1 ? '' : trimmed.slice(hashIdx);

    if (trimmed.startsWith('/')) {
      const mappedAbsolute = base?.routes?.[pathPart];
      if (mappedAbsolute !== undefined) {
        return `${mappedAbsolute}${hashPart}`;
      }
      return trimmed;
    }

    const joined = base?.dir ? `${base.dir}/${pathPart}` : pathPart;
    const normalized = normalizePosixPath(joined);
    const strippedRelative = normalizePosixPath(pathPart);

    const routes = base?.routes;
    if (routes) {
      const candidates = [normalized, strippedRelative, pathPart];
      for (const candidate of candidates) {
        const mapped = routes[candidate];
        if (mapped !== undefined) {
          return `${mapped}${hashPart}`;
        }
      }
    }

    if (base?.repo && base.sha && normalized.length > 0) {
      const repoUrl = base.repo.replace(/\/+$/, '');
      return `${repoUrl}/blob/${base.sha}/${normalized}${hashPart}`;
    }

    return trimmed;
  };
}

function createImageSrcResolver(base?: LinkBase): (src: string) => string {
  return (rawSrc: string): string => {
    const trimmed = rawSrc.trim();
    if (trimmed.length === 0 || trimmed.startsWith('/')) {
      return trimmed;
    }
    if (/^(?:https?:|data:|blob:|mailto:|tel:|javascript:)/i.test(trimmed)) {
      return trimmed;
    }

    const suffixIdx = trimmed.search(/[?#]/);
    const pathPart = suffixIdx === -1 ? trimmed : trimmed.slice(0, suffixIdx);
    const suffix = suffixIdx === -1 ? '' : trimmed.slice(suffixIdx);
    const joined = base?.dir ? `${base.dir}/${pathPart}` : pathPart;
    const normalized = normalizePosixPath(joined);
    if (normalized.length === 0) {
      return trimmed;
    }

    return `/${normalized}${suffix}`;
  };
}

interface FrontmatterExtract {
  frontmatter: Record<string, string>;
  bodyLines: string[];
}

function extractFrontmatter(lines: readonly string[]): FrontmatterExtract {
  if (lines[0]?.trim() !== '---') {
    return { frontmatter: {}, bodyLines: [...lines] };
  }

  let endIndex = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i]?.trim() === '---') {
      endIndex = i;
      break;
    }
  }

  if (endIndex === -1) {
    return { frontmatter: {}, bodyLines: [...lines] };
  }

  const frontmatter: Record<string, string> = {};
  for (let i = 1; i < endIndex; i += 1) {
    const line = lines[i] ?? '';
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!match || !match[1]) {
      continue;
    }
    let val = (match[2] ?? '').trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    frontmatter[match[1]] = val;
  }

  return {
    frontmatter,
    bodyLines: lines.slice(endIndex + 1),
  };
}

interface FenceInfo {
  lang?: string;
  name?: string;
}

function parseFenceInfo(rawInfo: string): FenceInfo {
  const trimmed = rawInfo.trim();
  if (trimmed.length === 0) {
    return {};
  }

  let lang: string | undefined;
  let name: string | undefined;

  const metaMatch = /(?:name|title)=(?:"([^"]+)"|'([^']+)'|(\S+))/.exec(trimmed);
  if (metaMatch) {
    name = metaMatch[1] ?? metaMatch[2] ?? metaMatch[3];
  }

  const firstToken = trimmed.split(/\s+/)[0];
  if (firstToken && !firstToken.includes('=')) {
    lang = firstToken;
  }

  const info: FenceInfo = {};
  if (lang) {
    info.lang = lang;
  }
  if (name) {
    info.name = name;
  }
  return info;
}

interface CalloutMeta {
  calloutKind: CalloutKind;
  tone?: CalloutTone;
  label?: string;
  icon?: IconName;
}

function defaultCalloutMeta(rawKind: string): CalloutMeta {
  const normalized = rawKind.trim().toLowerCase();
  switch (normalized) {
    case 'note':
    case 'info':
      return { calloutKind: 'note', tone: 'info', icon: 'info' };
    case 'tip':
      return { calloutKind: 'tip', tone: 'ok', icon: 'tip' };
    case 'warning':
    case 'warn':
      return { calloutKind: 'warning', tone: 'warn', icon: 'warning' };
    case 'caution':
    case 'danger':
      return { calloutKind: 'danger', tone: 'danger', icon: 'danger' };
    default:
      return { calloutKind: normalized };
  }
}

function parsePipeCalloutOptions(rawOptions: string, target: CalloutMeta): void {
  const parts = rawOptions.split('|');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex === -1) {
      continue;
    }
    const key = part.slice(0, eqIndex).trim().toLowerCase();
    let value = part.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (key === 'label' && value.length > 0) {
      target.label = value;
      continue;
    }
    if (key === 'tone' && VALID_TONES.has(value as CalloutTone)) {
      target.tone = value as CalloutTone;
      continue;
    }
    if (key === 'icon' && VALID_ICONS.has(value as IconName)) {
      target.icon = value as IconName;
    }
  }
}

function parseBraceDirectiveOptions(rawOptions: string, target: CalloutMeta): void {
  const attrRe = /([a-zA-Z]+)=(?:"([^"]+)"|'([^']+)'|(\S+))/g;
  let match = attrRe.exec(rawOptions);
  while (match !== null) {
    const key = (match[1] ?? '').toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? '';
    if (key === 'label' && value.length > 0) {
      target.label = value;
    }
    if (key === 'tone' && VALID_TONES.has(value as CalloutTone)) {
      target.tone = value as CalloutTone;
    }
    if (key === 'icon' && VALID_ICONS.has(value as IconName)) {
      target.icon = value as IconName;
    }
    match = attrRe.exec(rawOptions);
  }
}

function isTableSeparatorLine(line: string): boolean {
  return /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line);
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) {
    trimmed = trimmed.slice(1);
  }
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
    trimmed = trimmed.slice(0, -1);
  }

  const cells: string[] = [];
  let current = '';
  let inCode = false;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      current += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch ?? '';
  }

  cells.push(current.trim());
  return cells;
}

function isHorizontalRule(line: string): boolean {
  return /^\s*(?:-\s*-\s*-+[-\s]*|\*\s*\*\s*\*+[*\s]*|_\s*_\s*_+[_\s]*)$/.test(line);
}

function isRawHtmlStart(line: string): boolean {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('<!--')) {
    return true;
  }
  return /^<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s|>|\/|$)/.test(trimmed);
}

function matchListLine(line: string): {
  indent: number;
  ordered: boolean;
  start: number;
  content: string;
} | null {
  const unordered = /^(\s*)([-*+])\s+(.*)$/.exec(line);
  if (unordered && unordered[1] !== undefined && unordered[3] !== undefined) {
    return {
      indent: unordered[1].length,
      ordered: false,
      start: 1,
      content: unordered[3],
    };
  }

  const ordered = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(line);
  if (ordered && ordered[1] !== undefined && ordered[2] && ordered[3] !== undefined) {
    return {
      indent: ordered[1].length,
      ordered: true,
      start: Number.parseInt(ordered[2], 10),
      content: ordered[3],
    };
  }

  return null;
}

function isBlockStart(lines: readonly string[], index: number): boolean {
  const line = lines[index];
  if (line === undefined || line.trim().length === 0) {
    return true;
  }
  if (/^\s*(?:`{3,}|~{3,})/.test(line)) {
    return true;
  }
  if (/^\s*:::[a-zA-Z]/.test(line)) {
    return true;
  }
  if (/^#{1,6}\s+/.test(line)) {
    return true;
  }
  if (isHorizontalRule(line)) {
    return true;
  }
  if (/^\s*>\s?/.test(line)) {
    return true;
  }
  if (/^!\[[^\]]*\]\([^)\s]+(?:\s+"[^"]*")?\)\s*$/.test(line.trim())) {
    return true;
  }
  if (matchListLine(line) !== null) {
    return true;
  }
  if (isRawHtmlStart(line)) {
    return true;
  }
  const nextLine = lines[index + 1];
  if (line.includes('|') && nextLine !== undefined && isTableSeparatorLine(nextLine)) {
    return true;
  }
  return false;
}

interface ParseState {
  resolveHref: (href: string) => string;
  resolveImageSrc: (src: string) => string;
  highlight: boolean;
  slugCounts: Map<string, number>;
  usedAnchors: Set<string>;
  toc: TocItem[];
  anchors: string[];
  dropped: string[];
  firstH1?: string;
  firstParagraph?: string;
  isTopLevel: boolean;
}

function allocateAnchorId(baseRaw: string, state: ParseState): string {
  const base = baseRaw.length > 0 ? baseRaw : 'section';
  if (!state.usedAnchors.has(base)) {
    state.usedAnchors.add(base);
    state.slugCounts.set(base, 1);
    return base;
  }

  let count = (state.slugCounts.get(base) ?? 1) + 1;
  let candidate = `${base}-${count}`;
  while (state.usedAnchors.has(candidate)) {
    count += 1;
    candidate = `${base}-${count}`;
  }
  state.slugCounts.set(base, count);
  state.usedAnchors.add(candidate);
  return candidate;
}

function dedentLines(lines: readonly string[], minIndent: number): string[] {
  return lines.map((line) => {
    let removed = 0;
    let idx = 0;
    while (idx < line.length && removed < minIndent && line[idx] === ' ') {
      removed += 1;
      idx += 1;
    }
    return line.slice(idx);
  });
}

function parseListBlock(options: {
  lines: readonly string[];
  startIndex: number;
  state: ParseState;
}): { block: Extract<Block, { kind: 'list' }>; nextIndex: number } {
  const { lines, startIndex, state } = options;
  const firstMatch = matchListLine(lines[startIndex] ?? '');
  if (!firstMatch) {
    throw new Error(`Expected list item at line ${startIndex + 1}`);
  }

  const baseIndent = firstMatch.indent;
  const ordered = firstMatch.ordered;
  const startNumber = firstMatch.start;
  const items: Inline[][] = [];
  const nested: { item: number; blocks: Block[] }[] = [];

  let i = startIndex;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const itemMatch = matchListLine(line);
    if (!itemMatch || itemMatch.indent !== baseIndent || itemMatch.ordered !== ordered) {
      break;
    }

    const itemIndex = items.length;
    const inlineLines: string[] = [itemMatch.content];
    const nestedRawLines: string[] = [];
    let collectingNested = false;
    let inNestedFence = false;
    let nestedFenceChar = '';
    let nestedFenceLen = 0;

    i += 1;

    while (i < lines.length) {
      const nextLine = lines[i] ?? '';

      if (inNestedFence) {
        nestedRawLines.push(nextLine);
        const closeRe = new RegExp(`^\\s*${nestedFenceChar}{${nestedFenceLen},}\\s*$`);
        if (closeRe.test(nextLine)) {
          inNestedFence = false;
        }
        i += 1;
        continue;
      }

      if (nextLine.trim().length === 0) {
        const lookahead = lines[i + 1];
        if (lookahead === undefined) {
          i += 1;
          break;
        }
        const lookIndent = /^(\s*)/.exec(lookahead)?.[1]?.length ?? 0;
        const lookItem = matchListLine(lookahead);
        if (lookItem && lookItem.indent === baseIndent && lookItem.ordered === ordered) {
          i += 1;
          break;
        }
        if (lookIndent > baseIndent) {
          collectingNested = true;
          nestedRawLines.push('');
          i += 1;
          continue;
        }
        i += 1;
        break;
      }

      const nextIndent = /^(\s*)/.exec(nextLine)?.[1]?.length ?? 0;
      const nextItem = matchListLine(nextLine);
      if (nextItem && nextItem.indent === baseIndent && nextItem.ordered === ordered) {
        break;
      }
      if (nextIndent <= baseIndent) {
        break;
      }

      const trimmedNext = nextLine.trimStart();
      const fenceOpen = /^(`{3,}|~{3,})/.exec(trimmedNext);
      const isNestedBlockTrigger =
        fenceOpen !== null ||
        nextItem !== null ||
        /^!\[[^\]]*\]\([^)\s]+(?:\s+"[^"]*")?\)\s*$/.test(trimmedNext) ||
        trimmedNext.startsWith('>') ||
        /^:::[a-zA-Z]/.test(trimmedNext);

      if (isNestedBlockTrigger || collectingNested) {
        collectingNested = true;
        nestedRawLines.push(nextLine);
        if (fenceOpen && fenceOpen[1]) {
          inNestedFence = true;
          nestedFenceChar = fenceOpen[1][0] ?? '`';
          nestedFenceLen = fenceOpen[1].length;
        }
        i += 1;
        continue;
      }

      inlineLines.push(trimmedNext);
      i += 1;
    }

    items.push(parseInlineText(inlineLines.join(' ').trim(), state.resolveHref));

    const nonEmptyNested = nestedRawLines.filter((l) => l.trim().length > 0);
    if (nonEmptyNested.length > 0) {
      let minIndent = Number.POSITIVE_INFINITY;
      for (const nl of nonEmptyNested) {
        const ind = /^(\s*)/.exec(nl)?.[1]?.length ?? 0;
        if (ind < minIndent) {
          minIndent = ind;
        }
      }
      const dedented = dedentLines(nestedRawLines, Number.isFinite(minIndent) ? minIndent : 0);
      const nestedBlocks = parseBlocks({
        lines: dedented,
        state: { ...state, isTopLevel: false },
      });
      if (nestedBlocks.length > 0) {
        nested.push({ item: itemIndex, blocks: nestedBlocks });
      }
    }
  }

  const block: Extract<Block, { kind: 'list' }> = {
    kind: 'list',
    ordered,
    items,
  };
  if (ordered && startNumber !== 1) {
    block.start = startNumber;
  }
  if (nested.length > 0) {
    block.nested = nested;
  }

  return { block, nextIndex: i };
}

function parseBlocks(options: { lines: readonly string[]; state: ParseState }): Block[] {
  const { lines, state } = options;
  const blocks: Block[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';

    if (line.trim().length === 0) {
      i += 1;
      continue;
    }

    // 1. Fenced code block
    const fenceOpen = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (fenceOpen && fenceOpen[1]) {
      const fenceChar = fenceOpen[1][0] ?? '`';
      const fenceLen = fenceOpen[1].length;
      const info = parseFenceInfo(fenceOpen[2] ?? '');
      const closeRe = new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`);
      const codeLines: string[] = [];

      i += 1;
      while (i < lines.length) {
        const cur = lines[i] ?? '';
        if (closeRe.test(cur)) {
          i += 1;
          break;
        }
        codeLines.push(cur);
        i += 1;
      }

      const codeText = codeLines.join('\n');
      const codeBlock: Extract<Block, { kind: 'code' }> = {
        kind: 'code',
        text: codeText,
      };
      if (info.lang) {
        codeBlock.lang = info.lang;
      }
      if (info.name) {
        codeBlock.name = info.name;
      }
      if (state.highlight) {
        codeBlock.lines = highlightCode({ code: codeText, lang: info.lang });
      }
      blocks.push(codeBlock);
      continue;
    }

    // 2. Fenced directive callout (:::note / :::tip / :::warning / :::danger / custom)
    const dirOpen = /^\s*:::([a-zA-Z][a-zA-Z0-9_-]*)(?:\[([^\]]+)\])?(?:\{([^}]+)\})?(?:\s+(.+))?$/.exec(
      line,
    );
    if (dirOpen && dirOpen[1]) {
      const meta = defaultCalloutMeta(dirOpen[1]);
      if (dirOpen[2]) {
        meta.label = dirOpen[2].trim();
      }
      if (dirOpen[3]) {
        parseBraceDirectiveOptions(dirOpen[3], meta);
      }
      if (dirOpen[4] && !meta.label) {
        meta.label = dirOpen[4].trim();
      }

      const innerLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const cur = lines[i] ?? '';
        if (/^\s*:::\s*$/.test(cur)) {
          i += 1;
          break;
        }
        innerLines.push(cur);
        i += 1;
      }

      const innerBlocks = parseBlocks({
        lines: innerLines,
        state: { ...state, isTopLevel: false },
      });

      const calloutBlock: Extract<Block, { kind: 'callout' }> = {
        kind: 'callout',
        calloutKind: meta.calloutKind,
        blocks: innerBlocks,
      };
      if (meta.tone) {
        calloutBlock.tone = meta.tone;
      }
      if (meta.label) {
        calloutBlock.label = meta.label;
      }
      if (meta.icon) {
        calloutBlock.icon = meta.icon;
      }
      blocks.push(calloutBlock);
      continue;
    }

    // 3. Heading
    const headingMatch = /^(#{1,6})\s+(.+?)(?:\s+#+\s*)?$/.exec(line);
    if (headingMatch && headingMatch[1] && headingMatch[2]) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      let rawHeading = headingMatch[2].trim();
      let customId: string | undefined;

      const customIdMatch = /\s+\{#([a-zA-Z0-9_-]+)\}\s*$/.exec(rawHeading);
      if (customIdMatch && customIdMatch[1]) {
        customId = customIdMatch[1];
        rawHeading = rawHeading.slice(0, customIdMatch.index).trim();
      }

      const spans = parseInlineText(rawHeading, state.resolveHref);
      const text = spansText(spans);
      const baseSlug = customId ?? slugify(text);
      const id = allocateAnchorId(baseSlug, state);

      state.anchors.push(id);
      if (level === 2 || level === 3) {
        state.toc.push({ id, text, depth: level });
      }
      if (level === 1 && state.isTopLevel && state.firstH1 === undefined) {
        state.firstH1 = text;
      }

      blocks.push({ kind: 'heading', level, text, id, spans });
      i += 1;
      continue;
    }

    // 4. Horizontal rule
    if (isHorizontalRule(line)) {
      blocks.push({ kind: 'hr' });
      i += 1;
      continue;
    }

    // 5. Blockquote / GitHub-style callout
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i] ?? '')) {
        quoteLines.push((lines[i] ?? '').replace(/^\s*>\s?/, ''));
        i += 1;
      }

      const firstQuoteLine = quoteLines[0]?.trim() ?? '';
      const calloutHeader = /^\[!([A-Za-z0-9_-]+)(?:\|([^\]]+))?\]\s*(.*)$/.exec(firstQuoteLine);
      if (calloutHeader && calloutHeader[1]) {
        const meta = defaultCalloutMeta(calloutHeader[1]);
        if (calloutHeader[2]) {
          parsePipeCalloutOptions(calloutHeader[2], meta);
        }
        const bodyLines = quoteLines.slice(1);
        const trailing = calloutHeader[3]?.trim() ?? '';
        if (trailing.length > 0) {
          bodyLines.unshift(trailing);
        }

        const innerBlocks = parseBlocks({
          lines: bodyLines,
          state: { ...state, isTopLevel: false },
        });
        const calloutBlock: Extract<Block, { kind: 'callout' }> = {
          kind: 'callout',
          calloutKind: meta.calloutKind,
          blocks: innerBlocks,
        };
        if (meta.tone) {
          calloutBlock.tone = meta.tone;
        }
        if (meta.label) {
          calloutBlock.label = meta.label;
        }
        if (meta.icon) {
          calloutBlock.icon = meta.icon;
        }
        blocks.push(calloutBlock);
        continue;
      }

      const quoteText = quoteLines.join(' ').replace(/\s+/g, ' ').trim();
      blocks.push({ kind: 'quote', spans: parseInlineText(quoteText, state.resolveHref) });
      continue;
    }

    // 6. Standalone image
    const imgMatch = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/.exec(line.trim());
    if (imgMatch && imgMatch[1] !== undefined && imgMatch[2]) {
      blocks.push({
        kind: 'image',
        alt: imgMatch[1],
        src: state.resolveImageSrc(imgMatch[2]),
      });
      i += 1;
      continue;
    }

    // 7. GFM pipe table
    const nextLine = lines[i + 1];
    if (line.includes('|') && nextLine !== undefined && isTableSeparatorLine(nextLine)) {
      const head = splitTableRow(line).map((cell) => parseInlineText(cell, state.resolveHref));
      const rows: Inline[][][] = [];
      i += 2;

      while (i < lines.length) {
        const rowLine = lines[i] ?? '';
        if (rowLine.trim().length === 0 || !rowLine.includes('|')) {
          break;
        }
        const rawCells = splitTableRow(rowLine);
        const parsedRow = head.map((_, colIdx) =>
          parseInlineText(rawCells[colIdx] ?? '', state.resolveHref),
        );
        rows.push(parsedRow);
        i += 1;
      }

      blocks.push({ kind: 'table', head, rows });
      continue;
    }

    // 8. List
    if (matchListLine(line) !== null) {
      const parsedList = parseListBlock({ lines, startIndex: i, state });
      blocks.push(parsedList.block);
      i = parsedList.nextIndex;
      continue;
    }

    // 9. Raw HTML block (drop and record!)
    if (isRawHtmlStart(line)) {
      const htmlLines: string[] = [line];
      const isComment = line.trimStart().startsWith('<!--');
      i += 1;

      if (isComment && !line.includes('-->')) {
        while (i < lines.length) {
          const cur = lines[i] ?? '';
          htmlLines.push(cur);
          i += 1;
          if (cur.includes('-->')) {
            break;
          }
        }
      }

      if (!isComment) {
        while (i < lines.length) {
          const cur = lines[i] ?? '';
          if (cur.trim().length === 0) {
            break;
          }
          htmlLines.push(cur);
          i += 1;
        }
      }

      state.dropped.push(htmlLines.join('\n').trim());
      continue;
    }

    // 10. Paragraph
    const paraLines: string[] = [line];
    i += 1;
    while (i < lines.length && !isBlockStart(lines, i)) {
      paraLines.push(lines[i] ?? '');
      i += 1;
    }

    const joined = paraLines.join('\n').trim();
    const spans = parseInlineText(joined.replace(/(?<! {2}|\\)\n/g, ' '), state.resolveHref);
    blocks.push({ kind: 'paragraph', spans });

    if (state.isTopLevel && state.firstParagraph === undefined) {
      const plain = spansText(spans).trim();
      if (plain.length > 0) {
        state.firstParagraph = plain;
      }
    }
  }

  return blocks;
}

export interface ParseMarkdownOptions {
  markdown: string;
  base?: LinkBase;
  highlight?: boolean;
}

export function parseMarkdown(options: ParseMarkdownOptions): ParsedDoc {
  const normalized = options.markdown.replace(/\r\n/g, '\n');
  const rawLines = normalized.split('\n');
  const { frontmatter, bodyLines } = extractFrontmatter(rawLines);

  const state: ParseState = {
    resolveHref: createHrefResolver(options.base),
    resolveImageSrc: createImageSrcResolver(options.base),
    highlight: options.highlight !== false,
    slugCounts: new Map<string, number>(),
    usedAnchors: new Set<string>(),
    toc: [],
    anchors: [],
    dropped: [],
    isTopLevel: true,
  };

  const blocks = parseBlocks({ lines: bodyLines, state });

  const title = frontmatter['title'] ?? state.firstH1 ?? '';
  const description = frontmatter['description'] ?? state.firstParagraph;

  const doc: ParsedDoc = {
    title,
    frontmatter,
    blocks,
    toc: state.toc,
    anchors: state.anchors,
    dropped: state.dropped,
    rawMarkdown: options.markdown,
  };
  if (description !== undefined && description.length > 0) {
    doc.description = description;
  }

  return doc;
}
