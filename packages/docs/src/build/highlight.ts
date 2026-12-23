import type { CodeLine, CodeToken, CodeTokenKind } from '../shared/types.js';

const SHELL_KEYWORDS = new Set([
  'if',
  'then',
  'else',
  'elif',
  'fi',
  'for',
  'in',
  'do',
  'done',
  'while',
  'until',
  'case',
  'esac',
  'export',
  'local',
  'readonly',
  'unset',
  'return',
  'exit',
  'sudo',
  'env',
]);

const SQL_KEYWORDS = new Set([
  'select',
  'from',
  'where',
  'create',
  'view',
  'table',
  'join',
  'left',
  'right',
  'inner',
  'outer',
  'cross',
  'on',
  'as',
  'and',
  'or',
  'not',
  'null',
  'is',
  'in',
  'exists',
  'order',
  'by',
  'group',
  'having',
  'limit',
  'offset',
  'insert',
  'into',
  'values',
  'update',
  'set',
  'delete',
  'with',
  'union',
  'all',
  'distinct',
  'case',
  'when',
  'then',
  'else',
  'end',
  'primary',
  'key',
  'foreign',
  'references',
  'index',
  'unique',
  'default',
  'check',
  'constraint',
  'drop',
  'alter',
  'add',
  'column',
  'if',
  'asc',
  'desc',
  'true',
  'false',
  'varchar',
  'bigint',
  'timestamp',
  'timestamptz',
  'boolean',
  'text',
  'int',
  'integer',
  'jsonb',
  'json',
  'uuid',
  'numeric',
  'serial',
  'returning',
]);

const NIX_KEYWORDS = new Set([
  'let',
  'in',
  'with',
  'inherit',
  'rec',
  'if',
  'then',
  'else',
  'import',
  'true',
  'false',
  'null',
  'or',
  'assert',
]);

function pushToken(options: {
  tokens: CodeToken[];
  kind: CodeTokenKind;
  text: string;
}): void {
  const { tokens, kind, text } = options;
  if (text.length === 0) {
    return;
  }
  const prev = tokens[tokens.length - 1];
  if (prev && prev.kind === kind) {
    prev.text += text;
    return;
  }
  tokens.push({ kind, text });
}

function pushWithPlaceholders(options: {
  tokens: CodeToken[];
  baseKind: CodeTokenKind;
  text: string;
}): void {
  const { tokens, baseKind, text } = options;
  const placeholderRe =
    /<[a-zA-Z][a-zA-Z0-9_.-]*>|(?:https?:\/\/)?(?:[a-zA-Z0-9-]+\.)+example\.(?:internal|com)(?::\d+)?/g;

  let cursor = 0;
  let match = placeholderRe.exec(text);
  while (match !== null) {
    if (match.index > cursor) {
      pushToken({ tokens, kind: baseKind, text: text.slice(cursor, match.index) });
    }
    pushToken({ tokens, kind: 'ph', text: match[0] });
    cursor = match.index + match[0].length;
    match = placeholderRe.exec(text);
  }

  if (cursor < text.length) {
    pushToken({ tokens, kind: baseKind, text: text.slice(cursor) });
  }
}

function findClosingQuote(options: {
  line: string;
  start: number;
  quote: string;
  allowEscape: boolean;
}): number {
  const { line, start, quote, allowEscape } = options;
  for (let i = start + 1; i < line.length; i += 1) {
    const ch = line[i];
    if (allowEscape && ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === quote) {
      return i;
    }
  }
  return -1;
}

function tokenizeCommentLine(line: string): CodeLine {
  const lead = /^\s*/.exec(line)?.[0] ?? '';
  const tokens: CodeToken[] = [];
  if (lead.length > 0) {
    pushToken({ tokens, kind: 'plain', text: lead });
  }
  pushToken({ tokens, kind: 'comment', text: line.slice(lead.length) });
  return { isNote: true, tokens };
}

