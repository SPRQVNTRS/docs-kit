import type { ContrastCheckResult, ContrastFailure } from '../shared/types.js';

const TIER1_TOKENS = [
  '--dk-bg',
  '--dk-surface',
  '--dk-raised',
  '--dk-inset',
  '--dk-text',
  '--dk-text-muted',
  '--dk-border',
  '--dk-border-strong',
  '--dk-accent',
  '--dk-accent-text',
  '--dk-on-accent',
  '--dk-info',
  '--dk-ok',
  '--dk-warn',
  '--dk-danger',
  '--dk-font-display',
  '--dk-font-body',
  '--dk-font-mono',
  '--dk-radius',
] as const;

// Mirrors the 19 tier-1 neutral defaults shipped in @sprqvntrs/docs/contract.css.
const DEFAULT_TIER1_VARS: Readonly<Record<string, string>> = {
  '--dk-bg': 'light-dark(#ffffff, #131416)',
  '--dk-surface': 'light-dark(#f7f7f8, #1b1c1f)',
  '--dk-raised': 'light-dark(#ececef, #26282c)',
  '--dk-inset': 'light-dark(#f3f3f5, #0e0f11)',
  '--dk-text': 'light-dark(#1b1c1f, #e8e9ec)',
  '--dk-text-muted': 'light-dark(#5b5e66, #a3a6ae)',
  '--dk-border': 'light-dark(#dcdde1, #34363b)',
  '--dk-border-strong': 'light-dark(#7f828b, #787b83)',
  '--dk-accent': 'light-dark(#2f5bd0, #7ea2ff)',
  '--dk-accent-text': 'light-dark(#2a51bb, #9db8ff)',
  '--dk-on-accent': 'light-dark(#ffffff, #0d1530)',
  '--dk-info': 'light-dark(#1c667f, #6cc4dd)',
  '--dk-ok': 'light-dark(#2b6a3e, #7fcb8f)',
  '--dk-warn': 'light-dark(#7d4b00, #e8ad5a)',
  '--dk-danger': 'light-dark(#b3261e, #f28b82)',
  '--dk-font-display': 'system-ui, sans-serif',
  '--dk-font-body': 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif',
  '--dk-font-mono': 'ui-monospace, "Cascadia Mono", Menlo, "Noto Sans Mono", monospace',
  '--dk-radius': '8px',
};

const GROUND_TOKENS = ['--dk-bg', '--dk-surface', '--dk-raised', '--dk-inset'] as const;
const TEXT_AND_TONE_TOKENS = [
  '--dk-text',
  '--dk-text-muted',
  '--dk-accent-text',
  '--dk-info',
  '--dk-ok',
  '--dk-warn',
  '--dk-danger',
] as const;
const CONTROL_TOKENS = ['--dk-border-strong', '--dk-accent'] as const;
const FLOW_TOKENS = ['--dk-flow-work', '--dk-flow-data', '--dk-flow-human'] as const;
const FLOW_GROUNDS = ['--dk-bg', '--dk-surface'] as const;
const DEFAULT_FLOW_FALLBACKS: readonly { token: string; target: string }[] = [
  { token: '--dk-flow-work', target: '--dk-accent' },
  { token: '--dk-flow-data', target: '--dk-info' },
  { token: '--dk-flow-human', target: '--dk-warn' },
];

interface ParsedCssVarSets {
  root: Record<string, string>;
  light: Record<string, string>;
  dark: Record<string, string>;
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function extractDeclarations(body: string, target: Record<string, string>): void {
  const declarations: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let parenDepth = 0;

  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      current += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      current += ch;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === '(') {
        parenDepth += 1;
      }
      if (ch === ')' && parenDepth > 0) {
        parenDepth -= 1;
      }
      if (ch === ';' && parenDepth === 0) {
        declarations.push(current);
        current = '';
        continue;
      }
    }
    current += ch ?? '';
  }

  if (current.trim().length > 0) {
    declarations.push(current);
  }

  for (const decl of declarations) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx === -1) {
      continue;
    }
    const prop = decl.slice(0, colonIdx).trim();
    if (!prop.startsWith('--')) {
      continue;
    }
    const rawVal = decl
      .slice(colonIdx + 1)
      .replace(/\s*!important\s*$/i, '')
      .trim();
    if (rawVal.length > 0) {
      target[prop] = rawVal;
    }
  }
}

