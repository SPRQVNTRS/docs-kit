import {
  ViewTransition,
  createContext,
  createElement,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import type {
  ComponentType,
  MouseEventHandler,
  ReactElement,
  ReactNode,
  ViewTransitionProps,
} from 'react';
import type { DocsConfig } from '../shared/types.js';
import { DocsIconsContext, useDocsIcons } from './icons.js';
import type { DocsIconsMap } from './icons.js';

export { useDocsIcons };

export interface DocsLinkProps {
  to: string;
  className?: string;
  children?: ReactNode;
  'aria-current'?: 'page' | 'location' | true | undefined;
  rel?: string;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  id?: string;
  role?: string;
  'aria-selected'?: boolean;
  onMouseEnter?: MouseEventHandler<HTMLAnchorElement>;
  'data-n'?: string;
  'data-kind'?: string;
}

export type DocsLinkComponent = ComponentType<DocsLinkProps>;

export interface DocsControls {
  isSearchOpen: boolean;
  openSearch: () => void;
  closeSearch: () => void;
  isDrawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  searchPreloadVersion: number;
  requestSearchPreload: () => void;
  visibleRefGroupIds: ReadonlySet<string> | null;
  setVisibleRefGroupIds: (ids: ReadonlySet<string> | null) => void;
}

export interface DocsProviderProps {
  config: DocsConfig;
  icons?: DocsIconsMap;
  brandMark?: ReactNode;
  Link?: DocsLinkComponent;
  currentPath?: string;
  children: ReactNode;
}

export interface DocsViewTransitionProps extends ViewTransitionProps {
  children: ReactNode;
}

const EXTERNAL_PROTOCOL_RE = /^[a-z][a-z0-9+.-]*:/i;

const DocsConfigContext = createContext<DocsConfig | null>(null);
const DocsControlsContext = createContext<DocsControls | null>(null);
const DocsLinkImplContext = createContext<DocsLinkComponent | null>(null);
const DocsBrandMarkContext = createContext<ReactNode>(null);
const DocsCurrentPathContext = createContext<string | undefined>(undefined);

function isNativeAnchorTarget(href: string): boolean {
  if (href.startsWith('#')) {
    return true;
  }
  if (href.startsWith('//')) {
    return true;
  }
  return EXTERNAL_PROTOCOL_RE.test(href);
}

function areRefGroupSetsEqual(
  a: ReadonlySet<string> | null,
  b: ReadonlySet<string> | null,
): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b || a.size !== b.size) {
    return false;
  }
  for (const value of a) {
    if (!b.has(value)) {
      return false;
    }
  }
  return true;
}

export function DocsLink(props: DocsLinkProps): ReactElement {
  const customLink = useContext(DocsLinkImplContext);
  const { to, children, ...rest } = props;

  if (!customLink || isNativeAnchorTarget(to)) {
    return (
      <a href={to} {...rest}>
        {children}
      </a>
    );
  }

  return createElement(customLink, { ...rest, to }, children);
}

export function DocsProvider({
  config,
  icons,
  brandMark = null,
  Link,
  currentPath,
  children,
}: DocsProviderProps): ReactElement {
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [searchPreloadVersion, setSearchPreloadVersion] = useState(0);
  const [visibleRefGroupIds, setVisibleRefGroupIdsState] =
    useState<ReadonlySet<string> | null>(null);

  const openSearch = useCallback(() => {
    setIsDrawerOpen(false);
    setIsSearchOpen(true);
  }, []);

  const closeSearch = useCallback(() => {
    setIsSearchOpen(false);
  }, []);

  const openDrawer = useCallback(() => {
    setIsSearchOpen(false);
    setIsDrawerOpen(true);
  }, []);

  const closeDrawer = useCallback(() => {
    setIsDrawerOpen(false);
  }, []);

  const requestSearchPreload = useCallback(() => {
    setSearchPreloadVersion((current) => (current === 0 ? 1 : current));
  }, []);

  const setVisibleRefGroupIds = useCallback((next: ReadonlySet<string> | null) => {
    setVisibleRefGroupIdsState((prev) => (areRefGroupSetsEqual(prev, next) ? prev : next));
  }, []);

  const controls = useMemo<DocsControls>(
    () => ({
      isSearchOpen,
      openSearch,
      closeSearch,
      isDrawerOpen,
      openDrawer,
      closeDrawer,
      searchPreloadVersion,
      requestSearchPreload,
      visibleRefGroupIds,
      setVisibleRefGroupIds,
    }),
    [
      isSearchOpen,
      openSearch,
      closeSearch,
      isDrawerOpen,
      openDrawer,
      closeDrawer,
      searchPreloadVersion,
      requestSearchPreload,
      visibleRefGroupIds,
      setVisibleRefGroupIds,
    ],
  );

  const resolvedIcons = useMemo<DocsIconsMap>(() => icons ?? {}, [icons]);

  return (
    <DocsConfigContext.Provider value={config}>
      <DocsIconsContext.Provider value={resolvedIcons}>
        <DocsLinkImplContext.Provider value={Link ?? null}>
          <DocsBrandMarkContext.Provider value={brandMark}>
            <DocsCurrentPathContext.Provider value={currentPath}>
              <DocsControlsContext.Provider value={controls}>
                {children}
              </DocsControlsContext.Provider>
            </DocsCurrentPathContext.Provider>
          </DocsBrandMarkContext.Provider>
        </DocsLinkImplContext.Provider>
      </DocsIconsContext.Provider>
    </DocsConfigContext.Provider>
  );
}

export function DocsViewTransition({ children, ...rest }: DocsViewTransitionProps): ReactElement {
  return <ViewTransition {...rest}>{children}</ViewTransition>;
}

export function useDocsConfig(): DocsConfig {
  const config = useContext(DocsConfigContext);
  if (!config) {
    throw new Error('useDocsConfig must be used inside a <DocsProvider>.');
  }
  return config;
}

export function useOptionalDocsConfig(): DocsConfig | null {
  return useContext(DocsConfigContext);
}

export function useDocsControls(): DocsControls {
  const controls = useContext(DocsControlsContext);
  if (!controls) {
    throw new Error('useDocsControls must be used inside a <DocsProvider>.');
  }
  return controls;
}

export function useOptionalDocsControls(): DocsControls | null {
  return useContext(DocsControlsContext);
}

export function useDocsLink(): DocsLinkComponent {
  return DocsLink;
}

export function useDocsBrandMark(): ReactNode {
  return useContext(DocsBrandMarkContext);
}

export function useDocsCurrentPath(): string | undefined {
  return useContext(DocsCurrentPathContext);
}
