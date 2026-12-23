import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { CSSProperties, KeyboardEvent, ReactElement, ReactNode, RefObject } from 'react';
import { slugify, spansText } from '../shared/slug.js';
import type {
  Block,
  CalloutKind,
  CalloutTone,
  CodeLine,
  IconName,
  Inline,
} from '../shared/types.js';
import { copyTextToClipboard } from './clipboard.js';
import { DocsLink } from './context.js';
import { DocsIcon } from './icons.js';
import { THEME_INTENT_EVENT } from './theme.js';

const TABS_SYNC_EVENT = 'dk-tabs-sync';
const COPY_DONE_MS = 1800;

interface TabsSyncDetail {
  sync: string;
  value: string;
}

const VALID_INLINE_KINDS = new Set<string>(['text', 'strong', 'em', 'code', 'link', 'break']);

function joinClassNames(options: { base: string; extra?: string }): string {
  if (!options.extra) {
    return options.base;
  }
  return `${options.base} ${options.extra}`;
}

function emptySubscribe(): () => void {
  return () => {};
}

function getClientTrue(): boolean {
  return true;
}

function getServerFalse(): boolean {
  return false;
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

function isInlineNode(value: unknown): value is Inline {
  if (typeof value !== 'object' || value === null || !('kind' in value)) {
    return false;
  }
  const kind = (value as { kind: unknown }).kind;
  return typeof kind === 'string' && VALID_INLINE_KINDS.has(kind);
}

function isInlineArray(value: unknown): value is readonly Inline[] {
  if (!Array.isArray(value) || value.length === 0) {
    return false;
  }
  return value.every((item) => isInlineNode(item));
}

function isExternalUrl(href: string): boolean {
  return href.startsWith('http://') || href.startsWith('https://');
}

type CopyVisualState = 'idle' | 'copied' | 'selected';

interface CopyButtonProps {
  text: string;
  label?: string;
  fallbackRef?: RefObject<HTMLElement | null>;
}

function CopyButton({
  text,
  label = 'Copy code',
  fallbackRef,
}: CopyButtonProps): ReactElement {
  const [visualState, setVisualState] = useState<CopyVisualState>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = useCallback(() => {
    void (async () => {
      const outcome = await copyTextToClipboard({
        text,
        fallbackElement: fallbackRef?.current ?? null,
      });
      if (outcome === 'failed') {
        return;
      }
      setVisualState(outcome);
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        setVisualState('idle');
        timerRef.current = null;
      }, COPY_DONE_MS);
    })();
  }, [fallbackRef, text]);

  const isDone = visualState !== 'idle';
  const doneLabel = visualState === 'selected' ? 'Selected' : 'Copied';

  return (
    <button
      type="button"
      className="dk-copy"
      data-done={isDone ? '' : undefined}
      aria-label={isDone ? doneLabel : label}
      onClick={handleCopy}
    >
      <span data-when="idle">
        <DocsIcon name="copy" />
      </span>
      <span data-when="idle">Copy</span>
      <span data-when="done">
        <DocsIcon name="check" />
        {doneLabel}
      </span>
    </button>
  );
}

/* ---------- InlineSpans ---------- */

function inlineSignature(span: Inline): string {
  switch (span.kind) {
    case 'text':
    case 'code':
      return `${span.kind}:${span.text.slice(0, 24)}`;
    case 'strong':
    case 'em':
      return `${span.kind}:${spansText(span.spans).slice(0, 24)}`;
    case 'link':
      return `link:${span.href}`;
    case 'break':
      return 'break';
  }
}

export interface InlineSpansProps {
  spans: readonly Inline[];
}

