import type {
  Block,
  ContentGateResult,
  ContentGateViolation,
  DocPageRecord,
  Inline,
  LinkCheckResult,
  LinkCheckViolation,
  MotionLoopCheckResult,
  MotionLoopViolation,
  RefPageData,
} from '../shared/types.js';
import { refPageAnchors } from './reference.js';

function normalizeRoute(route: string): string {
  const withoutHash = route.split('#')[0] ?? '';
  const withoutQuery = withoutHash.split('?')[0] ?? '';
  const trimmed = withoutQuery.trim();

  if (trimmed.length === 0 || trimmed === '/') {
    return '/';
  }

  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const withoutTrailing = withSlash.replace(/\/+$/, '');
  return withoutTrailing.length === 0 ? '/' : withoutTrailing;
}

function resolveRelativeRoute(options: { baseRoute: string; relativePath: string }): string {
  const baseParts = options.baseRoute.split('/').filter((seg) => seg.length > 0);
  // Pop the last segment (current page) unless baseRoute is root.
  if (baseParts.length > 0) {
    baseParts.pop();
  }

  for (const seg of options.relativePath.split('/')) {
    if (seg === '' || seg === '.') {
      continue;
    }
    if (seg === '..') {
      baseParts.pop();
      continue;
    }
    baseParts.push(seg);
  }

  return baseParts.length === 0 ? '/' : `/${baseParts.join('/')}`;
}

function collectSpanLinks(spans: readonly Inline[], out: string[]): void {
  for (const span of spans) {
    switch (span.kind) {
      case 'link':
        out.push(span.href);
        collectSpanLinks(span.spans, out);
        break;
      case 'strong':
      case 'em':
        collectSpanLinks(span.spans, out);
        break;
      case 'text':
      case 'code':
      case 'break':
        break;
    }
  }
}

function collectBlockLinks(blocks: readonly Block[], out: string[]): void {
  for (const block of blocks) {
    switch (block.kind) {
      case 'heading':
      case 'paragraph':
      case 'quote':
        collectSpanLinks(block.spans, out);
        break;
      case 'list':
        for (const item of block.items) {
          collectSpanLinks(item, out);
        }
        for (const nested of block.nested ?? []) {
          collectBlockLinks(nested.blocks, out);
        }
        break;
      case 'callout':
        collectBlockLinks(block.blocks, out);
        break;
      case 'table':
        for (const cell of block.head) {
          collectSpanLinks(cell, out);
        }
        for (const row of block.rows) {
          for (const cell of row) {
            collectSpanLinks(cell, out);
          }
        }
        break;
      case 'code':
      case 'image':
      case 'hr':
        break;
    }
  }
}

function isExternalHref(href: string): boolean {
  return /^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(href);
}