function tokenizeShellContent(line: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  let index = 0;
  let expectCommand = true;

  const placeholderStartRe =
    /^(?:<[a-zA-Z][a-zA-Z0-9_.-]*>|(?:https?:\/\/)?(?:[a-zA-Z0-9-]+\.)+example\.(?:internal|com)(?::\d+)?)/;
  const envAssignRe = /^([A-Za-z_][A-Za-z0-9_]*)=/;
  const flagRe = /^(--[a-zA-Z0-9][a-zA-Z0-9_-]*|-[a-zA-Z0-9]+)/;
  const numberRe = /^\d+(?:\.\d+)?(?=$|[\s;,|&)=])/;
  const operatorRe = /^(?:\|\||&&|\||;)/;
  const wordRe = /^[^\s"'`|&;=<>#]+/;

  while (index < line.length) {
    const ch = line[index];
    if (ch === undefined) {
      break;
    }

    if (ch === ' ' || ch === '\t') {
      const ws = /^[ \t]+/.exec(line.slice(index))?.[0] ?? ch;
      pushToken({ tokens, kind: 'plain', text: ws });
      index += ws.length;
      continue;
    }

    const atWordBoundary = index === 0 || line[index - 1] === ' ' || line[index - 1] === '\t';

    if (ch === '#' && atWordBoundary) {
      pushToken({ tokens, kind: 'comment', text: line.slice(index) });
      break;
    }

    const rest = line.slice(index);

    const opMatch = operatorRe.exec(rest);
    if (opMatch) {
      pushToken({ tokens, kind: 'plain', text: opMatch[0] });
      index += opMatch[0].length;
      expectCommand = true;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const closeIdx = findClosingQuote({
        line,
        start: index,
        quote: ch,
        allowEscape: ch === '"',
      });
      if (closeIdx !== -1) {
        const quoted = line.slice(index, closeIdx + 1);
        pushWithPlaceholders({ tokens, baseKind: 'string', text: quoted });
        index = closeIdx + 1;
        expectCommand = false;
        continue;
      }
      pushToken({ tokens, kind: 'plain', text: ch });
      index += 1;
      continue;
    }

    const phMatch = placeholderStartRe.exec(rest);
    if (phMatch) {
      pushToken({ tokens, kind: 'ph', text: phMatch[0] });
      index += phMatch[0].length;
      expectCommand = false;
      continue;
    }

    if (atWordBoundary) {
      const envMatch = envAssignRe.exec(rest);
      if (envMatch && envMatch[1]) {
        pushToken({ tokens, kind: 'key', text: envMatch[1] });
        pushToken({ tokens, kind: 'plain', text: '=' });
        index += envMatch[0].length;

        const valStart = line[index];
        if (valStart === '"' || valStart === "'") {
          const closeIdx = findClosingQuote({
            line,
            start: index,
            quote: valStart,
            allowEscape: valStart === '"',
          });
          if (closeIdx !== -1) {
            pushWithPlaceholders({
              tokens,
              baseKind: 'string',
              text: line.slice(index, closeIdx + 1),
            });
            index = closeIdx + 1;
            continue;
          }
        }

        const valRest = line.slice(index);
        const valMatch = /^[^\s;|&]+/.exec(valRest);
        if (valMatch) {
          const valText = valMatch[0];
          const isNumeric = /^\d+(?:\.\d+)?$/.test(valText);
          if (isNumeric) {
            pushToken({ tokens, kind: 'number', text: valText });
          }
          if (!isNumeric) {
            pushWithPlaceholders({ tokens, baseKind: 'plain', text: valText });
          }
          index += valText.length;
        }
        continue;
      }

      const flagMatch = flagRe.exec(rest);
      if (flagMatch && flagMatch[1]) {
        pushToken({ tokens, kind: 'flag', text: flagMatch[1] });
        index += flagMatch[1].length;
        expectCommand = false;
        if (line[index] === '=') {
          pushToken({ tokens, kind: 'plain', text: '=' });
          index += 1;
        }
        continue;
      }
    }

    const numMatch = numberRe.exec(rest);
    if (numMatch && !expectCommand) {
      pushToken({ tokens, kind: 'number', text: numMatch[0] });
      index += numMatch[0].length;
      continue;
    }

    const wordMatch = wordRe.exec(rest);
    if (wordMatch) {
      const word = wordMatch[0];
      if (expectCommand && SHELL_KEYWORDS.has(word)) {
        pushToken({ tokens, kind: 'keyword', text: word });
        index += word.length;
        if (word === 'sudo' || word === 'env' || word === 'export') {
          expectCommand = true;
          continue;
        }
        expectCommand = false;
        continue;
      }

      if (expectCommand) {
        pushToken({ tokens, kind: 'command', text: word });
        index += word.length;
        expectCommand = false;
        continue;
      }

      pushWithPlaceholders({ tokens, baseKind: 'plain', text: word });
      index += word.length;
      continue;
    }

    pushToken({ tokens, kind: 'plain', text: ch });
    index += 1;
  }

  return tokens;
}