export function InlineSpans({ spans }: InlineSpansProps): ReactElement {
  const nextKey = createKeyDisambiguator();

  return (
    <>
      {spans.map((span) => {
        const key = nextKey(inlineSignature(span));
        switch (span.kind) {
          case 'text':
            return <Fragment key={key}>{span.text}</Fragment>;
          case 'strong':
            return (
              <strong key={key}>
                <InlineSpans spans={span.spans} />
              </strong>
            );
          case 'em':
            return (
              <em key={key}>
                <InlineSpans spans={span.spans} />
              </em>
            );
          case 'code':
            return <code key={key}>{span.text}</code>;
          case 'link':
            return (
              <DocsLink
                key={key}
                to={span.href}
                rel={isExternalUrl(span.href) ? 'noopener noreferrer' : undefined}
              >
                <InlineSpans spans={span.spans} />
              </DocsLink>
            );
          case 'break':
            return <br key={key} />;
        }
      })}
    </>
  );
}

/* ---------- Callout ---------- */

interface CalloutPreset {
  tone: CalloutTone;
  icon: IconName;
  label: string;
}

function capitalizeWord(word: string): string {
  const trimmed = word.trim();
  if (trimmed.length === 0) {
    return 'Note';
  }
  const first = trimmed.charAt(0).toUpperCase();
  return `${first}${trimmed.slice(1)}`;
}

function resolveCalloutPreset(kind: CalloutKind): CalloutPreset {
  switch (kind) {
    case 'note':
      return { tone: 'info', icon: 'info', label: 'Note' };
    case 'tip':
      return { tone: 'ok', icon: 'tip', label: 'Tip' };
    case 'warning':
      return { tone: 'warn', icon: 'warning', label: 'Warning' };
    case 'danger':
      return { tone: 'danger', icon: 'danger', label: 'Danger' };
    default:
      return { tone: 'info', icon: 'info', label: capitalizeWord(kind) };
  }
}

export interface CalloutProps {
  kind?: CalloutKind;
  tone?: CalloutTone;
  icon?: IconName;
  label?: string;
  children: ReactNode;
}

export function Callout({
  kind = 'note',
  tone,
  icon,
  label,
  children,
}: CalloutProps): ReactElement {
  const preset = resolveCalloutPreset(kind);
  const resolvedTone = tone ?? preset.tone;
  const resolvedIcon = icon ?? preset.icon;
  const resolvedLabel = label ?? preset.label;

  return (
    <aside className="dk-callout" data-tone={resolvedTone}>
      <DocsIcon name={resolvedIcon} />
      <p className="dk-callout-label">{resolvedLabel}</p>
      <div className="dk-callout-body">{children}</div>
    </aside>
  );
}

/* ---------- Command ---------- */

function normalizeSingleCommand(raw: string): string {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join(' ');
}

function renderBreakableCommand(command: string): ReactNode {
  if (!command.includes('/')) {
    return command;
  }
  const segments = command.split('/');
  const nextKey = createKeyDisambiguator();

  return segments.map((segment, index) => {
    const isLast = index === segments.length - 1;
    if (isLast) {
      return <Fragment key={nextKey(`seg:${segment.slice(0, 16)}`)}>{segment}</Fragment>;
    }
    const nextSegment = segments[index + 1] ?? '';
    const shouldInsertBreak = nextSegment.length > 0;
    return (
      <Fragment key={nextKey(`seg:${segment.slice(0, 16)}`)}>
        {segment}/
        {shouldInsertBreak ? <wbr /> : null}
      </Fragment>
    );
  });
}

export interface CommandProps {
  children: string;
  prompt?: string;
}

export function Command({ children, prompt = '$' }: CommandProps): ReactElement {
  const normalized = normalizeSingleCommand(children);
  const codeRef = useRef<HTMLElement | null>(null);

  return (
    <div className="dk-code dk-one">
      <pre>
        <code ref={codeRef}>
          <span className="dk-l" data-prompt={prompt.length > 0 ? prompt : undefined}>
            {renderBreakableCommand(normalized)}
          </span>
        </code>
      </pre>
      <CopyButton text={normalized} label="Copy command" fallbackRef={codeRef} />
    </div>
  );
}

/* ---------- CodeBlock ---------- */

