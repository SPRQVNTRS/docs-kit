export { DEFAULT_ICONS, DocsIcon, useDocsIcons } from './icons.js';
export type { DocsIconProps, DocsIconRenderer, DocsIconsMap } from './icons.js';

export {
  DocsLink,
  DocsProvider,
  DocsViewTransition,
  useDocsBrandMark,
  useDocsConfig,
  useDocsControls,
  useDocsCurrentPath,
  useDocsLink,
} from './context.js';
export type {
  DocsControls,
  DocsLinkComponent,
  DocsLinkProps,
  DocsProviderProps,
  DocsViewTransitionProps,
} from './context.js';

export { MotionToggle, ThemeToggle } from './theme.js';
export type { MotionToggleProps, ThemeToggleProps } from './theme.js';

export { copyTextToClipboard } from './clipboard.js';
export type { CopyClipboardOptions, CopyOutcome } from './clipboard.js';

export {
  Callout,
  Chain,
  CodeBlock,
  Command,
  DataTable,
  Diagram,
  DocBlocks,
  InlineSpans,
  Steps,
  Tab,
  Tabs,
  ThemeImage,
} from './blocks.js';
export type {
  CalloutProps,
  ChainItem,
  ChainProps,
  CodeBlockProps,
  CommandProps,
  DataTableCell,
  DataTableHeader,
  DataTableHeaderInput,
  DataTableProps,
  DiagramProps,
  DocBlocksProps,
  InlineSpansProps,
  StepsProps,
  TabProps,
  TabsProps,
  ThemeImageProps,
} from './blocks.js';

export { Topology, TopologyNode, TopologyZone } from './topology.js';
export type {
  TopologyBlockItem,
  TopologyLegendItem,
  TopologyNodeProps,
  TopologyProps,
  TopologyZoneProps,
} from './topology.js';

export { initReveal, mountTopology } from '../topology/index.js';

export {
  CopyMarkdown,
  DocsFooter,
  DocsHeader,
  DocsLayout,
  DocsSidebar,
  MobileDrawer,
  OnThisPage,
  Pager,
} from './layout.js';
export type {
  CopyMarkdownProps,
  DocsHeaderProps,
  DocsLayoutProps,
  DocsSidebarProps,
  MobileDrawerProps,
  OnThisPageProps,
  PagerProps,
} from './layout.js';

export { RefPage } from './ref-page.js';
export type { RefPageProps } from './ref-page.js';

export { SearchDialog } from './search-dialog.js';
export type { SearchDialogProps } from './search-dialog.js';

export type * from '../shared/types.js';
