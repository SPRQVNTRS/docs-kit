import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactElement, ReactNode, SyntheticEvent } from 'react';
import type { NavGroup, PageLink, PageMeta, TocItem } from '../shared/types.js';
import { initReveal } from '../topology/index.js';
import { copyTextToClipboard } from './clipboard.js';
import {
  DocsLink,
  useDocsBrandMark,
  useDocsConfig,
  useDocsControls,
  useDocsCurrentPath,
  useOptionalDocsConfig,
  useOptionalDocsControls,
} from './context.js';
import { DocsIcon } from './icons.js';
import { SearchDialog } from './search-dialog.js';
import { MotionToggle, ThemeToggle } from './theme.js';

const DEFAULT_SIDEBAR_STORAGE_KEY = 'dk-sidebar';
const SIDEBAR_CHANGE_EVENT = 'dk-sidebar-change';
const COPY_STATUS_RESET_MS = 2000;
const SCROLL_SPY_VIEWPORT_RATIO = 0.3;
const BOTTOM_THRESHOLD_PX = 4;

function normalizeRoute(route: string): string {
  const withoutHash = route.split('#')[0] ?? route;
  const withoutQuery = withoutHash.split('?')[0] ?? withoutHash;
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery || '/';
}

function isRouteMatch(options: { href: string; currentRoute: string }): boolean {
  return normalizeRoute(options.href) === normalizeRoute(options.currentRoute);
}

function isHeaderLinkActive(options: { href: string; currentRoute?: string }): boolean {
  if (!options.currentRoute) {
    return false;
  }
  const target = normalizeRoute(options.href);
  const current = normalizeRoute(options.currentRoute);
  if (target === '/') {
    return current === '/';
  }
  return current === target || current.startsWith(`${target}/`);
}

function readRawSidebarSnapshot(storageKey: string): string {
  if (typeof window === 'undefined') {
    return '{}';
  }
  try {
    return window.sessionStorage.getItem(storageKey) ?? '{}';
  } catch {
    return '{}';
  }
}

function getServerSidebarSnapshot(): string {
  return '{}';
}

