import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { KeyboardEvent, MouseEvent, ReactElement } from 'react';
import {
  appendFrozenSemanticHits,
  highlightMatches,
  mergeSearchResults,
  searchKeyword,
} from '../shared/search-engine.js';
import type {
  IconName,
  MergedSearchResult,
  SearchEntry,
  SearchEntryKind,
  SearchResults,
  SemanticHit,
  StartHereItem,
} from '../shared/types.js';
import { DocsLink, useDocsConfig, useDocsControls } from './context.js';
import { DocsIcon } from './icons.js';

const DEFAULT_DEBOUNCE_MS = 180;
const DEFAULT_MIN_SEMANTIC_CHARS = 3;
const DEFAULT_SEMANTIC_TIMEOUT_MS = 1200;
const SEMANTIC_COOLDOWN_MS = 60_000;
const MAX_SEMANTIC_FAILURES = 2;
const MAX_QUERY_LENGTH = 200;
const MAX_START_HERE = 4;
const MAX_RECENT = 3;
const DEFAULT_RECENT_STORAGE_KEY = 'dk-recent';
const RECENT_CHANGE_EVENT = 'dk-recent-change';
const EMPTY_RESULTS: SearchResults = { best: [], related: [] };

type IndexStatus = 'idle' | 'ready' | 'error';
type SemanticStatus = 'off' | 'idle' | 'pending' | 'ready' | 'unavailable';

interface RecentPage {
  title: string;
  url: string;
  path?: string[];
}

interface FlatOption {
  id: string;
  url: string;
  title: string;
  path: string[];
}

interface SemanticOverlay {
  query: string;
  results: SearchResults;
}

interface SemanticFetchState {
  query: string;
  status: 'pending' | 'ready' | 'unavailable';
}

export interface SearchDialogProps {
  placeholder?: string;
}

function createKeyDisambiguator(): (rawBase: string) => string {
  const counts = new Map<string, number>();
  return (rawBase: string): string => {
    const base = rawBase.length > 0 ? rawBase : 'item';
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    if (seen === 0) {
      return base;
    }
    return `${base}#${String(seen)}`;
  };
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

function entryKindIcon(kind: SearchEntryKind): IconName {
  switch (kind) {
    case 'page':
      return 'page';
    case 'section':
      return 'hash';
    case 'command':
      return 'terminal';
    case 'tool':
      return 'protocol';
    case 'setting':
      return 'info';
    case 'table':
      return 'table';
  }
}

function buildSemanticUrl(options: { endpoint: string; query: string }): string {
  const separator = options.endpoint.includes('?') ? '&' : '?';
  return `${options.endpoint}${separator}q=${encodeURIComponent(options.query)}`;
}

function isSearchEntryRecord(value: unknown): value is SearchEntry {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.url === 'string' &&
    typeof candidate.title === 'string' &&
    typeof candidate.text === 'string' &&
    Array.isArray(candidate.path)
  );
}

function parseSearchIndexPayload(payload: unknown): SearchEntry[] | null {
  if (Array.isArray(payload)) {
    if (payload.every((item) => isSearchEntryRecord(item))) {
      return payload;
    }
    return null;
  }
  if (typeof payload === 'object' && payload !== null && 'entries' in payload) {
    const entries = (payload as { entries: unknown }).entries;
    if (Array.isArray(entries) && entries.every((item) => isSearchEntryRecord(item))) {
      return entries;
    }
  }
  return null;
}

function parseSemanticHits(payload: unknown): SemanticHit[] | null {
  if (typeof payload !== 'object' || payload === null || !('hits' in payload)) {
    return null;
  }
  const hits = (payload as { hits: unknown }).hits;
  if (!Array.isArray(hits)) {
    return null;
  }
  const valid: SemanticHit[] = [];
  for (const item of hits) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const candidate = item as Record<string, unknown>;
    if (typeof candidate.id === 'string' && typeof candidate.score === 'number') {
      valid.push({ id: candidate.id, score: candidate.score });
    }
  }
  return valid;
}

function readRawRecentSnapshot(storageKey: string): string {
  if (typeof window === 'undefined') {
    return '[]';
  }
  try {
    return window.localStorage.getItem(storageKey) ?? '[]';
  } catch {
    return '[]';
  }
}

