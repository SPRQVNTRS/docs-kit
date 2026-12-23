import { createContext, useContext } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { IconName } from '../shared/types.js';

export type DocsIconRenderer = (props: { className?: string }) => ReactNode;

export type DocsIconsMap = Partial<Record<IconName, DocsIconRenderer>>;

export interface DocsIconProps {
  name: IconName;
  className?: string;
}

export const DocsIconsContext = createContext<DocsIconsMap>({});

export function useDocsIcons(): DocsIconsMap {
  return useContext(DocsIconsContext);
}

function mergeIconClassName(className?: string): string {
  if (!className) {
    return 'dk-ico';
  }
  return `dk-ico ${className}`;
}

interface SvgFrameProps {
  className?: string;
  children: ReactNode;
}

function SvgFrame({ className, children }: SvgFrameProps): ReactElement {
  return (
    <svg
      className={mergeIconClassName(className)}
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
      strokeLinejoin="miter"
    >
      {children}
    </svg>
  );
}

export const DEFAULT_ICONS: Readonly<Record<IconName, DocsIconRenderer>> = {
  search: ({ className }) => (
    <SvgFrame className={className}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5L20.5 20.5" />
    </SvgFrame>
  ),
  menu: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M3.5 6.5H20.5" />
      <path d="M3.5 12H20.5" />
      <path d="M3.5 17.5H20.5" />
    </SvgFrame>
  ),
  close: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M5.5 5.5L18.5 18.5" />
      <path d="M18.5 5.5L5.5 18.5" />
    </SvgFrame>
  ),
  copy: ({ className }) => (
    <SvgFrame className={className}>
      <rect x="8.5" y="8.5" width="11.5" height="11.5" />
      <path d="M15.5 8.5V4H4V15.5H8.5" />
    </SvgFrame>
  ),
  check: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M4.5 12.5L9.5 17.5L19.5 6.5" />
    </SvgFrame>
  ),
  chevron: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M6 9L12 15L18 9" />
    </SvgFrame>
  ),
  sun: ({ className }) => (
    <SvgFrame className={className}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5V5" />
      <path d="M12 19V21.5" />
      <path d="M2.5 12H5" />
      <path d="M19 12H21.5" />
      <path d="M5.3 5.3L7.1 7.1" />
      <path d="M16.9 16.9L18.7 18.7" />
      <path d="M18.7 5.3L16.9 7.1" />
      <path d="M7.1 16.9L5.3 18.7" />
    </SvgFrame>
  ),
  moon: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5A8 8 0 1 0 19.5 14.5Z" />
    </SvgFrame>
  ),
  system: ({ className }) => (
    <SvgFrame className={className}>
      <rect x="3" y="4" width="18" height="12.5" />
      <path d="M8.5 20H15.5" />
      <path d="M12 16.5V20" />
    </SvgFrame>
  ),
  info: ({ className }) => (
    <SvgFrame className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11V16" />
      <path d="M12 8H12.01" />
    </SvgFrame>
  ),
  tip: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M12 3.5L14.5 9.5L20.5 12L14.5 14.5L12 20.5L9.5 14.5L3.5 12L9.5 9.5Z" />
    </SvgFrame>
  ),
  warning: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M12 4L21 19.5H3Z" />
      <path d="M12 10V14" />
      <path d="M12 16.75H12.01" />
    </SvgFrame>
  ),
  danger: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M8.25 3.5H15.75L20.5 8.25V15.75L15.75 20.5H8.25L3.5 15.75V8.25Z" />
      <path d="M9.5 9.5L14.5 14.5" />
      <path d="M14.5 9.5L9.5 14.5" />
    </SvgFrame>
  ),
  seal: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M12 3L14.5 5H18V8.5L20 11L18 13.5V17H14.5L12 19L9.5 17H6V13.5L4 11L6 8.5V5H9.5Z" />
      <circle cx="12" cy="11" r="3" />
      <path d="M9 17.5L8 21.5L12 19.5L16 21.5L15 17.5" />
    </SvgFrame>
  ),
  terminal: ({ className }) => (
    <SvgFrame className={className}>
      <rect x="3" y="4.5" width="18" height="15" />
      <path d="M7.5 9.5L10.5 12L7.5 14.5" />
      <path d="M12.5 14.5H16.5" />
    </SvgFrame>
  ),
  protocol: ({ className }) => (
    <SvgFrame className={className}>
      <rect x="3.5" y="4.5" width="6" height="6" />
      <rect x="14.5" y="13.5" width="6" height="6" />
      <path d="M9.5 7.5H17.5V13.5" />
      <path d="M14.5 16.5H6.5V10.5" />
    </SvgFrame>
  ),
  anchor: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M10 14L14 10" />
      <path d="M8.5 10.5L6 13A3.5 3.5 0 0 0 11 18L13.5 15.5" />
      <path d="M15.5 13.5L18 11A3.5 3.5 0 0 0 13 6L10.5 8.5" />
    </SvgFrame>
  ),
  external: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M14 4.5H19.5V10" />
      <path d="M11 13L19.5 4.5" />
      <path d="M18.5 14V19.5H4.5V5.5H10" />
    </SvgFrame>
  ),
  arrow: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M4.5 12H19.5" />
      <path d="M13.5 6L19.5 12L13.5 18" />
    </SvgFrame>
  ),
  page: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M6 3.5H14L18.5 8V20.5H6Z" />
      <path d="M14 3.5V8H18.5" />
      <path d="M9 12H15.5" />
      <path d="M9 15.5H13.5" />
    </SvgFrame>
  ),
  hash: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M9.5 4.5L7.5 19.5" />
      <path d="M16.5 4.5L14.5 19.5" />
      <path d="M4.5 9.5H19.5" />
      <path d="M3.5 14.5H18.5" />
    </SvgFrame>
  ),
  table: ({ className }) => (
    <SvgFrame className={className}>
      <rect x="3.5" y="4.5" width="17" height="15" />
      <path d="M3.5 9.5H20.5" />
      <path d="M3.5 14.5H20.5" />
      <path d="M9.5 9.5V19.5" />
    </SvgFrame>
  ),
  play: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M7.5 5.5L18.5 12L7.5 18.5Z" />
    </SvgFrame>
  ),
  pause: ({ className }) => (
    <SvgFrame className={className}>
      <rect x="6.5" y="5" width="3.5" height="14" />
      <rect x="14" y="5" width="3.5" height="14" />
    </SvgFrame>
  ),
  halt: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M8.25 3.5H15.75L20.5 8.25V15.75L15.75 20.5H8.25L3.5 15.75V8.25Z" />
      <path d="M8.5 12H15.5" />
    </SvgFrame>
  ),
  person: ({ className }) => (
    <SvgFrame className={className}>
      <circle cx="12" cy="7.5" r="3.5" />
      <path d="M5 20V16.5L8 14H16L19 16.5V20" />
    </SvgFrame>
  ),
  phone: ({ className }) => (
    <SvgFrame className={className}>
      <rect x="6.5" y="3" width="11" height="18" />
      <path d="M10 6H14" />
      <path d="M10.5 18H13.5" />
    </SvgFrame>
  ),
  qr: ({ className }) => (
    <SvgFrame className={className}>
      <rect x="4" y="4" width="6" height="6" />
      <rect x="14" y="4" width="6" height="6" />
      <rect x="4" y="14" width="6" height="6" />
      <path d="M14 14H17V17H14Z" />
      <path d="M19.5 14V19.5H14" />
    </SvgFrame>
  ),
  globe: ({ className }) => (
    <SvgFrame className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12H20.5" />
      <path d="M12 3.5C9.5 6.2 8.5 9 8.5 12C8.5 15 9.5 17.8 12 20.5C14.5 17.8 15.5 15 15.5 12C15.5 9 14.5 6.2 12 3.5Z" />
    </SvgFrame>
  ),
  gear: ({ className }) => (
    <SvgFrame className={className}>
      <circle cx="12" cy="12" r="3.25" />
      <path d="M10.5 3.5H13.5L14.25 6.2L16.5 7.15L18.95 5.75L21.05 7.85L19.65 10.3L20.6 12.55L20.5 13.5L19.65 13.7L21.05 16.15L18.95 18.25L16.5 16.85L14.25 17.8L13.5 20.5H10.5L9.75 17.8L7.5 16.85L5.05 18.25L2.95 16.15L4.35 13.7L3.4 11.45L4.35 10.3L2.95 7.85L5.05 5.75L7.5 7.15L9.75 6.2Z" />
    </SvgFrame>
  ),
  send: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M3.5 11L20.5 4L14 20.5L11 13Z" />
      <path d="M20.5 4L11 13" />
    </SvgFrame>
  ),
  script: ({ className }) => (
    <SvgFrame className={className}>
      <path d="M5.5 3.5H14.5L18.5 7.5V20.5H5.5Z" />
      <path d="M14.5 3.5V7.5H18.5" />
      <path d="M9 12L11 14L9 16" />
      <path d="M13 16H15.5" />
    </SvgFrame>
  ),
};

export function DocsIcon({ name, className }: DocsIconProps): ReactNode {
  const customIcons = useDocsIcons();
  const customRenderer = customIcons[name];
  if (customRenderer) {
    return customRenderer({ className });
  }
  const fallbackRenderer = DEFAULT_ICONS[name];
  return fallbackRenderer({ className });
}