function classifySelector(selector: string): 'root' | 'light' | 'dark' | 'ignore' {
  const compact = selector.replace(/\s+/g, ' ').trim();
  if (/data-theme\s*=\s*["']?light["']?/i.test(compact)) {
    return 'light';
  }
  if (/data-theme\s*=\s*["']?dark["']?/i.test(compact)) {
    return 'dark';
  }
  const parts = compact.split(',');
  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (
      part === ':root' ||
      part === 'html' ||
      /^:where\(\s*(?::root|html)\s*\)$/.test(part) ||
      /^:is\(\s*(?::root|html)\s*\)$/.test(part)
    ) {
      return 'root';
    }
  }
  return 'ignore';
}

function findMatchingBrace(css: string, openIndex: number): number {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;

  for (let i = openIndex; i < css.length; i += 1) {
    const ch = css[i];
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
    if (ch === '{') {
      depth += 1;
      continue;
    }
    if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

function parseCssBlock(css: string, out: ParsedCssVarSets): void {
  let cursor = 0;

  while (cursor < css.length) {
    const openBrace = css.indexOf('{', cursor);
    if (openBrace === -1) {
      break;
    }

    const headerChunk = css.slice(cursor, openBrace);
    const lastSemi = headerChunk.lastIndexOf(';');
    const selector = (lastSemi === -1 ? headerChunk : headerChunk.slice(lastSemi + 1)).trim();

    const closeBrace = findMatchingBrace(css, openBrace);
    if (closeBrace === -1) {
      break;
    }

    const inner = css.slice(openBrace + 1, closeBrace);
    cursor = closeBrace + 1;

    if (selector.startsWith('@layer')) {
      parseCssBlock(inner, out);
      continue;
    }

    if (selector.startsWith('@')) {
      continue;
    }

    const bucket = classifySelector(selector);
    switch (bucket) {
      case 'root':
        extractDeclarations(inner, out.root);
        break;
      case 'light':
        extractDeclarations(inner, out.light);
        break;
      case 'dark':
        extractDeclarations(inner, out.dark);
        break;
      case 'ignore':
        break;
    }
  }
}

function parseCssVariables(css: string): ParsedCssVarSets {
  const out: ParsedCssVarSets = { root: {}, light: {}, dark: {} };
  parseCssBlock(stripCssComments(css), out);
  return out;
}

function splitTopLevelComma(input: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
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

function resolveRawValue(options: {
  rawValue: string;
  mode: 'light' | 'dark';
  vars: Readonly<Record<string, string>>;
  visited: Set<string>;
}): string {
  const trimmed = options.rawValue.trim();

  const lightDarkMatch = /^light-dark\(([\s\S]*)\)$/i.exec(trimmed);
  if (lightDarkMatch && lightDarkMatch[1] !== undefined) {
    const args = splitTopLevelComma(lightDarkMatch[1]);
    if (args.length !== 2 || !args[0] || !args[1]) {
      throw new Error(`Invalid light-dark() expression: "${trimmed}"`);
    }
    const chosen = options.mode === 'light' ? args[0] : args[1];
    return resolveRawValue({
      rawValue: chosen,
      mode: options.mode,
      vars: options.vars,
      visited: options.visited,
    });
  }

  const varMatch = /^var\(([\s\S]*)\)$/i.exec(trimmed);
  if (varMatch && varMatch[1] !== undefined) {
    const args = splitTopLevelComma(varMatch[1]);
    const refName = args[0]?.trim() ?? '';
    const fallback = args.slice(1).join(', ').trim();

    if (options.visited.has(refName)) {
      throw new Error(`Circular CSS variable reference detected: "${refName}"`);
    }

    const referenced = options.vars[refName];
    if (referenced !== undefined) {
      const nextVisited = new Set(options.visited);
      nextVisited.add(refName);
      return resolveRawValue({
        rawValue: referenced,
        mode: options.mode,
        vars: options.vars,
        visited: nextVisited,
      });
    }

    if (fallback.length > 0) {
      return resolveRawValue({
        rawValue: fallback,
        mode: options.mode,
        vars: options.vars,
        visited: options.visited,
      });
    }

    throw new Error(`Unresolved CSS variable reference: "${refName}"`);
  }

  return trimmed;
}

interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseAlpha(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed.endsWith('%')) {
    const pct = Number.parseFloat(trimmed.slice(0, -1));
    if (!Number.isFinite(pct)) {
      throw new Error(`Invalid alpha percentage: "${raw}"`);
    }
    return clamp(pct / 100, 0, 1);
  }
  const num = Number.parseFloat(trimmed);
  if (!Number.isFinite(num)) {
    throw new Error(`Invalid alpha value: "${raw}"`);
  }
  return clamp(num, 0, 1);
}

function parseRgbChannel(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed.endsWith('%')) {
    const pct = Number.parseFloat(trimmed.slice(0, -1));
    if (!Number.isFinite(pct)) {
      throw new Error(`Invalid RGB percentage: "${raw}"`);
    }
    return clamp((pct / 100) * 255, 0, 255);
  }
  const num = Number.parseFloat(trimmed);
  if (!Number.isFinite(num)) {
    throw new Error(`Invalid RGB channel: "${raw}"`);
  }
  return clamp(num, 0, 255);
}

function parseHexColor(hex: string): RgbaColor {
  const digits = hex.slice(1);
  if (digits.length === 3 || digits.length === 4) {
    const r = Number.parseInt(`${digits[0]}${digits[0]}`, 16);
    const g = Number.parseInt(`${digits[1]}${digits[1]}`, 16);
    const b = Number.parseInt(`${digits[2]}${digits[2]}`, 16);
    const a = digits.length === 4 ? Number.parseInt(`${digits[3]}${digits[3]}`, 16) / 255 : 1;
    if ([r, g, b, a].some((n) => Number.isNaN(n))) {
      throw new Error(`Invalid hex color: "${hex}"`);
    }
    return { r, g, b, a };
  }

  if (digits.length === 6 || digits.length === 8) {
    const r = Number.parseInt(digits.slice(0, 2), 16);
    const g = Number.parseInt(digits.slice(2, 4), 16);
    const b = Number.parseInt(digits.slice(4, 6), 16);
    const a = digits.length === 8 ? Number.parseInt(digits.slice(6, 8), 16) / 255 : 1;
    if ([r, g, b, a].some((n) => Number.isNaN(n))) {
      throw new Error(`Invalid hex color: "${hex}"`);
    }
    return { r, g, b, a };
  }

  throw new Error(`Invalid hex color: "${hex}"`);
}

function parseHueDegrees(raw: string): number {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.endsWith('turn')) {
    const val = Number.parseFloat(trimmed.slice(0, -4));
    if (!Number.isFinite(val)) {
      throw new Error(`Invalid hue angle: "${raw}"`);
    }
    return ((val * 360) % 360 + 360) % 360;
  }
  if (trimmed.endsWith('rad')) {
    const val = Number.parseFloat(trimmed.slice(0, -3));
    if (!Number.isFinite(val)) {
      throw new Error(`Invalid hue angle: "${raw}"`);
    }
    return (((val * 180) / Math.PI) % 360 + 360) % 360;
  }
  if (trimmed.endsWith('grad')) {
    const val = Number.parseFloat(trimmed.slice(0, -4));
    if (!Number.isFinite(val)) {
      throw new Error(`Invalid hue angle: "${raw}"`);
    }
    return ((val * 0.9) % 360 + 360) % 360;
  }
  const stripped = trimmed.endsWith('deg') ? trimmed.slice(0, -3) : trimmed;
  const val = Number.parseFloat(stripped);
  if (!Number.isFinite(val)) {
    throw new Error(`Invalid hue angle: "${raw}"`);
  }
  return ((val % 360) + 360) % 360;
}

function hslToRgb(options: { h: number; s: number; l: number; a: number }): RgbaColor {
  const { h, s, l, a } = options;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;

  let rPrime = 0;
  let gPrime = 0;
  let bPrime = 0;

  if (h < 60) {
    rPrime = c;
    gPrime = x;
  }
  if (h >= 60 && h < 120) {
    rPrime = x;
    gPrime = c;
  }
  if (h >= 120 && h < 180) {
    gPrime = c;
    bPrime = x;
  }
  if (h >= 180 && h < 240) {
    gPrime = x;
    bPrime = c;
  }
  if (h >= 240 && h < 300) {
    rPrime = x;
    bPrime = c;
  }
  if (h >= 300) {
    rPrime = c;
    bPrime = x;
  }

  return {
    r: (rPrime + m) * 255,
    g: (gPrime + m) * 255,
    b: (bPrime + m) * 255,
    a,
  };
}

function parseColor(raw: string): RgbaColor {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();

  if (lower === 'white') {
    return { r: 255, g: 255, b: 255, a: 1 };
  }
  if (lower === 'black') {
    return { r: 0, g: 0, b: 0, a: 1 };
  }
  if (lower === 'transparent') {
    return { r: 0, g: 0, b: 0, a: 0 };
  }

  if (lower.startsWith('#')) {
    return parseHexColor(lower);
  }

  const rgbMatch = /^rgba?\(([^)]+)\)$/i.exec(trimmed);
  if (rgbMatch && rgbMatch[1]) {
    const inner = rgbMatch[1].trim();
    const slashParts = inner.split('/');
    const colorPart = (slashParts[0] ?? '').trim();
    const alphaPart = slashParts[1]?.trim();

    const tokens = colorPart.includes(',')
      ? colorPart.split(',').map((s) => s.trim())
      : colorPart.split(/\s+/);

    if (tokens.length < 3 || !tokens[0] || !tokens[1] || !tokens[2]) {
      throw new Error(`Invalid rgb() color: "${raw}"`);
    }

    const r = parseRgbChannel(tokens[0]);
    const g = parseRgbChannel(tokens[1]);
    const b = parseRgbChannel(tokens[2]);
    const rawAlpha = alphaPart ?? tokens[3];
    const a = rawAlpha !== undefined ? parseAlpha(rawAlpha) : 1;
    return { r, g, b, a };
  }

  const hslMatch = /^hsla?\(([^)]+)\)$/i.exec(trimmed);
  if (hslMatch && hslMatch[1]) {
    const inner = hslMatch[1].trim();
    const slashParts = inner.split('/');
    const colorPart = (slashParts[0] ?? '').trim();
    const alphaPart = slashParts[1]?.trim();

    const tokens = colorPart.includes(',')
      ? colorPart.split(',').map((s) => s.trim())
      : colorPart.split(/\s+/);

    if (tokens.length < 3 || !tokens[0] || !tokens[1] || !tokens[2]) {
      throw new Error(`Invalid hsl() color: "${raw}"`);
    }

    const h = parseHueDegrees(tokens[0]);
    const sRaw = tokens[1];
    const lRaw = tokens[2];
    if (!sRaw.endsWith('%') || !lRaw.endsWith('%')) {
      throw new Error(`Invalid hsl() percentages: "${raw}"`);
    }
    const s = clamp(Number.parseFloat(sRaw.slice(0, -1)) / 100, 0, 1);
    const l = clamp(Number.parseFloat(lRaw.slice(0, -1)) / 100, 0, 1);
    if (!Number.isFinite(s) || !Number.isFinite(l)) {
      throw new Error(`Invalid hsl() values: "${raw}"`);
    }
    const rawAlpha = alphaPart ?? tokens[3];
    const a = rawAlpha !== undefined ? parseAlpha(rawAlpha) : 1;
    return hslToRgb({ h, s, l, a });
  }

  throw new Error(`Unsupported color value: "${raw}"`);
}

