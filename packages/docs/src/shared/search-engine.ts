import type {
  MergedSearchResult,
  SearchEntry,
  SearchResults,
  SemanticHit,
} from './types.js';

const MAX_QUERY_CHARS = 200;
const DEFAULT_MAX_BEST = 5;
const DEFAULT_MAX_RELATED = 10;
const RRF_K = 60;

export function tokenizeIdentifier(input: string): string[] {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const tokens: string[] = [];

  const addToken = (value: string): void => {
    const norm = value.toLowerCase();
    if (norm.length === 0 || seen.has(norm)) {
      return;
    }
    seen.add(norm);
    tokens.push(norm);
  };

  const chunks = trimmed.split(/\s+/);
  for (const rawChunk of chunks) {
    const cleaned = rawChunk.replace(/^[^a-zA-Z0-9_/-]+|[^a-zA-Z0-9_/-]+$/g, '');
    if (cleaned.length === 0) {
      continue;
    }

    addToken(cleaned);

    const withoutLeadingSymbols = cleaned.replace(/^[-/]+/, '');
    if (withoutLeadingSymbols.length > 0 && withoutLeadingSymbols !== cleaned) {
      addToken(withoutLeadingSymbols);
    }

    const camelSplit = cleaned
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');

    const parts = camelSplit.split(/[_\-./\s]+/);
    for (const rawPart of parts) {
      const part = rawPart.replace(/[^a-zA-Z0-9]/g, '');
      if (part.length > 0) {
        addToken(part);
      }
    }
  }

  return tokens;
}

export function tokenizeQuery(query: string): string[] {
  const capped = query.trim().slice(0, MAX_QUERY_CHARS);
  if (capped.length === 0) {
    return [];
  }

  const words: string[] = [];
  for (const raw of capped.split(/\s+/)) {
    const cleaned = raw.toLowerCase().replace(/^[^a-z0-9_/-]+|[^a-z0-9_/-]+$/g, '');
    if (cleaned.length > 0) {
      words.push(cleaned);
    }
  }

  return words;
}

function isPluralOrSingularMatch(options: { queryWord: string; token: string }): boolean {
  const { queryWord, token } = options;
  if (queryWord.length < 2 || token.length < 2) {
    return false;
  }

  if (token === `${queryWord}s` || token === `${queryWord}es`) {
    return true;
  }

  if (queryWord.length >= 3 && queryWord.endsWith('y') && token === `${queryWord.slice(0, -1)}ies`) {
    return true;
  }

  if (queryWord.length >= 4 && queryWord.endsWith('ies') && token === `${queryWord.slice(0, -3)}y`) {
    return true;
  }

  if (queryWord.length >= 4 && queryWord.endsWith('es') && token === queryWord.slice(0, -2)) {
    return true;
  }

  if (queryWord.length >= 3 && queryWord.endsWith('s') && token === queryWord.slice(0, -1)) {
    return true;
  }

  return false;
}

type MatchKind = 'none' | 'exact' | 'plural' | 'prefix';

function matchWordAgainstToken(options: {
  queryWord: string;
  token: string;
  allowPrefix: boolean;
}): MatchKind {
  const { queryWord, token, allowPrefix } = options;
  if (token === queryWord) {
    return 'exact';
  }
  if (isPluralOrSingularMatch({ queryWord, token })) {
    return 'plural';
  }
  if (allowPrefix && token.startsWith(queryWord)) {
    return 'prefix';
  }
  return 'none';
}

function bestMatchInTokens(options: {
  queryWord: string;
  tokens: readonly string[];
  allowPrefix: boolean;
}): { kind: MatchKind; count: number } {
  const { queryWord, tokens, allowPrefix } = options;
  let best: MatchKind = 'none';
  let count = 0;

  for (const token of tokens) {
    const kind = matchWordAgainstToken({ queryWord, token, allowPrefix });
    if (kind === 'none') {
      continue;
    }
    count += 1;
    if (kind === 'exact') {
      best = 'exact';
      continue;
    }
    if (kind === 'plural' && best !== 'exact') {
      best = 'plural';
      continue;
    }
    if (kind === 'prefix' && best === 'none') {
      best = 'prefix';
    }
  }

  return { kind: best, count };
}

interface ScoredKeywordEntry {
  entry: SearchEntry;
  score: number;
  isStrong: boolean;
  matchedTerms: string[];
}