function extractCopyableLinesText(lines: readonly CodeLine[]): string {
  const kept: string[] = [];
  for (const line of lines) {
    if (line.isOutput || line.isNote) {
      continue;
    }
    const text = line.tokens.map((token) => token.text).join('');
    kept.push(text);
  }
  return kept.join('\n');
}

function renderCodeLine(line: CodeLine): ReactElement {
  const nextTokenKey = createKeyDisambiguator();

  return (
    <span
      className="dk-l"
      data-prompt={line.prompt}
      data-out={line.isOutput ? '' : undefined}
      data-note={line.isNote ? '' : undefined}
    >
      {line.tokens.map((token) => {
        const key = nextTokenKey(`${token.kind}:${token.text.slice(0, 16)}`);
        if (token.kind === 'plain') {
          return <Fragment key={key}>{token.text}</Fragment>;
        }
        return (
          <span key={key} className={`dk-t-${token.kind}`}>
            {token.text}
          </span>
        );
      })}
    </span>
  );
}

export interface CodeBlockProps {
  code?: string;
  lines?: readonly CodeLine[];
  lang?: string;
  name?: string;
  children?: string;
}

export function CodeBlock({
  code,
  lines,
  lang,
  name,
  children,
}: CodeBlockProps): ReactElement {
  const rawText = code ?? children ?? '';
  const copyText = lines ? extractCopyableLinesText(lines) : rawText;
  const displayName = name ?? lang ?? '';
  const showHeader = displayName.length > 0 || copyText.length > 0;
  const nextLineKey = createKeyDisambiguator();
  const codeRef = useRef<HTMLElement | null>(null);

  return (
    <div className="dk-code">
      {showHeader ? (
        <div className="dk-code-head">
          <span className="dk-code-name">{displayName}</span>
          {copyText.length > 0 ? <CopyButton text={copyText} fallbackRef={codeRef} /> : null}
        </div>
      ) : null}
      {/* SPEC A5 + WCAG scrollable-region-focusable: multi-line scrolling code blocks take keyboard focus. */}
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <pre tabIndex={0}>
        <code ref={codeRef}>
          {lines
            ? lines.map((line, index) => {
                const lineText = line.tokens.map((token) => token.text).join('');
                const key = nextLineKey(`line:${lineText.slice(0, 24)}`);
                return (
                  <Fragment key={key}>
                    {renderCodeLine(line)}
                    {index < lines.length - 1 ? '\n' : null}
                  </Fragment>
                );
              })
            : rawText}
        </code>
      </pre>
    </div>
  );
}

/* ---------- Tabs & Tab ---------- */

export interface TabProps {
  label: string;
  value?: string;
  children: ReactNode;
}

export function Tab({ children }: TabProps): ReactElement {
  return <>{children}</>;
}

interface ParsedTab {
  label: string;
  value: string;
  content: ReactNode;
}

function collectTabs(children: ReactNode): ParsedTab[] {
  const parsed: ParsedTab[] = [];
  for (const child of Children.toArray(children)) {
    if (!isValidElement<TabProps>(child)) {
      continue;
    }
    if (child.type !== Tab) {
      continue;
    }
    const label = child.props.label;
    const value = child.props.value ?? slugify(label);
    parsed.push({ label, value, content: child.props.children });
  }
  return parsed;
}

function clampTabIndex(options: { index: number; count: number }): number {
  if (options.count <= 0) {
    return 0;
  }
  if (options.index < 0) {
    return 0;
  }
  if (options.index >= options.count) {
    return options.count - 1;
  }
  return options.index;
}

function readSyncedTabValue(sync: string | undefined): string | null {
  if (!sync || typeof window === 'undefined') {
    return null;
  }
  try {
    return window.localStorage.getItem(`dk-tabs:${sync}`);
  } catch {
    return null;
  }
}