function tokenizeShellLine(line: string): CodeLine {
  if (/^\s*#/.test(line)) {
    return tokenizeCommentLine(line);
  }
  return { tokens: tokenizeShellContent(line) };
}

function tokenizeConsoleLine(line: string): CodeLine {
  if (/^\s*#/.test(line)) {
    return tokenizeCommentLine(line);
  }
  if (line.startsWith('$ ')) {
    const commandText = line.slice(2);
    return {
      prompt: '$',
      tokens: tokenizeShellContent(commandText),
    };
  }
  return {
    isOutput: true,
    tokens: line.length > 0 ? [{ kind: 'plain', text: line }] : [],
  };
}

function tokenizeValueFragment(options: {
  text: string;
  tokens: CodeToken[];
  commentChar: '#' | '--' | null;
  keywords: ReadonlySet<string>;
  allowSingleQuote: boolean;
}): void {
  const { text, tokens, commentChar, keywords, allowSingleQuote } = options;
  let index = 0;

  const placeholderStartRe =
    /^(?:<[a-zA-Z][a-zA-Z0-9_.-]*>|(?:https?:\/\/)?(?:[a-zA-Z0-9-]+\.)+example\.(?:internal|com)(?::\d+)?)/;
  const numberRe = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?=$|[\s,\]});])/;
  const identRe = /^[a-zA-Z_][a-zA-Z0-9_-]*/;

  while (index < text.length) {
    const ch = text[index];
    if (ch === undefined) {
      break;
    }

    if (commentChar === '#' && ch === '#') {
      pushToken({ tokens, kind: 'comment', text: text.slice(index) });
      break;
    }

    if (commentChar === '--' && ch === '-' && text[index + 1] === '-') {
      pushToken({ tokens, kind: 'comment', text: text.slice(index) });
      break;
    }

    if (ch === '"' || (allowSingleQuote && ch === "'")) {
      const closeIdx = findClosingQuote({
        line: text,
        start: index,
        quote: ch,
        allowEscape: ch === '"',
      });
      if (closeIdx !== -1) {
        const quoted = text.slice(index, closeIdx + 1);
        pushWithPlaceholders({ tokens, baseKind: 'string', text: quoted });
        index = closeIdx + 1;
        continue;
      }
      pushToken({ tokens, kind: 'plain', text: ch });
      index += 1;
      continue;
    }

    const rest = text.slice(index);

    const phMatch = placeholderStartRe.exec(rest);
    if (phMatch) {
      pushToken({ tokens, kind: 'ph', text: phMatch[0] });
      index += phMatch[0].length;
      continue;
    }

    const numMatch = numberRe.exec(rest);
    if (numMatch) {
      pushToken({ tokens, kind: 'number', text: numMatch[0] });
      index += numMatch[0].length;
      continue;
    }

    const identMatch = identRe.exec(rest);
    if (identMatch) {
      const word = identMatch[0];
      const kind: CodeTokenKind = keywords.has(word) ? 'keyword' : 'plain';
      pushToken({ tokens, kind, text: word });
      index += word.length;
      continue;
    }

    pushToken({ tokens, kind: 'plain', text: ch });
    index += 1;
  }
}

const TOML_KEYWORDS = new Set(['true', 'false']);

