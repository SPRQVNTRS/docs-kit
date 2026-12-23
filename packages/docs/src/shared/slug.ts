import type { Block, Inline } from './types.js';

const MAX_INLINE_DEPTH = 8;

export function slugify(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/`/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/[\s-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function spansText(spans: readonly Inline[]): string {
  const parts: string[] = [];

  for (const span of spans) {
    switch (span.kind) {
      case 'text':
        parts.push(span.text);
        break;
      case 'code':
        parts.push(span.text);
        break;
      case 'strong':
        parts.push(spansText(span.spans));
        break;
      case 'em':
        parts.push(spansText(span.spans));
        break;
      case 'link':
        parts.push(spansText(span.spans));
        break;
      case 'break':
        parts.push(' ');
        break;
    }
  }

  return parts.join('');
}

export function blocksText(blocks: readonly Block[]): string {
  const parts: string[] = [];

  for (const block of blocks) {
    switch (block.kind) {
      case 'heading': {
        const headingText = block.text.length > 0 ? block.text : spansText(block.spans);
        if (headingText.length > 0) {
          parts.push(headingText);
        }
        break;
      }
      case 'paragraph': {
        const text = spansText(block.spans).trim();
        if (text.length > 0) {
          parts.push(text);
        }
        break;
      }
      case 'quote': {
        const text = spansText(block.spans).trim();
        if (text.length > 0) {
          parts.push(text);
        }
        break;
      }
      case 'code': {
        const text = block.text.trim();
        if (text.length > 0) {
          parts.push(text);
        }
        break;
      }
      case 'image': {
        const alt = block.alt.trim();
        if (alt.length > 0) {
          parts.push(alt);
        }
        break;
      }
      case 'hr':
        break;
      case 'callout': {
        if (block.label && block.label.trim().length > 0) {
          parts.push(block.label.trim());
        }
        const inner = blocksText(block.blocks);
        if (inner.length > 0) {
          parts.push(inner);
        }
        break;
      }
      case 'list': {
        const nestedByItem = new Map<number, Block[]>();
        for (const entry of block.nested ?? []) {
          const existing = nestedByItem.get(entry.item);
          if (existing) {
            existing.push(...entry.blocks);
            continue;
          }
          nestedByItem.set(entry.item, [...entry.blocks]);
        }

        for (let idx = 0; idx < block.items.length; idx += 1) {
          const itemSpans = block.items[idx];
          if (itemSpans) {
            const itemText = spansText(itemSpans).trim();
            if (itemText.length > 0) {
              parts.push(itemText);
            }
          }
          const nestedBlocks = nestedByItem.get(idx);
          if (nestedBlocks) {
            const nestedText = blocksText(nestedBlocks);
            if (nestedText.length > 0) {
              parts.push(nestedText);
            }
          }
        }
        break;
      }
      case 'table': {
        for (const cell of block.head) {
          const text = spansText(cell).trim();
          if (text.length > 0) {
            parts.push(text);
          }
        }
        for (const row of block.rows) {
          for (const cell of row) {
            const text = spansText(cell).trim();
            if (text.length > 0) {
              parts.push(text);
            }
          }
        }
        break;
      }
    }
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function pushText(out: Inline[], value: string): void {
  if (value.length === 0) {
    return;
  }
  const prev = out[out.length - 1];
  if (prev && prev.kind === 'text') {
    prev.text += value;
    return;
  }
  out.push({ kind: 'text', text: value });
}

interface LinkMatchResult {
  label: string;
  href: string;
  endIndex: number;
}

function matchLinkAt(text: string, start: number): LinkMatchResult | null {
  if (text[start] !== '[') {
    return null;
  }

  let depth = 0;
  let inCode = false;
  let labelEnd = -1;

  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\\' && !inCode) {
      i += 1;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      continue;
    }
    if (ch === '[') {
      depth += 1;
      continue;
    }
    if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        labelEnd = i;
        break;
      }
    }
  }

  if (labelEnd === -1 || text[labelEnd + 1] !== '(') {
    return null;
  }

  let parenDepth = 0;
  let hrefEnd = -1;
  for (let i = labelEnd + 1; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '(') {
      parenDepth += 1;
      continue;
    }
    if (ch === ')') {
      parenDepth -= 1;
      if (parenDepth === 0) {
        hrefEnd = i;
        break;
      }
    }
  }

  if (hrefEnd === -1) {
    return null;
  }

  const label = text.slice(start + 1, labelEnd);
  const rawDest = text.slice(labelEnd + 2, hrefEnd).trim();
  const titleSplit = /^(\S+)(?:\s+["'][^"']*["'])?$/.exec(rawDest);
  const rawHref = titleSplit?.[1] ?? rawDest;
  const href = rawHref.startsWith('<') && rawHref.endsWith('>') ? rawHref.slice(1, -1) : rawHref;

  return { label, href, endIndex: hrefEnd + 1 };
}

interface CodeMatchResult {
  code: string;
  endIndex: number;
}

function matchCodeAt(text: string, start: number): CodeMatchResult | null {
  if (text[start] !== '`') {
    return null;
  }

  let ticks = 0;
  while (text[start + ticks] === '`') {
    ticks += 1;
  }

  const fence = '`'.repeat(ticks);
  const closeIndex = text.indexOf(fence, start + ticks);
  if (closeIndex === -1) {
    return null;
  }

  let content = text.slice(start + ticks, closeIndex);
  if (content.length >= 2 && content.startsWith(' ') && content.endsWith(' ') && content.trim().length > 0) {
    content = content.slice(1, -1);
  }

  return { code: content, endIndex: closeIndex + ticks };
}