function parseSidebarState(raw: string): Record<string, boolean> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'boolean') {
        result[key] = value;
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeSidebarState(options: {
  storageKey: string;
  state: Record<string, boolean>;
}): void {
  try {
    window.sessionStorage.setItem(options.storageKey, JSON.stringify(options.state));
  } catch {
    // Ignore sessionStorage errors in restricted browsing contexts.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SIDEBAR_CHANGE_EVENT, { detail: options.storageKey }));
  }
}

/* ---------- DocsHeader ---------- */

export interface DocsHeaderProps {
  currentRoute?: string;
  includeSkipLink?: boolean;
}

export function DocsHeader({
  currentRoute,
  includeSkipLink = true,
}: DocsHeaderProps): ReactElement {
  const config = useDocsConfig();
  const controls = useDocsControls();
  const brandMark = useDocsBrandMark();
  const contextPath = useDocsCurrentPath();
  const effectiveRoute = currentRoute ?? contextPath;

  return (
    <>
      {includeSkipLink ? (
        <a className="dk-skip" href="#dk-main">
          Skip to content
        </a>
      ) : null}
      <header className="dk-header">
        <div className="dk-header-in">
          <button
            type="button"
            className="dk-btn dk-menu-btn"
            data-variant="bare"
            aria-label="Open navigation menu"
            aria-expanded={controls.isDrawerOpen}
            onClick={controls.openDrawer}
          >
            <DocsIcon name="menu" />
          </button>

          <DocsLink className="dk-brand" to={config.homeHref ?? '/'}>
            {brandMark}
            <span>{config.name}</span>
          </DocsLink>

          {config.version ? (
            config.changelogHref ? (
              <DocsLink className="dk-pill" to={config.changelogHref}>
                {config.version}
              </DocsLink>
            ) : (
              <span className="dk-pill">{config.version}</span>
            )
          ) : null}

          {config.headerLinks && config.headerLinks.length > 0 ? (
            <nav className="dk-header-nav" aria-label="Primary">
              {config.headerLinks.map((link) => {
                const isCurrent =
                  !link.external &&
                  isHeaderLinkActive({ href: link.href, currentRoute: effectiveRoute });
                return (
                  <DocsLink
                    key={link.href}
                    to={link.href}
                    aria-current={isCurrent ? 'page' : undefined}
                    rel={link.external ? 'noopener noreferrer' : undefined}
                  >
                    {link.label}
                  </DocsLink>
                );
              })}
            </nav>
          ) : null}

          <div className="dk-header-end">
            <button
              type="button"
              className="dk-search-btn"
              data-open=""
              aria-label="Search documentation"
              onFocus={controls.requestSearchPreload}
              onMouseEnter={controls.requestSearchPreload}
              onClick={controls.openSearch}
            >
              <DocsIcon name="search" />
              <span>{config.search?.placeholder ?? 'Search docs…'}</span>
              <kbd className="dk-kbd" aria-hidden="true">
                ⌘K
              </kbd>
            </button>
            <MotionToggle />
            <ThemeToggle />
          </div>
        </div>
      </header>
    </>
  );
}

/* ---------- DocsSidebar ---------- */

export interface DocsSidebarProps {
  nav: readonly NavGroup[];
  currentRoute: string;
  onNavigate?: () => void;
}

export function DocsSidebar({
  nav,
  currentRoute,
  onNavigate,
}: DocsSidebarProps): ReactElement {
  const config = useOptionalDocsConfig();
  const storageKey = config?.sidebarStorageKey ?? DEFAULT_SIDEBAR_STORAGE_KEY;

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === 'undefined') {
        return () => {};
      }
      const handleLocalChange = (event: Event): void => {
        const customEvent = event as CustomEvent<string>;
        if (customEvent.detail === storageKey) {
          onStoreChange();
        }
      };
      window.addEventListener(SIDEBAR_CHANGE_EVENT, handleLocalChange);
      return () => {
        window.removeEventListener(SIDEBAR_CHANGE_EVENT, handleLocalChange);
      };
    },
    [storageKey],
  );

  const getSnapshot = useCallback(() => readRawSidebarSnapshot(storageKey), [storageKey]);
  const rawSnapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSidebarSnapshot);
  const groupOpenMap = useMemo(() => parseSidebarState(rawSnapshot), [rawSnapshot]);

  const handleGroupToggle = useCallback(
    (options: {
      groupId: string;
      isCurrentGroup: boolean;
      event: SyntheticEvent<HTMLDetailsElement>;
    }) => {
      const nextOpen = options.event.currentTarget.open;
      if (options.isCurrentGroup && !nextOpen) {
        options.event.currentTarget.open = true;
        return;
      }
      if (options.isCurrentGroup) {
        return;
      }
      if (groupOpenMap[options.groupId] === nextOpen) {
        return;
      }
      const updated = { ...groupOpenMap, [options.groupId]: nextOpen };
      writeSidebarState({ storageKey, state: updated });
    },
    [groupOpenMap, storageKey],
  );

  return (
    <nav className="dk-nav" aria-label="Documentation">
      {nav.map((group) => {
        const isCurrentGroup = group.items.some((item) =>
          isRouteMatch({ href: item.href, currentRoute }),
        );
        const persistedOpen = groupOpenMap[group.id];
        const isOpen = isCurrentGroup ? true : (persistedOpen ?? true);

        return (
          <details
            key={group.id}
            open={isOpen}
            onToggle={(event) =>
              handleGroupToggle({ groupId: group.id, isCurrentGroup, event })
            }
          >
            <summary>
              <span>{group.title}</span>
              <DocsIcon name="chevron" />
            </summary>
            <ul>
              {group.items.map((item) => {
                const isActive = isRouteMatch({ href: item.href, currentRoute });
                return (
                  <li key={item.href}>
                    <DocsLink
                      to={item.href}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={onNavigate}
                    >
                      {item.title}
                    </DocsLink>
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
    </nav>
  );
}

/* ---------- MobileDrawer ---------- */

export interface MobileDrawerProps {
  currentRoute?: string;
}

export function MobileDrawer({ currentRoute }: MobileDrawerProps): ReactElement {
  const config = useDocsConfig();
  const controls = useDocsControls();
  const brandMark = useDocsBrandMark();
  const contextPath = useDocsCurrentPath();
  const effectiveRoute = currentRoute ?? contextPath ?? '/';

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const previousRouteRef = useRef(effectiveRoute);

  useEffect(() => {
    if (previousRouteRef.current === effectiveRoute) {
      return;
    }
    previousRouteRef.current = effectiveRoute;
    controls.closeDrawer();
  }, [controls, effectiveRoute]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    const handleNativeClose = (): void => {
      controls.closeDrawer();
    };

    const handleBackdropClick = (event: globalThis.MouseEvent): void => {
      if (event.target === dialog) {
        controls.closeDrawer();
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
    if (controls.isDrawerOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
      return;
    }
    if (dialog.open) {
      dialog.close();
    }
  }, [controls.isDrawerOpen]);

  return (
    <dialog ref={dialogRef} className="dk-drawer" aria-label="Navigation">
      <div className="dk-drawer-head">
        <div className="dk-brand">
          {brandMark}
          <span>{config.name}</span>
          {config.version ? (
            config.changelogHref ? (
              <DocsLink
                className="dk-pill"
                to={config.changelogHref}
                onClick={controls.closeDrawer}
              >
                {config.version}
              </DocsLink>
            ) : (
              <span className="dk-pill">{config.version}</span>
            )
          ) : null}
        </div>
        <button
          type="button"
          className="dk-btn"
          data-variant="bare"
          aria-label="Close navigation menu"
          onClick={controls.closeDrawer}
        >
          <DocsIcon name="close" />
        </button>
      </div>
      <DocsSidebar
        nav={config.nav}
        currentRoute={effectiveRoute}
        onNavigate={controls.closeDrawer}
      />
      <MotionToggle />
    </dialog>
  );
}

/* ---------- OnThisPage ---------- */

function findActiveHeadingId(items: readonly TocItem[]): string | undefined {
  if (items.length === 0) {
    return undefined;
  }

  const reachedBottom =
    window.scrollY + window.innerHeight >=
    document.documentElement.scrollHeight - BOTTOM_THRESHOLD_PX;
  if (reachedBottom) {
    return items[items.length - 1]?.id;
  }

  const threshold = window.innerHeight * SCROLL_SPY_VIEWPORT_RATIO;
  let active: string | undefined;

  for (const item of items) {
    const element = document.getElementById(item.id);
    if (!element) {
      continue;
    }
    if (element.getBoundingClientRect().top <= threshold) {
      active = item.id;
    }
  }

  return active ?? items[0]?.id;
}

function useActiveHeadingId(items: readonly TocItem[]): string | undefined {
  const [activeId, setActiveId] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (items.length === 0) {
      return;
    }

    let frameId: number | null = null;

    const update = (): void => {
      frameId = null;
      const next = findActiveHeadingId(items);
      setActiveId((current) => (current === next ? current : next));
    };

    const schedule = (): void => {
      if (frameId !== null) {
        return;
      }
      frameId = window.requestAnimationFrame(update);
    };

    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });

    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
    };
  }, [items]);

  if (items.length === 0) {
    return undefined;
  }
  return activeId;
}

export interface OnThisPageProps {
  items: readonly TocItem[];
  variant?: 'both' | 'fold' | 'rail';
}

export function OnThisPage({
  items,
  variant = 'both',
}: OnThisPageProps): ReactElement | null {
  const controls = useOptionalDocsControls();
  const titleId = useId();
  const visibleRefGroupIds = controls?.visibleRefGroupIds ?? null;

  const visibleItems = useMemo(() => {
    if (!visibleRefGroupIds) {
      return items;
    }
    return items.filter((item) => visibleRefGroupIds.has(item.id));
  }, [items, visibleRefGroupIds]);

  const activeId = useActiveHeadingId(visibleItems);

  if (visibleItems.length === 0) {
    return null;
  }

  const renderList = (): ReactElement => (
    <ol>
      {visibleItems.map((item) => (
        <li key={item.id}>
          <a
            href={`#${item.id}`}
            data-depth={item.depth === 3 ? '3' : undefined}
            aria-current={activeId === item.id ? 'location' : undefined}
          >
            {item.text}
          </a>
        </li>
      ))}
    </ol>
  );

  const fold = (
    <details className="dk-toc-fold">
      <summary>On this page</summary>
      <nav aria-label="On this page">{renderList()}</nav>
    </details>
  );

  const rail = (
    <aside className="dk-toc">
      <nav aria-labelledby={titleId}>
        <p id={titleId} className="dk-toc-title">
          On this page
        </p>
        {renderList()}
      </nav>
    </aside>
  );

  switch (variant) {
    case 'fold':
      return fold;
    case 'rail':
      return rail;
    case 'both':
      return (
        <>
          {fold}
          {rail}
        </>
      );
  }
}

/* ---------- CopyMarkdown ---------- */

export interface CopyMarkdownProps {
  markdownUrl?: string;
  markdownSource?: string;
}

type CopyMarkdownState = 'idle' | 'copied' | 'selected' | 'failed';

async function resolveMarkdownText(options: {
  markdownSource?: string;
  markdownUrl?: string;
}): Promise<string> {
  if (options.markdownSource !== undefined) {
    return options.markdownSource;
  }
  if (!options.markdownUrl) {
    throw new Error('No markdown source available');
  }
  const response = await fetch(options.markdownUrl);
  if (!response.ok) {
    throw new Error(`HTTP ${String(response.status)}`);
  }
  return response.text();
}

export function CopyMarkdown({
  markdownUrl,
  markdownSource,
}: CopyMarkdownProps): ReactElement | null {
  const [status, setStatus] = useState<CopyMarkdownState>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const scheduleReset = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      setStatus('idle');
      timerRef.current = null;
    }, COPY_STATUS_RESET_MS);
  }, []);

  const handleCopyMarkdown = useCallback(() => {
    void (async () => {
      try {
        const text = await resolveMarkdownText({ markdownSource, markdownUrl });
        const outcome = await copyTextToClipboard({ text });
        setStatus(outcome);
        scheduleReset();
      } catch {
        setStatus('failed');
        scheduleReset();
      }
    })();
  }, [markdownSource, markdownUrl, scheduleReset]);

  if (!markdownUrl && markdownSource === undefined) {
    return null;
  }

  let buttonText = 'Copy page as Markdown';
  if (status === 'copied') {
    buttonText = 'Copied Markdown';
  }
  if (status === 'selected') {
    buttonText = 'Selected Markdown';
  }
  if (status === 'failed') {
    buttonText = 'Copy failed';
  }

  return (
    <div className="dk-page-tools">
      <button
        type="button"
        className="dk-btn"
        data-variant="bare"
        data-copy-page=""
        onClick={handleCopyMarkdown}
      >
        <DocsIcon name={status === 'copied' ? 'check' : 'copy'} />
        <span>{buttonText}</span>
      </button>
      {markdownUrl ? (
        <a className="dk-btn" data-variant="bare" href={markdownUrl}>
          <DocsIcon name="page" />
          <span>View .md</span>
        </a>
      ) : null}
    </div>
  );
}