function compositeOver(options: { fg: RgbaColor; bg: RgbaColor }): RgbaColor {
  const { fg, bg } = options;
  if (fg.a >= 1) {
    return fg;
  }
  const alpha = fg.a;
  return {
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
    a: 1,
  };
}

function linearizeChannel(channel255: number): number {
  const srgb = channel255 / 255;
  if (srgb <= 0.04045) {
    return srgb / 12.92;
  }
  return ((srgb + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(color: RgbaColor): number {
  const r = linearizeChannel(color.r);
  const g = linearizeChannel(color.g);
  const b = linearizeChannel(color.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(options: { fg: RgbaColor; bg: RgbaColor }): number {
  const blendedFg = compositeOver(options);
  const l1 = relativeLuminance(blendedFg);
  const l2 = relativeLuminance(options.bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface CheckContrastOptions {
  contractCss?: string;
}

export function checkContrast(
  themeCss: string,
  options?: CheckContrastOptions,
): ContrastCheckResult {
  const baseSets: ParsedCssVarSets =
    options?.contractCss !== undefined
      ? parseCssVariables(options.contractCss)
      : { root: { ...DEFAULT_TIER1_VARS }, light: {}, dark: {} };

  const themeSets = parseCssVariables(themeCss);

  const mergedRoot: Record<string, string> = { ...baseSets.root, ...themeSets.root };
  const lightVars: Record<string, string> = {
    ...mergedRoot,
    ...baseSets.light,
    ...themeSets.light,
  };
  const darkVars: Record<string, string> = {
    ...mergedRoot,
    ...baseSets.dark,
    ...themeSets.dark,
  };

  for (const fallback of DEFAULT_FLOW_FALLBACKS) {
    if (lightVars[fallback.token] === undefined && lightVars[fallback.target] !== undefined) {
      lightVars[fallback.token] = `var(${fallback.target})`;
    }
    if (darkVars[fallback.token] === undefined && darkVars[fallback.target] !== undefined) {
      darkVars[fallback.token] = `var(${fallback.target})`;
    }
  }

  const missingTokens: string[] = [];
  for (const token of TIER1_TOKENS) {
    const hasLight = lightVars[token] !== undefined;
    const hasDark = darkVars[token] !== undefined;
    if (!hasLight || !hasDark) {
      missingTokens.push(token);
    }
  }

  const pairs: { fgToken: string; bgToken: string; required: number }[] = [];
  for (const fgToken of TEXT_AND_TONE_TOKENS) {
    for (const bgToken of GROUND_TOKENS) {
      pairs.push({ fgToken, bgToken, required: 4.5 });
    }
  }
  for (const fgToken of CONTROL_TOKENS) {
    for (const bgToken of GROUND_TOKENS) {
      pairs.push({ fgToken, bgToken, required: 3.0 });
    }
  }
  pairs.push({ fgToken: '--dk-on-accent', bgToken: '--dk-accent', required: 4.5 });
  for (const fgToken of FLOW_TOKENS) {
    for (const bgToken of FLOW_GROUNDS) {
      pairs.push({ fgToken, bgToken, required: 3.0 });
    }
  }

  const failures: ContrastFailure[] = [];
  let checkedPairs = 0;

  const modes: readonly ('light' | 'dark')[] = ['light', 'dark'];
  for (const mode of modes) {
    const vars = mode === 'light' ? lightVars : darkVars;
    const resolvedCache = new Map<string, { raw: string; color: RgbaColor }>();

    const getColor = (token: string): { raw: string; color: RgbaColor } | null => {
      const cached = resolvedCache.get(token);
      if (cached) {
        return cached;
      }
      const rawDecl = vars[token];
      if (rawDecl === undefined) {
        return null;
      }
      const resolvedRaw = resolveRawValue({
        rawValue: rawDecl,
        mode,
        vars,
        visited: new Set([token]),
      });
      const color = parseColor(resolvedRaw);
      const entry = { raw: resolvedRaw, color };
      resolvedCache.set(token, entry);
      return entry;
    };

    for (const pair of pairs) {
      const fgEntry = getColor(pair.fgToken);
      const bgEntry = getColor(pair.bgToken);
      if (!fgEntry || !bgEntry) {
        continue;
      }

      checkedPairs += 1;
      const ratio = contrastRatio({ fg: fgEntry.color, bg: bgEntry.color });
      if (ratio < pair.required) {
        failures.push({
          mode,
          token: pair.fgToken,
          against: pair.bgToken,
          ratio: Math.round(ratio * 100) / 100,
          required: pair.required,
          fg: fgEntry.raw,
          bg: bgEntry.raw,
        });
      }
    }
  }

  return {
    ok: missingTokens.length === 0 && failures.length === 0,
    checkedPairs,
    failures,
    missingTokens,
  };
}