function scoreEntry(options: {
  entry: SearchEntry;
  words: readonly string[];
  rawNormalizedQuery: string;
}): ScoredKeywordEntry | null {
  const { entry, words, rawNormalizedQuery } = options;

  const titleLower = entry.title.trim().toLowerCase();
  const titleTokens = tokenizeIdentifier(entry.title);
  const rawNames = (entry.names ?? []).map((name) => name.trim().toLowerCase());
  const nameTokens = (entry.names ?? []).flatMap((name) => tokenizeIdentifier(name));
  const pathTokens = entry.path.flatMap((segment) => tokenizeIdentifier(segment));
  const textTokens = tokenizeIdentifier(entry.text);

  const exactNameMatch = rawNames.includes(rawNormalizedQuery);
  const exactTitleMatch = titleLower === rawNormalizedQuery;

  let matchedWordsCount = 0;
  let allWordsInTitle = words.length > 0;
  let score = 0;
  const matchedTerms: string[] = [];

  for (let idx = 0; idx < words.length; idx += 1) {
    const queryWord = words[idx];
    if (!queryWord) {
      continue;
    }
    const allowPrefix = idx === words.length - 1;

    const titleHit = bestMatchInTokens({ queryWord, tokens: titleTokens, allowPrefix });
    const nameHit = bestMatchInTokens({ queryWord, tokens: nameTokens, allowPrefix });
    const pathHit = bestMatchInTokens({ queryWord, tokens: pathTokens, allowPrefix });
    const textHit = bestMatchInTokens({ queryWord, tokens: textTokens, allowPrefix });

    if (titleHit.kind === 'none') {
      allWordsInTitle = false;
    }

    const matchedAnywhere =
      titleHit.kind !== 'none' ||
      nameHit.kind !== 'none' ||
      pathHit.kind !== 'none' ||
      textHit.kind !== 'none';

    if (!matchedAnywhere) {
      continue;
    }

    matchedWordsCount += 1;
    if (!matchedTerms.includes(queryWord)) {
      matchedTerms.push(queryWord);
    }

    if (titleHit.kind !== 'none') {
      score += titleHit.kind === 'exact' ? 55 : titleHit.kind === 'plural' ? 48 : 38;
    }
    if (nameHit.kind !== 'none') {
      score += nameHit.kind === 'exact' ? 50 : nameHit.kind === 'plural' ? 42 : 32;
    }
    if (pathHit.kind !== 'none') {
      score += pathHit.kind === 'exact' ? 18 : 12;
    }
    if (textHit.kind !== 'none') {
      const densityBonus = Math.min(10, textHit.count * 2);
      score += (textHit.kind === 'exact' ? 8 : 5) + densityBonus;
    }
  }

  const isStrong = exactNameMatch || exactTitleMatch || allWordsInTitle;
  const minWeakWords = Math.ceil(words.length / 2);

  if (!isStrong && matchedWordsCount < minWeakWords) {
    return null;
  }

  if (exactNameMatch) {
    score += 1000;
  }
  if (exactTitleMatch) {
    score += 900;
  }
  if (allWordsInTitle) {
    score += 500 + Math.round(100 / Math.max(1, titleTokens.length));
  }

  score += Math.round((matchedWordsCount / Math.max(1, words.length)) * 50);

  if (matchedTerms.length === 0 && isStrong) {
    matchedTerms.push(...words);
  }

  return { entry, score, isStrong, matchedTerms };
}

function compareScoredEntries(a: ScoredKeywordEntry, b: ScoredKeywordEntry): number {
  if (b.score !== a.score) {
    return b.score - a.score;
  }
  return a.entry.id.localeCompare(b.entry.id);
}

export interface SearchKeywordOptions {
  entries: readonly SearchEntry[];
  query: string;
  maxBest?: number;
  maxRelated?: number;
}

export function searchKeyword(options: SearchKeywordOptions): SearchResults {
  const words = tokenizeQuery(options.query);
  if (words.length === 0) {
    return { best: [], related: [] };
  }

  const rawNormalizedQuery = options.query.trim().slice(0, MAX_QUERY_CHARS).toLowerCase();
  const maxBest = options.maxBest ?? DEFAULT_MAX_BEST;
  const maxRelated = options.maxRelated ?? DEFAULT_MAX_RELATED;

  const strong: ScoredKeywordEntry[] = [];
  const weak: ScoredKeywordEntry[] = [];

  for (const entry of options.entries) {
    const scored = scoreEntry({ entry, words, rawNormalizedQuery });
    if (!scored) {
      continue;
    }
    if (scored.isStrong) {
      strong.push(scored);
      continue;
    }
    weak.push(scored);
  }

  strong.sort(compareScoredEntries);
  weak.sort(compareScoredEntries);

  const bestSlice = strong.slice(0, maxBest);
  const overflowStrong = strong.slice(maxBest);
  const relatedCombined = [...overflowStrong, ...weak].slice(0, maxRelated);

  const toResult = (item: ScoredKeywordEntry): MergedSearchResult => ({
    entry: item.entry,
    source: 'keyword',
    matchedTerms: item.matchedTerms,
    score: item.score,
  });

  return {
    best: bestSlice.map(toResult),
    related: relatedCombined.map(toResult),
  };
}

export interface MergeSearchResultsOptions {
  entries: readonly SearchEntry[];
  query: string;
  semanticHits: readonly SemanticHit[];
  maxBest?: number;
  maxRelated?: number;
}

function sourcePriority(source: MergedSearchResult['source']): number {
  switch (source) {
    case 'both':
      return 3;
    case 'keyword':
      return 2;
    case 'semantic':
      return 1;
  }
}