/* ---------- Pager ---------- */

function deriveNavNeighbors(options: {
  nav: readonly NavGroup[];
  currentRoute: string;
}): { prev: PageLink | null; next: PageLink | null } {
  const flatItems = options.nav.flatMap((group) => group.items);
  const currentIndex = flatItems.findIndex((item) =>
    isRouteMatch({ href: item.href, currentRoute: options.currentRoute }),
  );
  if (currentIndex < 0) {
    return { prev: null, next: null };
  }
  const prevItem = currentIndex > 0 ? flatItems[currentIndex - 1] : undefined;
  const nextItem =
    currentIndex < flatItems.length - 1 ? flatItems[currentIndex + 1] : undefined;
  return {
    prev: prevItem ? { title: prevItem.title, href: prevItem.href } : null,
    next: nextItem ? { title: nextItem.title, href: nextItem.href } : null,
  };
}

export interface PagerProps {
  prev?: PageLink | null;
  next?: PageLink | null;
  currentRoute?: string;
}

export function Pager({ prev, next, currentRoute }: PagerProps): ReactElement | null {
  const config = useOptionalDocsConfig();
  const contextPath = useDocsCurrentPath();
  const effectiveRoute = currentRoute ?? contextPath;

  const derived = useMemo(() => {
    if (!config || !effectiveRoute) {
      return { prev: null, next: null };
    }
    return deriveNavNeighbors({ nav: config.nav, currentRoute: effectiveRoute });
  }, [config, effectiveRoute]);

  const resolvedPrev = prev === undefined ? derived.prev : prev;
  const resolvedNext = next === undefined ? derived.next : next;

  if (!resolvedPrev && !resolvedNext) {
    return null;
  }

  return (
    <nav className="dk-pager" aria-label="Pagination">
      {resolvedPrev ? (
        <DocsLink to={resolvedPrev.href} rel="prev">
          <span>Previous</span>
          {resolvedPrev.title}
        </DocsLink>
      ) : null}
      {resolvedNext ? (
        <DocsLink to={resolvedNext.href} rel="next">
          <span>Next</span>
          {resolvedNext.title}
        </DocsLink>
      ) : null}
    </nav>
  );
}