function tokenizeTomlLine(line: string): CodeLine {
  if (/^\s*#/.test(line)) {
    return tokenizeCommentLine(line);
  }

  const tokens: CodeToken[] = [];
  const sectionMatch = /^(\s*)(\[\[?[^\]]+\]\]?)(.*)$/.exec(line);
  if (sectionMatch && sectionMatch[1] !== undefined && sectionMatch[2]) {
    pushToken({ tokens, kind: 'plain', text: sectionMatch[1] });
    pushToken({ tokens, kind: 'keyword', text: sectionMatch[2] });
    const tail = sectionMatch[3] ?? '';
    if (tail.length > 0) {
      tokenizeValueFragment({
        text: tail,
        tokens,
        commentChar: '#',
        keywords: TOML_KEYWORDS,
        allowSingleQuote: true,
      });
    }
    return { tokens };
  }

  const kvMatch = /^(\s*)([A-Za-z0-9_.-]+|"[^"]+"|'[^']+')(\s*=\s*)(.*)$/.exec(line);
  if (kvMatch && kvMatch[1] !== undefined && kvMatch[2] && kvMatch[3]) {
    pushToken({ tokens, kind: 'plain', text: kvMatch[1] });
    pushToken({ tokens, kind: 'key', text: kvMatch[2] });
    pushToken({ tokens, kind: 'plain', text: kvMatch[3] });
    tokenizeValueFragment({
      text: kvMatch[4] ?? '',
      tokens,
      commentChar: '#',
      keywords: TOML_KEYWORDS,
      allowSingleQuote: true,
    });
    return { tokens };
  }

  tokenizeValueFragment({
    text: line,
    tokens,
    commentChar: '#',
    keywords: TOML_KEYWORDS,
    allowSingleQuote: true,
  });
  return { tokens };
}

const JSON_KEYWORDS = new Set(['true', 'false', 'null']);

function tokenizeJsonLine(line: string): CodeLine {
  if (/^\s*\/\//.test(line)) {
    return tokenizeCommentLine(line);
  }

  const tokens: CodeToken[] = [];
  const numberRe = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?=$|[\s,\]}])/;
  const identRe = /^[a-zA-Z]+/;

  let index = 0;
  while (index < line.length) {
    const ch = line[index];
    if (ch === undefined) {
      break;
    }

    if (ch === '"') {
      const closeIdx = findClosingQuote({
        line,
        start: index,
        quote: '"',
        allowEscape: true,
      });
      if (closeIdx !== -1) {
        const quoted = line.slice(index, closeIdx + 1);
        const afterQuote = line.slice(closeIdx + 1);
        const isKey = /^\s*:/.test(afterQuote);
        if (isKey) {
          pushToken({ tokens, kind: 'key', text: quoted });
        }
        if (!isKey) {
          pushWithPlaceholders({ tokens, baseKind: 'string', text: quoted });
        }
        index = closeIdx + 1;
        continue;
      }
      pushToken({ tokens, kind: 'plain', text: ch });
      index += 1;
      continue;
    }

    const rest = line.slice(index);

    const numMatch = numberRe.exec(rest);
    if (numMatch) {
      pushToken({ tokens, kind: 'number', text: numMatch[0] });
      index += numMatch[0].length;
      continue;
    }

    const identMatch = identRe.exec(rest);
    if (identMatch) {
      const word = identMatch[0];
      const kind: CodeTokenKind = JSON_KEYWORDS.has(word) ? 'keyword' : 'plain';
      pushToken({ tokens, kind, text: word });
      index += word.length;
      continue;
    }

    pushToken({ tokens, kind: 'plain', text: ch });
    index += 1;
  }

  return { tokens };
}

function tokenizeSqlLine(line: string): CodeLine {
  if (/^\s*--/.test(line)) {
    return tokenizeCommentLine(line);
  }

  const tokens: CodeToken[] = [];
  const placeholderStartRe =
    /^(?:<[a-zA-Z][a-zA-Z0-9_.-]*>|(?:https?:\/\/)?(?:[a-zA-Z0-9-]+\.)+example\.(?:internal|com)(?::\d+)?)/;
  const numberRe = /^\d+(?:\.\d+)?(?=$|[\s,;)])/;
  const wordRe = /^[a-zA-Z_][a-zA-Z0-9_]*/;

  let index = 0;
  while (index < line.length) {
    const ch = line[index];
    if (ch === undefined) {
      break;
    }

    if (ch === '-' && line[index + 1] === '-') {
      pushToken({ tokens, kind: 'comment', text: line.slice(index) });
      break;
    }

    if (ch === "'") {
      const closeIdx = findClosingQuote({
        line,
        start: index,
        quote: "'",
        allowEscape: false,
      });
      if (closeIdx !== -1) {
        const quoted = line.slice(index, closeIdx + 1);
        pushWithPlaceholders({ tokens, baseKind: 'string', text: quoted });
        index = closeIdx + 1;
        continue;
      }
      pushToken({ tokens, kind: 'plain', text: ch });
      index += 1;
      continue;
    }

    if (ch === '"') {
      const closeIdx = findClosingQuote({
        line,
        start: index,
        quote: '"',
        allowEscape: true,
      });
      if (closeIdx !== -1) {
        pushToken({ tokens, kind: 'key', text: line.slice(index, closeIdx + 1) });
        index = closeIdx + 1;
        continue;
      }
      pushToken({ tokens, kind: 'plain', text: ch });
      index += 1;
      continue;
    }

    const rest = line.slice(index);

    const phMatch = placeholderStartRe.exec(rest);
    if (phMatch) {
      pushToken({ tokens, kind: 'ph', text: phMatch[0] });
      index += phMatch[0].length;
      continue;
    }

    const numMatch = numberRe.exec(rest);
    if (numMatch) {
      pushToken({ tokens, kind: 'number', text: numMatch[0] });
      index += numMatch[0].length;
      continue;
    }

    const wordMatch = wordRe.exec(rest);
    if (wordMatch) {
      const word = wordMatch[0];
      const kind: CodeTokenKind = SQL_KEYWORDS.has(word.toLowerCase()) ? 'keyword' : 'plain';
      pushToken({ tokens, kind, text: word });
      index += word.length;
      continue;
    }

    pushToken({ tokens, kind: 'plain', text: ch });
    index += 1;
  }

  return { tokens };
}