export function mergeSearchResults(options: MergeSearchResultsOptions): SearchResults {
  const maxBest = options.maxBest ?? DEFAULT_MAX_BEST;
  const maxRelated = options.maxRelated ?? DEFAULT_MAX_RELATED;

  const keyword = searchKeyword({
    entries: options.entries,
    query: options.query,
    maxBest,
    maxRelated: options.entries.length,
  });

  const bestIds = new Set(keyword.best.map((item) => item.entry.id));
  const entryById = new Map<string, SearchEntry>();
  for (const entry of options.entries) {
    entryById.set(entry.id, entry);
  }

  const mergedById = new Map<string, MergedSearchResult>();

  for (let rank = 0; rank < keyword.related.length; rank += 1) {
    const item = keyword.related[rank];
    if (!item || bestIds.has(item.entry.id)) {
      continue;
    }
    mergedById.set(item.entry.id, {
      entry: item.entry,
      source: 'keyword',
      matchedTerms: item.matchedTerms,
      score: 1 / (RRF_K + rank + 1),
    });
  }

  const sortedSemantic = options.semanticHits.toSorted((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.id.localeCompare(b.id);
  });

  let semanticRank = 0;
  for (const hit of sortedSemantic) {
    if (bestIds.has(hit.id)) {
      continue;
    }
    const entry = entryById.get(hit.id);
    if (!entry) {
      continue;
    }

    const contribution = 1 / (RRF_K + semanticRank + 1);
    semanticRank += 1;

    const existing = mergedById.get(hit.id);
    if (existing) {
      mergedById.set(hit.id, {
        entry: existing.entry,
        source: 'both',
        matchedTerms: existing.matchedTerms,
        score: existing.score + contribution,
      });
      continue;
    }

    mergedById.set(hit.id, {
      entry,
      source: 'semantic',
      matchedTerms: [],
      score: contribution,
    });
  }

  const related = [...mergedById.values()]
    .toSorted((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      const priorityDiff = sourcePriority(b.source) - sourcePriority(a.source);
      if (priorityDiff !== 0) {
        return priorityDiff;
      }
      return a.entry.id.localeCompare(b.entry.id);
    })
    .slice(0, maxRelated);

  return {
    best: keyword.best,
    related,
  };
}

export interface AppendFrozenSemanticHitsOptions {
  current: SearchResults;
  entries: readonly SearchEntry[];
  semanticHits: readonly SemanticHit[];
  maxRelated?: number;
}

export function appendFrozenSemanticHits(
  options: AppendFrozenSemanticHitsOptions,
): SearchResults {
  const seenIds = new Set<string>();
  for (const item of options.current.best) {
    seenIds.add(item.entry.id);
  }
  for (const item of options.current.related) {
    seenIds.add(item.entry.id);
  }

  const entryById = new Map<string, SearchEntry>();
  for (const entry of options.entries) {
    entryById.set(entry.id, entry);
  }

  const sortedSemantic = options.semanticHits.toSorted((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.id.localeCompare(b.id);
  });

  const nextRelated: MergedSearchResult[] = [...options.current.related];

  for (const hit of sortedSemantic) {
    if (options.maxRelated !== undefined && nextRelated.length >= options.maxRelated) {
      break;
    }
    if (seenIds.has(hit.id)) {
      continue;
    }
    const entry = entryById.get(hit.id);
    if (!entry) {
      continue;
    }
    seenIds.add(hit.id);
    nextRelated.push({
      entry,
      source: 'semantic',
      matchedTerms: [],
      score: hit.score,
    });
  }

  return {
    best: [...options.current.best],
    related: nextRelated,
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface HighlightSegment {
  text: string;
  isMatch: boolean;
}

export function highlightMatches(
  text: string,
  terms: readonly string[],
): HighlightSegment[] {
  if (text.length === 0) {
    return [];
  }

  const uniqueTerms: string[] = [];
  const seen = new Set<string>();
  for (const raw of terms) {
    const trimmed = raw.trim();
    const key = trimmed.toLowerCase();
    if (trimmed.length === 0 || seen.has(key)) {
      continue;
    }
    seen.add(key);
    uniqueTerms.push(trimmed);
  }

  if (uniqueTerms.length === 0) {
    return [{ text, isMatch: false }];
  }

  uniqueTerms.sort((a, b) => b.length - a.length);
  const pattern = uniqueTerms.map(escapeRegExp).join('|');
  const matcher = new RegExp(pattern, 'gi');

  const segments: HighlightSegment[] = [];
  let cursor = 0;

  let match = matcher.exec(text);
  while (match !== null) {
    const matchText = match[0];
    if (matchText.length === 0) {
      matcher.lastIndex += 1;
      match = matcher.exec(text);
      continue;
    }
    if (match.index > cursor) {
      segments.push({ text: text.slice(cursor, match.index), isMatch: false });
    }
    segments.push({ text: matchText, isMatch: true });
    cursor = match.index + matchText.length;
    match = matcher.exec(text);
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), isMatch: false });
  }

  return segments;
}