/* ---------- DocsFooter ---------- */

export function DocsFooter(): ReactElement | null {
  const config = useDocsConfig();
  const hasLinks = Boolean(config.footerLinks && config.footerLinks.length > 0);
  const hasNote = Boolean(config.footerNote && config.footerNote.length > 0);

  if (!hasLinks && !hasNote) {
    return null;
  }

  return (
    <footer className="dk-footer">
      <div className="dk-footer-in">
        {hasNote ? <span>{config.footerNote}</span> : null}
        {config.footerLinks?.map((link) => (
          <DocsLink
            key={link.href}
            to={link.href}
            rel={link.external ? 'noopener noreferrer' : undefined}
          >
            {link.label}
          </DocsLink>
        ))}
      </div>
    </footer>
  );
}

/* ---------- DocsLayout ---------- */

export interface DocsLayoutProps {
  page: PageMeta;
  width?: 'prose' | 'wide';
  children: ReactNode;
}

export function DocsLayout({
  page,
  width = 'prose',
  children,
}: DocsLayoutProps): ReactElement {
  const config = useDocsConfig();
  const toc = page.toc ?? [];

  useEffect(() => initReveal(), []);

  return (
    <>
      <DocsHeader currentRoute={page.route} />
      <MobileDrawer currentRoute={page.route} />
      <SearchDialog />
      <div className="dk-shell" data-width={width}>
        <aside className="dk-side" aria-label="Sidebar">
          <DocsSidebar nav={config.nav} currentRoute={page.route} />
        </aside>
        <main id="dk-main" className="dk-main">
          <header className="dk-page-head">
            {page.section ? <p className="dk-crumbs">{page.section}</p> : null}
            <h1 className="dk-title">{page.title}</h1>
            {page.description ? <p className="dk-lede">{page.description}</p> : null}
            <CopyMarkdown
              markdownUrl={page.markdownUrl}
              markdownSource={page.markdownSource}
            />
          </header>
          {toc.length > 0 ? <OnThisPage items={toc} variant="fold" /> : null}
          <div className="dk-prose">{children}</div>
          <Pager prev={page.prev} next={page.next} currentRoute={page.route} />
        </main>
        {toc.length > 0 ? <OnThisPage items={toc} variant="rail" /> : null}
      </div>
      <DocsFooter />
    </>
  );
}