function writeSyncedTabValue(options: { sync: string; value: string }): void {
  try {
    window.localStorage.setItem(`dk-tabs:${options.sync}`, options.value);
  } catch {
    // Ignore storage write errors in restricted browsing contexts.
  }
  if (typeof window !== 'undefined') {
    const event = new CustomEvent<TabsSyncDetail>(TABS_SYNC_EVENT, {
      detail: { sync: options.sync, value: options.value },
    });
    window.dispatchEvent(event);
  }
}

function getServerSyncedTabSnapshot(): string | null {
  return null;
}

export interface TabsProps {
  sync?: string;
  defaultIndex?: number;
  children: ReactNode;
}

export function Tabs({ sync, defaultIndex = 0, children }: TabsProps): ReactElement | null {
  const baseId = useId();
  const tabs = useMemo(() => collectTabs(children), [children]);
  const initialIndex = clampTabIndex({ index: defaultIndex, count: tabs.length });
  const [localIndex, setLocalIndex] = useState(initialIndex);
  const tabButtonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const tablistRef = useRef<HTMLDivElement | null>(null);
  const inkRef = useRef<HTMLSpanElement | null>(null);

  const isClient = useSyncExternalStore(emptySubscribe, getClientTrue, getServerFalse);

  const subscribeSync = useCallback(
    (onStoreChange: () => void) => {
      if (!sync || typeof window === 'undefined') {
        return () => {};
      }
      const storageKey = `dk-tabs:${sync}`;
      const handleSyncEvent = (event: Event): void => {
        const customEvent = event as CustomEvent<TabsSyncDetail>;
        if (customEvent.detail?.sync === sync) {
          onStoreChange();
        }
      };
      const handleStorage = (event: StorageEvent): void => {
        if (event.key === null || event.key === storageKey) {
          onStoreChange();
        }
      };
      window.addEventListener(TABS_SYNC_EVENT, handleSyncEvent);
      window.addEventListener('storage', handleStorage);
      return () => {
        window.removeEventListener(TABS_SYNC_EVENT, handleSyncEvent);
        window.removeEventListener('storage', handleStorage);
      };
    },
    [sync],
  );

  const getSyncSnapshot = useCallback(() => readSyncedTabValue(sync), [sync]);

  const syncedValue = useSyncExternalStore(
    subscribeSync,
    getSyncSnapshot,
    getServerSyncedTabSnapshot,
  );

  const syncedIndex = syncedValue
    ? tabs.findIndex((tab) => tab.value === syncedValue)
    : -1;
  const activeIndex = clampTabIndex({
    index: syncedIndex >= 0 ? syncedIndex : localIndex,
    count: tabs.length,
  });

  useEffect(() => {
    const ink = inkRef.current;
    const activeButton = tabButtonRefs.current[activeIndex];
    if (!ink || !activeButton) {
      return;
    }

    const measure = (): void => {
      ink.style.setProperty('--ink-x', `${String(activeButton.offsetLeft)}px`);
      ink.style.setProperty('--ink-w', `${String(activeButton.offsetWidth)}px`);
    };

    measure();

    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(measure);
    observer.observe(activeButton);
    const tablist = tablistRef.current;
    if (tablist) {
      observer.observe(tablist);
    }
    return () => {
      observer.disconnect();
    };
  }, [activeIndex]);

  const selectIndex = useCallback(
    (nextIndex: number) => {
      const clamped = clampTabIndex({ index: nextIndex, count: tabs.length });
      setLocalIndex(clamped);
      const selected = tabs[clamped];
      if (sync && selected) {
        writeSyncedTabValue({ sync, value: selected.value });
      }
    },
    [sync, tabs],
  );

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      if (tabs.length === 0) {
        return;
      }
      let targetIndex: number | null = null;
      switch (event.key) {
        case 'ArrowRight':
          targetIndex = (activeIndex + 1) % tabs.length;
          break;
        case 'ArrowLeft':
          targetIndex = (activeIndex - 1 + tabs.length) % tabs.length;
          break;
        case 'Home':
          targetIndex = 0;
          break;
        case 'End':
          targetIndex = tabs.length - 1;
          break;
        default:
          return;
      }
      event.preventDefault();
      selectIndex(targetIndex);
      const nextButton = tabButtonRefs.current[targetIndex];
      nextButton?.focus();
    },
    [activeIndex, selectIndex, tabs.length],
  );

  if (tabs.length === 0) {
    return null;
  }

  return (
    <div className="dk-tabs">
      <div ref={tablistRef} className="dk-tablist" role="tablist">
        {tabs.map((tab, index) => {
          const isSelected = index === activeIndex;
          return (
            <button
              key={tab.value}
              ref={(node) => {
                tabButtonRefs.current[index] = node;
              }}
              id={`${baseId}-tab-${tab.value}`}
              type="button"
              role="tab"
              className="dk-tab"
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel-${tab.value}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectIndex(index)}
              onKeyDown={handleTabKeyDown}
            >
              {tab.label}
            </button>
          );
        })}
        <span ref={inkRef} className="dk-tab-ink" aria-hidden="true" />
      </div>
      {tabs.map((tab, index) => {
        const isSelected = index === activeIndex;
        return (
          <div
            key={tab.value}
            id={`${baseId}-panel-${tab.value}`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-${tab.value}`}
            data-label={tab.label}
            hidden={isClient && !isSelected}
          >
            {tab.content}
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Steps ---------- */

export interface StepsProps {
  children: ReactNode;
}

export function Steps({ children }: StepsProps): ReactElement {
  return <ol className="dk-steps">{children}</ol>;
}

/* ---------- Chain ---------- */

export interface ChainItem {
  icon?: IconName;
  title: ReactNode;
  description?: ReactNode;
}

export interface ChainProps {
  items?: readonly ChainItem[];
  className?: string;
  children?: ReactNode;
}

function chainItemKeyBase(item: ChainItem): string {
  const titlePart =
    typeof item.title === 'string' || typeof item.title === 'number'
      ? String(item.title).slice(0, 24)
      : 'step';
  return `${item.icon ?? 'arrow'}:${titlePart}`;
}

export function Chain({ items, className, children }: ChainProps): ReactElement {
  const nextKey = createKeyDisambiguator();

  return (
    <ol className={joinClassNames({ base: 'dk-chain', extra: className })}>
      {items?.map((item) => (
        <li key={nextKey(chainItemKeyBase(item))}>
          <span className="dk-chain-mark" aria-hidden="true">
            <DocsIcon name={item.icon ?? 'arrow'} />
          </span>
          <b>{item.title}</b>
          {item.description !== undefined ? <span>{item.description}</span> : null}
        </li>
      ))}
      {children}
    </ol>
  );
}

/* ---------- ThemeImage ---------- */

export interface ThemeImageProps {
  lightSrc: string;
  darkSrc: string;
  lightAvifSrc?: string;
  darkAvifSrc?: string;
  width: number;
  height: number;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
}

export function ThemeImage({
  lightSrc,
  darkSrc,
  lightAvifSrc,
  darkAvifSrc,
  width,
  height,
  alt,
  className,
  loading = 'lazy',
}: ThemeImageProps): ReactElement {
  const [eagerPreload, setEagerPreload] = useState(false);

  useEffect(() => {
    if (eagerPreload || loading === 'eager' || typeof window === 'undefined') {
      return;
    }
    const handleThemeIntent = (): void => {
      setEagerPreload(true);
    };
    window.addEventListener(THEME_INTENT_EVENT, handleThemeIntent, { once: true });
    return () => {
      window.removeEventListener(THEME_INTENT_EVENT, handleThemeIntent);
    };
  }, [eagerPreload, loading]);

  const effectiveLoading: 'lazy' | 'eager' = eagerPreload ? 'eager' : loading;

  return (
    <span className={joinClassNames({ base: 'dk-pic', extra: className })}>
      <picture data-for="light">
        {lightAvifSrc ? <source type="image/avif" srcSet={lightAvifSrc} /> : null}
        <img
          src={lightSrc}
          width={width}
          height={height}
          alt={alt}
          loading={effectiveLoading}
          decoding="async"
        />
      </picture>
      <picture data-for="dark">
        {darkAvifSrc ? <source type="image/avif" srcSet={darkAvifSrc} /> : null}
        <img
          src={darkSrc}
          width={width}
          height={height}
          alt={alt}
          loading={effectiveLoading}
          decoding="async"
        />
      </picture>
    </span>
  );
}

/* ---------- Diagram ---------- */

export interface DiagramProps {
  title: string;
  description: string;
  minWidth?: string;
  frame?: boolean;
  children: ReactNode;
}

export function Diagram({
  title,
  description,
  minWidth,
  frame = true,
  children,
}: DiagramProps): ReactElement {
  const scrollStyle = minWidth
    ? ({ '--dk-figure-min': minWidth } as CSSProperties)
    : undefined;

  return (
    <figure className="dk-figure" data-dk={frame ? 'frame' : undefined} aria-label={title}>
      <div className="dk-figure-scroll" style={scrollStyle}>
        {children}
      </div>
      <figcaption>
        <strong>{title}</strong>
        {description.length > 0 ? `: ${description}` : ''}
      </figcaption>
    </figure>
  );
}

/* ---------- DataTable ---------- */

export type DataTableCell = ReactNode | readonly Inline[];

export interface DataTableHeader {
  label: string;
  content?: ReactNode;
}

export type DataTableHeaderInput = string | DataTableHeader | readonly Inline[];

export interface DataTableProps {
  headers: readonly DataTableHeaderInput[];
  rows: readonly (readonly DataTableCell[])[];
}

function getHeaderLabel(header: DataTableHeaderInput): string {
  if (typeof header === 'string') {
    return header;
  }
  if (isInlineArray(header)) {
    return spansText(header);
  }
  return header.label;
}

function renderHeaderContent(header: DataTableHeaderInput): ReactNode {
  if (typeof header === 'string') {
    return header;
  }
  if (isInlineArray(header)) {
    return <InlineSpans spans={header} />;
  }
  return header.content ?? header.label;
}

function renderTableCell(cell: DataTableCell): ReactNode {
  if (isInlineArray(cell)) {
    return <InlineSpans spans={cell} />;
  }
  return cell;
}

function cellKeyFragment(cell: DataTableCell): string {
  if (typeof cell === 'string' || typeof cell === 'number') {
    return String(cell).slice(0, 24);
  }
  if (isInlineArray(cell)) {
    return spansText(cell).slice(0, 24);
  }
  return 'node';
}

export function DataTable({ headers, rows }: DataTableProps): ReactElement {
  const labels = headers.map((header) => getHeaderLabel(header));
  const nextHeaderKey = createKeyDisambiguator();
  const headerKeys = labels.map((label) => nextHeaderKey(`col:${label}`));
  const nextRowKey = createKeyDisambiguator();

  return (
    <div className="dk-table">
      <table>
        <thead>
          <tr>
            {headers.map((header, index) => (
              <th key={headerKeys[index] ?? 'col'} scope="col">
                {renderHeaderContent(header)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const rowKey = nextRowKey(`row:${cellKeyFragment(row[0])}`);
            const nextCellKey = createKeyDisambiguator();
            return (
              <tr key={rowKey}>
                {row.map((cell, cellIndex) => {
                  const label = labels[cellIndex] ?? '';
                  const cellKey = nextCellKey(`${rowKey}:${label}`);
                  return (
                    <td key={cellKey} data-label={label}>
                      <span>{renderTableCell(cell)}</span>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- DocBlocks ---------- */

type HeadingBlock = Extract<Block, { kind: 'heading' }>;
type ListBlock = Extract<Block, { kind: 'list' }>;

function renderHeadingBlock(block: HeadingBlock): ReactElement {
  const content = (
    <>
      <InlineSpans spans={block.spans} />
      {block.level >= 2 && block.level <= 4 ? (
        <a
          className="dk-anchor"
          href={`#${block.id}`}
          aria-label={`Link to ${block.text}`}
        >
          <DocsIcon name="anchor" />
        </a>
      ) : null}
    </>
  );

  switch (block.level) {
    case 1:
      return <h1 id={block.id}>{content}</h1>;
    case 2:
      return <h2 id={block.id}>{content}</h2>;
    case 3:
      return <h3 id={block.id}>{content}</h3>;
    case 4:
      return <h4 id={block.id}>{content}</h4>;
    case 5:
      return <h5 id={block.id}>{content}</h5>;
    case 6:
      return <h6 id={block.id}>{content}</h6>;
  }
}

function renderListBlock(block: ListBlock): ReactElement {
  const nestedByItem = new Map<number, Block[]>();
  if (block.nested) {
    for (const entry of block.nested) {
      const existing = nestedByItem.get(entry.item);
      if (existing) {
        existing.push(...entry.blocks);
        continue;
      }
      nestedByItem.set(entry.item, [...entry.blocks]);
    }
  }

  const nextItemKey = createKeyDisambiguator();
  const listItems = block.items.map((itemSpans, index) => {
    const nestedBlocks = nestedByItem.get(index);
    const key = nextItemKey(`li:${spansText(itemSpans).slice(0, 32)}`);
    return (
      <li key={key}>
        <InlineSpans spans={itemSpans} />
        {nestedBlocks && nestedBlocks.length > 0 ? <DocBlocks blocks={nestedBlocks} /> : null}
      </li>
    );
  });

  if (block.ordered) {
    return <ol start={block.start}>{listItems}</ol>;
  }
  return <ul>{listItems}</ul>;
}

function blockSignature(block: Block): string {
  switch (block.kind) {
    case 'heading':
      return `h${String(block.level)}:${block.id}`;
    case 'paragraph':
      return `p:${spansText(block.spans).slice(0, 24)}`;
    case 'list':
      return `list:${block.ordered ? 'ol' : 'ul'}:${String(block.items.length)}`;
    case 'code':
      return `code:${block.name ?? block.lang ?? ''}:${block.text.slice(0, 24)}`;
    case 'quote':
      return `quote:${spansText(block.spans).slice(0, 24)}`;
    case 'callout':
      return `callout:${block.calloutKind}:${block.label ?? ''}`;
    case 'table':
      return `table:${String(block.head.length)}x${String(block.rows.length)}`;
    case 'image':
      return `img:${block.src}`;
    case 'hr':
      return 'hr';
  }
}

export interface DocBlocksProps {
  blocks: readonly Block[];
}

export function DocBlocks({ blocks }: DocBlocksProps): ReactElement {
  const nextBlockKey = createKeyDisambiguator();

  return (
    <>
      {blocks.map((block) => {
        const key = nextBlockKey(blockSignature(block));
        switch (block.kind) {
          case 'heading':
            return <Fragment key={key}>{renderHeadingBlock(block)}</Fragment>;
          case 'paragraph':
            return (
              <p key={key}>
                <InlineSpans spans={block.spans} />
              </p>
            );
          case 'list':
            return <Fragment key={key}>{renderListBlock(block)}</Fragment>;
          case 'code':
            return (
              <CodeBlock
                key={key}
                code={block.text}
                lines={block.lines}
                lang={block.lang}
                name={block.name}
              />
            );
          case 'quote':
            return (
              <blockquote key={key}>
                <p>
                  <InlineSpans spans={block.spans} />
                </p>
              </blockquote>
            );
          case 'callout':
            return (
              <Callout
                key={key}
                kind={block.calloutKind}
                tone={block.tone}
                icon={block.icon}
                label={block.label}
              >
                <DocBlocks blocks={block.blocks} />
              </Callout>
            );
          case 'table':
            return <DataTable key={key} headers={block.head} rows={block.rows} />;
          case 'image':
            return <img key={key} src={block.src} alt={block.alt} loading="lazy" />;
          case 'hr':
            return <hr key={key} />;
        }
      })}
    </>
  );
}