function safeDecodeAnchor(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export interface CheckLinksOptions {
  pages: readonly DocPageRecord[];
  references?: readonly RefPageData[];
  extraRoutes?: readonly string[];
  extraAnchors?: Record<string, readonly string[]>;
  extraLinks?: readonly { source: string; href: string }[];
}

export function checkLinks(options: CheckLinksOptions): LinkCheckResult {
  const anchorsByRoute = new Map<string, Set<string>>();

  const ensureRoute = (route: string): Set<string> => {
    const norm = normalizeRoute(route);
    const existing = anchorsByRoute.get(norm);
    if (existing) {
      return existing;
    }
    const created = new Set<string>();
    anchorsByRoute.set(norm, created);
    return created;
  };

  for (const page of options.pages) {
    const set = ensureRoute(page.route);
    for (const anchor of page.anchors) {
      set.add(anchor);
    }
  }

  for (const ref of options.references ?? []) {
    const refRoute = normalizeRoute(`/${ref.slug.replace(/^\/+/, '')}`);
    const set = ensureRoute(refRoute);
    for (const anchor of refPageAnchors(ref)) {
      set.add(anchor);
    }
  }

  for (const route of options.extraRoutes ?? []) {
    ensureRoute(route);
  }

  for (const [route, anchors] of Object.entries(options.extraAnchors ?? {})) {
    const set = ensureRoute(route);
    for (const anchor of anchors) {
      set.add(anchor);
    }
  }

  const collected: { source: string; sourceRoute: string; href: string }[] = [];

  for (const page of options.pages) {
    const hrefs: string[] = [];
    collectBlockLinks(page.blocks, hrefs);
    const sourceRoute = normalizeRoute(page.route);
    for (const href of hrefs) {
      collected.push({ source: page.route, sourceRoute, href });
    }
  }

  for (const ref of options.references ?? []) {
    const refRoute = normalizeRoute(`/${ref.slug.replace(/^\/+/, '')}`);
    for (const item of ref.items) {
      for (const href of item.seeAlso ?? []) {
        collected.push({
          source: `${refRoute}#${item.id}`,
          sourceRoute: refRoute,
          href,
        });
      }
    }
  }

  for (const extra of options.extraLinks ?? []) {
    const sourceRoute = normalizeRoute(extra.source);
    collected.push({
      source: extra.source,
      sourceRoute,
      href: extra.href,
    });
  }

  const violations: LinkCheckViolation[] = [];
  let checkedCount = 0;

  for (const entry of collected) {
    const trimmed = entry.href.trim();
    if (trimmed.length === 0 || isExternalHref(trimmed)) {
      continue;
    }

    checkedCount += 1;

    const hashIdx = trimmed.indexOf('#');
    const rawPathWithQuery = hashIdx === -1 ? trimmed : trimmed.slice(0, hashIdx);
    const rawHash = hashIdx === -1 ? undefined : trimmed.slice(hashIdx + 1);
    const rawPath = (rawPathWithQuery.split('?')[0] ?? '').trim();

    let targetRoute = entry.sourceRoute;
    if (rawPath.length > 0) {
      targetRoute = rawPath.startsWith('/')
        ? normalizeRoute(rawPath)
        : normalizeRoute(
            resolveRelativeRoute({ baseRoute: entry.sourceRoute, relativePath: rawPath }),
          );
    }

    const targetAnchors = anchorsByRoute.get(targetRoute);
    if (!targetAnchors) {
      violations.push({
        source: entry.source,
        href: entry.href,
        reason: 'broken-route',
      });
      continue;
    }

    if (rawHash !== undefined && rawHash.length > 0) {
      const decoded = safeDecodeAnchor(rawHash);
      if (!targetAnchors.has(rawHash) && !targetAnchors.has(decoded)) {
        violations.push({
          source: entry.source,
          href: entry.href,
          reason: 'broken-anchor',
        });
      }
    }
  }

  return {
    ok: violations.length === 0,
    checkedCount,
    violations,
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface CheckContentGatesOptions {
  files: readonly { source: string; text: string }[];
  bannedWords?: readonly string[];
  forbidEmDash?: boolean;
  forbidPrivateHosts?: readonly RegExp[];
}

export function checkContentGates(options: CheckContentGatesOptions): ContentGateResult {
  const violations: ContentGateViolation[] = [];

  const bannedMatchers: { word: string; pattern: string; flags: string }[] = [];
  for (const rawWord of options.bannedWords ?? []) {
    const word = rawWord.trim();
    if (word.length === 0) {
      continue;
    }
    const escaped = escapeRegExp(word);
    const usesWordBounds = /^[a-zA-Z0-9_]+$/.test(word);
    bannedMatchers.push({
      word,
      pattern: usesWordBounds ? `\\b${escaped}\\b` : escaped,
      flags: 'gi',
    });
  }

  const hostMatchers: { source: string; flags: string }[] = [];
  for (const regex of options.forbidPrivateHosts ?? []) {
    const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
    hostMatchers.push({ source: regex.source, flags });
  }

  for (const file of options.files) {
    const lines = file.text.replace(/\r\n/g, '\n').split('\n');

    for (let idx = 0; idx < lines.length; idx += 1) {
      const line = lines[idx] ?? '';
      const lineNumber = idx + 1;

      for (const banned of bannedMatchers) {
        const re = new RegExp(banned.pattern, banned.flags);
        let match = re.exec(line);
        while (match !== null) {
          violations.push({
            source: file.source,
            rule: 'banned-word',
            match: match[0],
            line: lineNumber,
          });
          if (match[0].length === 0) {
            re.lastIndex += 1;
          }
          match = re.exec(line);
        }
      }

      if (options.forbidEmDash && line.includes('\u2014')) {
        violations.push({
          source: file.source,
          rule: 'em-dash',
          match: '\u2014',
          line: lineNumber,
        });
      }

      for (const host of hostMatchers) {
        const re = new RegExp(host.source, host.flags);
        let match = re.exec(line);
        while (match !== null) {
          violations.push({
            source: file.source,
            rule: 'private-host',
            match: match[0],
            line: lineNumber,
          });
          if (match[0].length === 0) {
            re.lastIndex += 1;
          }
          match = re.exec(line);
        }
      }
    }
  }

  return {
    ok: violations.length === 0,
    violations,
  };
}

interface ParsedCssDeclaration {
  prop: string;
  value: string;
  raw: string;
  startOffset: number;
}

function lineNumberAtOffset(source: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < source.length; i += 1) {
    if (source[i] === '\n') {
      line += 1;
    }
  }
  return line;
}

function splitCssTopLevelCommas(value: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;

  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === '(') {
      depth += 1;
      current += ch;
      continue;
    }
    if (ch === ')' && depth > 0) {
      depth -= 1;
      current += ch;
      continue;
    }
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch ?? '';
  }

  parts.push(current.trim());
  return parts;
}