function getServerRecentSnapshot(): string {
  return '[]';
}

function parseRecentPages(raw: string): RecentPage[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const items: RecentPage[] = [];
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null) {
        continue;
      }
      const rec = item as Record<string, unknown>;
      if (typeof rec.title !== 'string' || typeof rec.url !== 'string') {
        continue;
      }
      const path = Array.isArray(rec.path)
        ? rec.path.filter((seg): seg is string => typeof seg === 'string')
        : undefined;
      items.push({ title: rec.title, url: rec.url, path });
      if (items.length >= MAX_RECENT) {
        break;
      }
    }
    return items;
  } catch {
    return [];
  }
}

function recordRecentPage(options: { storageKey: string; page: RecentPage }): void {
  const existing = parseRecentPages(readRawRecentSnapshot(options.storageKey));
  const next: RecentPage[] = [options.page];
  for (const item of existing) {
    if (item.url === options.page.url) {
      continue;
    }
    next.push(item);
    if (next.length >= MAX_RECENT) {
      break;
    }
  }
  try {
    window.localStorage.setItem(options.storageKey, JSON.stringify(next));
  } catch {
    // Ignore storage write errors in restricted browsing contexts.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(RECENT_CHANGE_EVENT, { detail: options.storageKey }));
  }
}

function renderHighlightedText(options: {
  text: string;
  terms: readonly string[];
  shouldHighlight: boolean;
}): ReactElement {
  if (!options.shouldHighlight || options.terms.length === 0) {
    return <>{options.text}</>;
  }
  const parts = highlightMatches(options.text, options.terms);
  const nextKey = createKeyDisambiguator();
  return (
    <>
      {parts.map((part) => {
        const key = nextKey(`${part.isMatch ? 'm' : 't'}:${part.text.slice(0, 16)}`);
        if (part.isMatch) {
          return <mark key={key}>{part.text}</mark>;
        }
        return <Fragment key={key}>{part.text}</Fragment>;
      })}
    </>
  );
}

function isModifiedLinkClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
}

function buildStatusText(options: {
  indexStatus: IndexStatus;
  trimmedQuery: string;
  totalHits: number;
  semanticStatus: SemanticStatus;
  hasSemanticEndpoint: boolean;
}): string {
  if (options.indexStatus === 'error') {
    return 'Search did not load.';
  }
  const isKeywordOnly = !options.hasSemanticEndpoint || options.semanticStatus === 'unavailable';
  if (options.trimmedQuery.length === 0) {
    if (isKeywordOnly) {
      return 'Keyword search only.';
    }
    return '';
  }
  if (options.totalHits === 0 && options.semanticStatus === 'pending') {
    return 'Looking for related pages...';
  }
  const countLabel =
    options.totalHits === 1 ? '1 result' : `${String(options.totalHits)} results`;
  if (isKeywordOnly) {
    return `${countLabel}. Keyword search only.`;
  }
  return countLabel;
}

function computeNextActiveIndex(options: {
  current: number;
  delta: number;
  count: number;
}): number {
  if (options.count <= 0) {
    return 0;
  }
  return (options.current + options.delta + options.count) % options.count;
}

function resolveSemanticStatus(options: {
  semanticEndpoint?: string;
  trimmedQuery: string;
  minSemanticChars: number;
  fetchState: SemanticFetchState | null;
  isCooldownActive: boolean;
}): SemanticStatus {
  if (!options.semanticEndpoint) {
    return 'off';
  }
  if (options.isCooldownActive) {
    return 'unavailable';
  }
  if (options.trimmedQuery.length < options.minSemanticChars) {
    return 'idle';
  }
  if (options.fetchState && options.fetchState.query === options.trimmedQuery) {
    return options.fetchState.status;
  }
  return 'idle';
}