function tokenizeNixLine(line: string): CodeLine {
  if (/^\s*#/.test(line)) {
    return tokenizeCommentLine(line);
  }

  const tokens: CodeToken[] = [];
  const attrAssignMatch = /^(\s*)([a-zA-Z_][a-zA-Z0-9_.-]*)(\s*=\s*)(.*)$/.exec(line);
  if (
    attrAssignMatch &&
    attrAssignMatch[1] !== undefined &&
    attrAssignMatch[2] &&
    attrAssignMatch[3] &&
    !NIX_KEYWORDS.has(attrAssignMatch[2])
  ) {
    pushToken({ tokens, kind: 'plain', text: attrAssignMatch[1] });
    pushToken({ tokens, kind: 'key', text: attrAssignMatch[2] });
    pushToken({ tokens, kind: 'plain', text: attrAssignMatch[3] });
    tokenizeValueFragment({
      text: attrAssignMatch[4] ?? '',
      tokens,
      commentChar: '#',
      keywords: NIX_KEYWORDS,
      allowSingleQuote: false,
    });
    return { tokens };
  }

  tokenizeValueFragment({
    text: line,
    tokens,
    commentChar: '#',
    keywords: NIX_KEYWORDS,
    allowSingleQuote: false,
  });
  return { tokens };
}

function tokenizePlainLine(line: string): CodeLine {
  return {
    tokens: line.length > 0 ? [{ kind: 'plain', text: line }] : [],
  };
}

function highlightLine(options: { line: string; lang: string }): CodeLine {
  const { line, lang } = options;
  switch (lang) {
    case 'console':
      return tokenizeConsoleLine(line);
    case 'bash':
    case 'sh':
    case 'shell':
    case 'zsh':
      return tokenizeShellLine(line);
    case 'toml':
      return tokenizeTomlLine(line);
    case 'json':
    case 'jsonc':
      return tokenizeJsonLine(line);
    case 'sql':
      return tokenizeSqlLine(line);
    case 'nix':
      return tokenizeNixLine(line);
    default:
      return tokenizePlainLine(line);
  }
}

export interface HighlightCodeOptions {
  code: string;
  lang?: string;
}

export function highlightCode(options: HighlightCodeOptions): CodeLine[] {
  const normalized = options.code.replace(/\r\n/g, '\n');
  if (normalized.length === 0) {
    return [];
  }

  const trimmedEnd = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized;
  const rawLines = trimmedEnd.split('\n');
  const lang = options.lang?.trim().toLowerCase() ?? '';

  return rawLines.map((line) => highlightLine({ line, lang }));
}

export function extractCopyableCode(lines: readonly CodeLine[]): string {
  const kept: string[] = [];

  for (const line of lines) {
    if (line.isOutput || line.isNote) {
      continue;
    }
    const text = line.tokens.map((token) => token.text).join('');
    kept.push(text);
  }

  while (kept.length > 0 && kept[0]?.trim().length === 0) {
    kept.shift();
  }
  while (kept.length > 0 && kept[kept.length - 1]?.trim().length === 0) {
    kept.pop();
  }

  return kept.join('\n');
}