interface ParseInlineState {
  text: string;
  resolveHref?: (href: string) => string;
  depth: number;
}

function parseInlineInternal(state: ParseInlineState): Inline[] {
  const { text, resolveHref, depth } = state;
  if (text.length === 0) {
    return [];
  }
  if (depth >= MAX_INLINE_DEPTH) {
    return [{ kind: 'text', text }];
  }

  const out: Inline[] = [];
  // Fresh per-call regexes (never shared module-level /g state).
  const strongRe = /^\*\*([^\s*](?:[\s\S]*?[^\s*])?)\*\*/;
  const starEmRe = /^\*([^\s*](?:[\s\S]*?[^\s*])?)\*(?!\*)/;
  const underEmRe = /^_([^\s_](?:[\s\S]*?[^\s_])?)_(?![\w_])/;
  const hardBreakRe = /^(?: {2,}|\\)\n/;
  const escapeRe = /^\\([\\`*_[\]()])/;
  const wordOrUnderRe = /[\w_]/;

  let index = 0;
  while (index < text.length) {
    const rest = text.slice(index);

    const breakMatch = hardBreakRe.exec(rest);
    if (breakMatch) {
      out.push({ kind: 'break' });
      index += breakMatch[0].length;
      continue;
    }

    const escapeMatch = escapeRe.exec(rest);
    if (escapeMatch && escapeMatch[1]) {
      pushText(out, escapeMatch[1]);
      index += escapeMatch[0].length;
      continue;
    }

    if (text[index] === '`') {
      const codeMatch = matchCodeAt(text, index);
      if (codeMatch) {
        out.push({ kind: 'code', text: codeMatch.code });
        index = codeMatch.endIndex;
        continue;
      }
      pushText(out, '`');
      index += 1;
      continue;
    }

    if (text[index] === '[') {
      const linkMatch = matchLinkAt(text, index);
      if (linkMatch) {
        const resolved = resolveHref ? resolveHref(linkMatch.href) : linkMatch.href;
        const innerSpans = parseInlineInternal({
          text: linkMatch.label,
          resolveHref,
          depth: depth + 1,
        });
        out.push({ kind: 'link', spans: innerSpans, href: resolved });
        index = linkMatch.endIndex;
        continue;
      }
      pushText(out, '[');
      index += 1;
      continue;
    }

    if (text[index] === '*' && text[index + 1] === '*') {
      const strongMatch = strongRe.exec(rest);
      if (strongMatch && strongMatch[1] !== undefined) {
        const innerSpans = parseInlineInternal({
          text: strongMatch[1],
          resolveHref,
          depth: depth + 1,
        });
        out.push({ kind: 'strong', spans: innerSpans });
        index += strongMatch[0].length;
        continue;
      }
      pushText(out, '**');
      index += 2;
      continue;
    }

    if (text[index] === '*') {
      const emMatch = starEmRe.exec(rest);
      if (emMatch && emMatch[1] !== undefined) {
        const innerSpans = parseInlineInternal({
          text: emMatch[1],
          resolveHref,
          depth: depth + 1,
        });
        out.push({ kind: 'em', spans: innerSpans });
        index += emMatch[0].length;
        continue;
      }
      pushText(out, '*');
      index += 1;
      continue;
    }

    if (text[index] === '_') {
      const prevChar = index > 0 ? text[index - 1] : '';
      const prevBlocked = prevChar !== undefined && prevChar.length > 0 && wordOrUnderRe.test(prevChar);
      if (!prevBlocked) {
        const underMatch = underEmRe.exec(rest);
        if (underMatch && underMatch[1] !== undefined) {
          const innerSpans = parseInlineInternal({
            text: underMatch[1],
            resolveHref,
            depth: depth + 1,
          });
          out.push({ kind: 'em', spans: innerSpans });
          index += underMatch[0].length;
          continue;
        }
      }
      pushText(out, '_');
      index += 1;
      continue;
    }

    const nextSpecial = rest.slice(1).search(/[`[*_\\ \n]/);
    if (nextSpecial === -1) {
      pushText(out, rest);
      break;
    }
    pushText(out, rest.slice(0, nextSpecial + 1));
    index += nextSpecial + 1;
  }

  return out;
}

export function parseInlineText(
  text: string,
  resolveHref?: (href: string) => string,
): Inline[] {
  return parseInlineInternal({ text, resolveHref, depth: 0 });
}