export function SearchDialog({ placeholder }: SearchDialogProps): ReactElement {
  const config = useDocsConfig();
  const controls = useDocsControls();
  const searchConfig = config.search;

  const listboxId = useId();
  const optionPrefix = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const recentStorageKey = config.recentStorageKey ?? DEFAULT_RECENT_STORAGE_KEY;
  const staticEntries = searchConfig?.entries;
  const indexUrl = searchConfig?.indexUrl;
  const semanticEndpoint = searchConfig?.semanticEndpoint;
  const debounceMs = searchConfig?.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const minSemanticChars = searchConfig?.minSemanticChars ?? DEFAULT_MIN_SEMANTIC_CHARS;
  const semanticTimeoutMs = searchConfig?.semanticTimeoutMs ?? DEFAULT_SEMANTIC_TIMEOUT_MS;
  const resolvedPlaceholder = placeholder ?? searchConfig?.placeholder ?? 'Search docs...';

  const startHereItems = useMemo<readonly StartHereItem[]>(
    () => (searchConfig?.startHere ?? []).slice(0, MAX_START_HERE),
    [searchConfig?.startHere],
  );

  const [fetchedEntries, setFetchedEntries] = useState<readonly SearchEntry[]>([]);
  const [fetchedStatus, setFetchedStatus] = useState<IndexStatus>('idle');
  const [query, setQuery] = useState('');
  const [semanticOverlay, setSemanticOverlay] = useState<SemanticOverlay | null>(null);
  const [semanticFetchState, setSemanticFetchState] = useState<SemanticFetchState | null>(null);
  const [isCooldownActive, setIsCooldownActive] = useState(false);
  const [activeState, setActiveState] = useState<{ query: string; index: number }>({
    query: '',
    index: 0,
  });

  const frozenForQueryRef = useRef<string | null>(null);
  const hasWarmedUpRef = useRef(false);
  const consecutiveFailuresRef = useRef(0);
  const pausedUntilRef = useRef(0);
  const indexLoadStartedRef = useRef(Boolean(staticEntries));
  const semanticAbortRef = useRef<AbortController | null>(null);

  const entries = staticEntries ?? fetchedEntries;
  const indexStatus: IndexStatus = staticEntries ? 'ready' : indexUrl ? fetchedStatus : 'ready';
  const trimmedQuery = query.trim().slice(0, MAX_QUERY_LENGTH);

  const subscribeRecent = useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === 'undefined') {
        return () => {};
      }
      const handleStorage = (event: StorageEvent): void => {
        if (event.key === null || event.key === recentStorageKey) {
          onStoreChange();
        }
      };
      const handleLocal = (event: Event): void => {
        const customEvent = event as CustomEvent<string>;
        if (customEvent.detail === recentStorageKey) {
          onStoreChange();
        }
      };
      window.addEventListener('storage', handleStorage);
      window.addEventListener(RECENT_CHANGE_EVENT, handleLocal);
      return () => {
        window.removeEventListener('storage', handleStorage);
        window.removeEventListener(RECENT_CHANGE_EVENT, handleLocal);
      };
    },
    [recentStorageKey],
  );

  const getRecentSnapshot = useCallback(
    () => readRawRecentSnapshot(recentStorageKey),
    [recentStorageKey],
  );
  const rawRecentSnapshot = useSyncExternalStore(
    subscribeRecent,
    getRecentSnapshot,
    getServerRecentSnapshot,
  );
  const recentPages = useMemo(() => parseRecentPages(rawRecentSnapshot), [rawRecentSnapshot]);

  const startIndexFetch = useCallback(
    (forceReload: boolean) => {
      if (staticEntries || !indexUrl) {
        return;
      }
      if (!forceReload && indexLoadStartedRef.current) {
        return;
      }
      indexLoadStartedRef.current = true;

      void (async () => {
        try {
          const response = await fetch(indexUrl);
          if (!response.ok) {
            throw new Error(`HTTP ${String(response.status)}`);
          }
          const payload: unknown = await response.json();
          const parsed = parseSearchIndexPayload(payload);
          if (!parsed) {
            throw new Error('Invalid search index payload');
          }
          setFetchedEntries(parsed);
          setFetchedStatus('ready');
        } catch {
          indexLoadStartedRef.current = false;
          setFetchedStatus('error');
        }
      })();
    },
    [indexUrl, staticEntries],
  );

  const sendWarmup = useCallback(() => {
    if (!semanticEndpoint || hasWarmedUpRef.current) {
      return;
    }
    if (Date.now() < pausedUntilRef.current) {
      return;
    }
    hasWarmedUpRef.current = true;
    const url = buildSemanticUrl({ endpoint: semanticEndpoint, query: '' });
    void fetch(url).catch(() => {
      // Warmup is best-effort and silent.
    });
  }, [semanticEndpoint]);

  // Preload index when search button receives focus/hover.
  useEffect(() => {
    if (controls.searchPreloadVersion <= 0) {
      return;
    }
    startIndexFetch(false);
  }, [controls.searchPreloadVersion, startIndexFetch]);

  // Global Cmd+K / Ctrl+K / '/' shortcuts.
  useEffect(() => {
    const handleGlobalKeyDown = (event: globalThis.KeyboardEvent): void => {
      const isCmdOrCtrlK = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
      if (isCmdOrCtrlK) {
        event.preventDefault();
        if (controls.isSearchOpen) {
          controls.closeSearch();
          return;
        }
        controls.openSearch();
        return;
      }
      const isSlash = event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey;
      if (!isSlash || controls.isSearchOpen) {
        return;
      }
      if (isEditableElement(event.target)) {
        return;
      }
      event.preventDefault();
      controls.openSearch();
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [controls]);

  // Native <dialog> close + backdrop click handlers.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    const handleNativeClose = (): void => {
      controls.closeSearch();
    };

    const handleBackdropClick = (event: globalThis.MouseEvent): void => {
      if (event.target === dialog) {
        controls.closeSearch();
      }
    };

    dialog.addEventListener('close', handleNativeClose);
    dialog.addEventListener('click', handleBackdropClick);
    return () => {
      dialog.removeEventListener('close', handleNativeClose);
      dialog.removeEventListener('click', handleBackdropClick);
    };
  }, [controls]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    if (controls.isSearchOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
      startIndexFetch(false);
      sendWarmup();
      inputRef.current?.focus();
      return;
    }

    if (dialog.open) {
      dialog.close();
    }
    semanticAbortRef.current?.abort();
    semanticAbortRef.current = null;
  }, [controls.isSearchOpen, sendWarmup, startIndexFetch]);

  const keywordResults = useMemo<SearchResults>(() => {
    if (trimmedQuery.length === 0 || indexStatus !== 'ready') {
      return EMPTY_RESULTS;
    }
    return searchKeyword({ entries, query: trimmedQuery });
  }, [entries, indexStatus, trimmedQuery]);

  // Debounced semantic search with cancellation, timeout, freeze rule, and failure cooldown.
  useEffect(() => {
    semanticAbortRef.current?.abort();
    semanticAbortRef.current = null;

    if (!semanticEndpoint || !controls.isSearchOpen || indexStatus !== 'ready') {
      return;
    }
    if (trimmedQuery.length < minSemanticChars) {
      return;
    }

    let isSuperseded = false;
    let didTimeout = false;

    const debounceTimer = setTimeout(() => {
      if (isSuperseded) {
        return;
      }

      if (Date.now() < pausedUntilRef.current) {
        setIsCooldownActive(true);
        setSemanticFetchState({ query: trimmedQuery, status: 'unavailable' });
        return;
      }

      setIsCooldownActive(false);
      const controller = new AbortController();
      semanticAbortRef.current = controller;
      setSemanticFetchState({ query: trimmedQuery, status: 'pending' });

      const timeoutTimer = setTimeout(() => {
        didTimeout = true;
        controller.abort();
      }, semanticTimeoutMs);

      const url = buildSemanticUrl({ endpoint: semanticEndpoint, query: trimmedQuery });

      void (async () => {
        try {
          const response = await fetch(url, { signal: controller.signal });
          if (!response.ok) {
            throw new Error(`HTTP ${String(response.status)}`);
          }
          const payload: unknown = await response.json();
          const semanticHits = parseSemanticHits(payload);
          if (!semanticHits) {
            throw new Error('Invalid semantic response');
          }
          if (isSuperseded) {
            return;
          }
          consecutiveFailuresRef.current = 0;
          setIsCooldownActive(false);
          setSemanticFetchState({ query: trimmedQuery, status: 'ready' });
          setSemanticOverlay((previous) => {
            const base =
              previous && previous.query === trimmedQuery ? previous.results : keywordResults;
            const merged =
              frozenForQueryRef.current === trimmedQuery
                ? appendFrozenSemanticHits({ current: base, entries, semanticHits })
                : mergeSearchResults({ entries, query: trimmedQuery, semanticHits });
            return { query: trimmedQuery, results: merged };
          });
        } catch {
          if (isSuperseded && !didTimeout) {
            return;
          }
          consecutiveFailuresRef.current += 1;
          if (consecutiveFailuresRef.current >= MAX_SEMANTIC_FAILURES) {
            pausedUntilRef.current = Date.now() + SEMANTIC_COOLDOWN_MS;
            setIsCooldownActive(true);
          }
          setSemanticFetchState({ query: trimmedQuery, status: 'unavailable' });
        } finally {
          clearTimeout(timeoutTimer);
        }
      })();
    }, debounceMs);

    return () => {
      isSuperseded = true;
      clearTimeout(debounceTimer);
      semanticAbortRef.current?.abort();
      semanticAbortRef.current = null;
    };
  }, [
    controls.isSearchOpen,
    debounceMs,
    entries,
    indexStatus,
    keywordResults,
    minSemanticChars,
    semanticEndpoint,
    semanticTimeoutMs,
    trimmedQuery,
  ]);

  const results =
    semanticOverlay && semanticOverlay.query === trimmedQuery
      ? semanticOverlay.results
      : keywordResults;

  const semanticStatus = resolveSemanticStatus({
    semanticEndpoint,
    trimmedQuery,
    minSemanticChars,
    fetchState: semanticFetchState,
    isCooldownActive,
  });

  const flatOptions = useMemo<FlatOption[]>(() => {
    if (trimmedQuery.length === 0) {
      const options: FlatOption[] = [];
      startHereItems.forEach((item, index) => {
        options.push({
          id: `${optionPrefix}-start-${String(index)}`,
          url: item.href,
          title: item.title,
          path: [],
        });
      });
      recentPages.forEach((item, index) => {
        options.push({
          id: `${optionPrefix}-recent-${String(index)}`,
          url: item.url,
          title: item.title,
          path: item.path ?? [],
        });
      });
      return options;
    }

    const options: FlatOption[] = [];
    results.best.forEach((result, index) => {
      options.push({
        id: `${optionPrefix}-best-${String(index)}`,
        url: result.entry.url,
        title: result.entry.title,
        path: result.entry.path,
      });
    });
    results.related.forEach((result, index) => {
      options.push({
        id: `${optionPrefix}-related-${String(index)}`,
        url: result.entry.url,
        title: result.entry.title,
        path: result.entry.path,
      });
    });
    return options;
  }, [optionPrefix, recentPages, results.best, results.related, startHereItems, trimmedQuery]);

  const activeIndex = activeState.query === trimmedQuery ? activeState.index : 0;
  const safeActiveIndex =
    flatOptions.length === 0 ? -1 : Math.min(activeIndex, flatOptions.length - 1);
  const activeOption = safeActiveIndex >= 0 ? flatOptions[safeActiveIndex] : undefined;

  const handleOptionActivate = useCallback(
    (option: FlatOption, event: MouseEvent<HTMLAnchorElement>) => {
      recordRecentPage({
        storageKey: recentStorageKey,
        page: { title: option.title, url: option.url, path: option.path },
      });
      if (isModifiedLinkClick(event)) {
        return;
      }
      controls.closeSearch();
    },
    [controls, recentStorageKey],
  );

  const handleInputKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        frozenForQueryRef.current = trimmedQuery;
        const next = computeNextActiveIndex({
          current: activeIndex,
          delta: 1,
          count: flatOptions.length,
        });
        setActiveState({ query: trimmedQuery, index: next });
        const nextOpt = flatOptions[next];
        if (nextOpt) {
          document.getElementById(nextOpt.id)?.scrollIntoView({ block: 'nearest' });
        }
        return;
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        frozenForQueryRef.current = trimmedQuery;
        const next = computeNextActiveIndex({
          current: activeIndex,
          delta: -1,
          count: flatOptions.length,
        });
        setActiveState({ query: trimmedQuery, index: next });
        const nextOpt = flatOptions[next];
        if (nextOpt) {
          document.getElementById(nextOpt.id)?.scrollIntoView({ block: 'nearest' });
        }
        return;
      }

      if (event.key === 'Enter' && activeOption) {
        event.preventDefault();
        document.getElementById(activeOption.id)?.click();
      }
    },
    [activeIndex, activeOption, flatOptions, trimmedQuery],
  );

  const handlePointerFreeze = useCallback(() => {
    frozenForQueryRef.current = trimmedQuery;
  }, [trimmedQuery]);

  const handleRetry = useCallback(() => {
    startIndexFetch(true);
  }, [startIndexFetch]);

  const totalHits = results.best.length + results.related.length;
  const statusText = buildStatusText({
    indexStatus,
    trimmedQuery,
    totalHits,
    semanticStatus,
    hasSemanticEndpoint: Boolean(semanticEndpoint),
  });

  const renderResultRow = (options: {
    result: MergedSearchResult;
    flatIndex: number;
  }): ReactElement => {
    const option = flatOptions[options.flatIndex];
    const optionId = option?.id ?? `${optionPrefix}-row-${String(options.flatIndex)}`;
    const isSelected = options.flatIndex === safeActiveIndex;
    const isSemanticOnly = options.result.source === 'semantic';
    const { entry } = options.result;

    return (
      <DocsLink
        key={optionId}
        id={optionId}
        to={entry.url}
        // SPEC A6 + WAI-ARIA Combobox APG: options are real links so middle-click opens a new tab.
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="option"
        aria-selected={isSelected}
        className="dk-hit"
        onMouseEnter={() => {
          frozenForQueryRef.current = trimmedQuery;
          setActiveState({ query: trimmedQuery, index: options.flatIndex });
        }}
        onClick={(event) => {
          if (option) {
            handleOptionActivate(option, event);
          }
        }}
      >
        <DocsIcon name={entryKindIcon(entry.kind)} />
        <div>
          <div className="dk-hit-title">
            {renderHighlightedText({
              text: entry.title,
              terms: options.result.matchedTerms,
              shouldHighlight: !isSemanticOnly,
            })}
          </div>
          {entry.path.length > 0 ? (
            <div className="dk-hit-path">{entry.path.join(' / ')}</div>
          ) : null}
          {entry.text.length > 0 ? (
            <div className="dk-hit-text">
              {renderHighlightedText({
                text: entry.text,
                terms: options.result.matchedTerms,
                shouldHighlight: !isSemanticOnly,
              })}
            </div>
          ) : null}
        </div>
        {isSemanticOnly ? <span className="dk-tag">Related</span> : null}
      </DocsLink>
    );
  };

  const renderBody = (): ReactElement => {
    if (indexStatus === 'error') {
      return (
        <div className="dk-search-empty">
          <p>Search did not load.</p>
          <button type="button" className="dk-btn" onClick={handleRetry}>
            Retry
          </button>
        </div>
      );
    }

    if (trimmedQuery.length === 0) {
      if (startHereItems.length === 0 && recentPages.length === 0) {
        return <div className="dk-search-empty">Type to search documentation.</div>;
      }
      return (
        <>
          {startHereItems.length > 0 ? (
            <>
              <div className="dk-search-group" aria-hidden="true">
                Start here
              </div>
              {startHereItems.map((item, index) => {
                const option = flatOptions[index];
                const optionId = option?.id ?? `${optionPrefix}-start-${String(index)}`;
                return (
                  <DocsLink
                    key={optionId}
                    id={optionId}
                    to={item.href}
                    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
                    role="option"
                    aria-selected={index === safeActiveIndex}
                    className="dk-hit"
                    onMouseEnter={() => {
                      frozenForQueryRef.current = trimmedQuery;
                      setActiveState({ query: trimmedQuery, index });
                    }}
                    onClick={(event) => {
                      if (option) {
                        handleOptionActivate(option, event);
                      }
                    }}
                  >
                    <DocsIcon name="page" />
                    <div>
                      <div className="dk-hit-title">{item.title}</div>
                      {item.description ? (
                        <div className="dk-hit-text">{item.description}</div>
                      ) : null}
                    </div>
                  </DocsLink>
                );
              })}
            </>
          ) : null}
          {recentPages.length > 0 ? (
            <>
              <div className="dk-search-group" aria-hidden="true">
                Recent
              </div>
              {recentPages.map((item, index) => {
                const flatIndex = startHereItems.length + index;
                const option = flatOptions[flatIndex];
                const optionId = option?.id ?? `${optionPrefix}-recent-${String(index)}`;
                return (
                  <DocsLink
                    key={optionId}
                    id={optionId}
                    to={item.url}
                    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
                    role="option"
                    aria-selected={flatIndex === safeActiveIndex}
                    className="dk-hit"
                    onMouseEnter={() => {
                      frozenForQueryRef.current = trimmedQuery;
                      setActiveState({ query: trimmedQuery, index: flatIndex });
                    }}
                    onClick={(event) => {
                      if (option) {
                        handleOptionActivate(option, event);
                      }
                    }}
                  >
                    <DocsIcon name="page" />
                    <div>
                      <div className="dk-hit-title">{item.title}</div>
                      {item.path && item.path.length > 0 ? (
                        <div className="dk-hit-path">{item.path.join(' / ')}</div>
                      ) : null}
                    </div>
                  </DocsLink>
                );
              })}
            </>
          ) : null}
        </>
      );
    }

    if (totalHits === 0) {
      if (semanticStatus === 'pending') {
        return <div className="dk-search-empty">Looking for related pages...</div>;
      }
      return (
        <div className="dk-search-empty">
          No page matches &ldquo;{trimmedQuery}&rdquo;. Try one word, or a command name.
        </div>
      );
    }

    const relatedHeading = results.best.length > 0 ? 'Also related' : 'Closest pages';

    return (
      <>
        {results.best.length > 0 ? (
          <>
            <div className="dk-search-group" aria-hidden="true">
              Best matches
            </div>
            {results.best.map((result, index) =>
              renderResultRow({ result, flatIndex: index }),
            )}
          </>
        ) : null}
        {results.related.length > 0 ? (
          <>
            <div className="dk-search-group" aria-hidden="true">
              {relatedHeading}
            </div>
            {results.related.map((result, index) =>
              renderResultRow({
                result,
                flatIndex: results.best.length + index,
              }),
            )}
          </>
        ) : null}
      </>
    );
  };

  return (
    <dialog
      ref={dialogRef}
      className="dk-search"
      data-dk="frame"
      aria-label="Search documentation"
    >
      <div className="dk-search-top">
        <DocsIcon name="search" />
        <input
          ref={inputRef}
          type="search"
          className="dk-search-input"
          role="combobox"
          aria-label="Search documentation"
          aria-autocomplete="list"
          aria-expanded={flatOptions.length > 0}
          aria-controls={listboxId}
          aria-activedescendant={activeOption?.id}
          placeholder={resolvedPlaceholder}
          maxLength={MAX_QUERY_LENGTH}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={handleInputKeyDown}
        />
        <button
          type="button"
          className="dk-btn"
          data-variant="bare"
          aria-label="Close search"
          onClick={controls.closeSearch}
        >
          <DocsIcon name="close" />
        </button>
      </div>

      {/* SPEC A6 + WAI-ARIA Combobox APG: listbox contains link options controlled via aria-activedescendant. */}
      <div
        id={listboxId}
        className="dk-search-list"
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="listbox"
        tabIndex={-1}
        aria-label="Search results"
        onMouseMove={handlePointerFreeze}
      >
        {renderBody()}
      </div>

      <div className="dk-search-foot">
        {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role */}
        <span role="status">{statusText}</span>
        <span className="dk-search-keys">
          <kbd className="dk-kbd">↑↓</kbd> navigate <kbd className="dk-kbd">↵</kbd> open{' '}
          <kbd className="dk-kbd">Esc</kbd> close
        </span>
      </div>
    </dialog>
  );
}