function parseDeclarationSegment(options: {
  source: string;
  start: number;
  end: number;
}): ParsedCssDeclaration | null {
  const segment = options.source.slice(options.start, options.end);
  const leadingWs = /^\s*/.exec(segment)?.[0]?.length ?? 0;
  const trimmed = segment.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const colonIdx = trimmed.indexOf(':');
  if (colonIdx === -1) {
    return null;
  }

  const prop = trimmed.slice(0, colonIdx).trim().toLowerCase();
  const value = trimmed.slice(colonIdx + 1).trim();
  if (prop.length === 0 || value.length === 0) {
    return null;
  }

  return {
    prop,
    value,
    raw: trimmed,
    startOffset: options.start + leadingWs,
  };
}

function validateMotionBlock(options: {
  declarations: readonly ParsedCssDeclaration[];
  source: string;
  violations: MotionLoopViolation[];
}): void {
  const playVarRe = /var\(\s*--dk-play\b/;
  const infiniteRe = /\binfinite\b/i;

  const hasBlockPlayState = options.declarations.some(
    (decl) => decl.prop === 'animation-play-state' && playVarRe.test(decl.value),
  );

  for (const decl of options.declarations) {
    if (decl.prop === 'animation-iteration-count') {
      if (infiniteRe.test(decl.value) && !hasBlockPlayState && !playVarRe.test(decl.value)) {
        options.violations.push({
          line: lineNumberAtOffset(options.source, decl.startOffset),
          declaration: decl.raw,
        });
      }
      continue;
    }

    if (decl.prop === 'animation') {
      const layers = splitCssTopLevelCommas(decl.value);
      const hasUncontrolledLoop = layers.some(
        (layer) => infiniteRe.test(layer) && !playVarRe.test(layer) && !hasBlockPlayState,
      );
      if (hasUncontrolledLoop) {
        options.violations.push({
          line: lineNumberAtOffset(options.source, decl.startOffset),
          declaration: decl.raw,
        });
      }
    }
  }
}

export function checkMotionLoops(css: string): MotionLoopCheckResult {
  // Replace comments with spaces while keeping newlines so 1-based line numbers remain exact.
  const cleaned = css
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '));

  const violations: MotionLoopViolation[] = [];
  const stack: ParsedCssDeclaration[][] = [[]];
  let chunkStart = 0;
  let inSingle = false;
  let inDouble = false;
  let parenDepth = 0;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch === '\\' && (inSingle || inDouble)) {
      i += 1;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      continue;
    }
    if (inSingle || inDouble) {
      continue;
    }
    if (ch === '(') {
      parenDepth += 1;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth -= 1;
      continue;
    }
    if (parenDepth > 0) {
      continue;
    }

    if (ch === ';') {
      const decl = parseDeclarationSegment({ source: cleaned, start: chunkStart, end: i });
      const top = stack[stack.length - 1];
      if (decl && top) {
        top.push(decl);
      }
      chunkStart = i + 1;
      continue;
    }

    if (ch === '{') {
      stack.push([]);
      chunkStart = i + 1;
      continue;
    }

    if (ch === '}') {
      const decl = parseDeclarationSegment({ source: cleaned, start: chunkStart, end: i });
      const top = stack[stack.length - 1];
      if (decl && top) {
        top.push(decl);
      }
      const popped = stack.pop();
      if (popped) {
        validateMotionBlock({ declarations: popped, source: cleaned, violations });
      }
      chunkStart = i + 1;
    }
  }

  for (const remaining of stack) {
    validateMotionBlock({ declarations: remaining, source: cleaned, violations });
  }

  const ordered = violations.toSorted((a, b) => a.line - b.line);

  return {
    ok: ordered.length === 0,
    violations: ordered,
  };
}
