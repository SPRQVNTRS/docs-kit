export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; spans: Inline[] }
  | { kind: 'em'; spans: Inline[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; spans: Inline[]; href: string }
  | { kind: 'break' };

export type CodeTokenKind =
  | 'plain'
  | 'comment'
  | 'command'
  | 'flag'
  | 'string'
  | 'keyword'
  | 'number'
  | 'key'
  | 'ph';

export interface CodeToken {
  kind: CodeTokenKind;
  text: string;
}

export interface CodeLine {
  prompt?: string;
  isOutput?: boolean;
  isNote?: boolean;
  tokens: CodeToken[];
}

export type CalloutTone = 'info' | 'ok' | 'warn' | 'danger';
export type CalloutKind = 'note' | 'tip' | 'warning' | 'danger' | (string & {});

export type IconName =
  | 'search'
  | 'menu'
  | 'close'
  | 'copy'
  | 'check'
  | 'chevron'
  | 'sun'
  | 'moon'
  | 'system'
  | 'info'
  | 'tip'
  | 'warning'
  | 'danger'
  | 'seal'
  | 'terminal'
  | 'protocol'
  | 'anchor'
  | 'external'
  | 'arrow'
  | 'page'
  | 'hash'
  | 'table'
  | 'play'
  | 'pause'
  | 'halt'
  | 'person'
  | 'phone'
  | 'qr'
  | 'globe'
  | 'gear'
  | 'send'
  | 'script';

export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string; id: string; spans: Inline[] }
  | { kind: 'paragraph'; spans: Inline[] }
  | {
      kind: 'list';
      ordered: boolean;
      start?: number;
      items: Inline[][];
      nested?: { item: number; blocks: Block[] }[];
    }
  | { kind: 'code'; lang?: string; name?: string; text: string; lines?: CodeLine[] }
  | { kind: 'quote'; spans: Inline[] }
  | {
      kind: 'callout';
      calloutKind: CalloutKind;
      tone?: CalloutTone;
      label?: string;
      icon?: IconName;
      blocks: Block[];
    }
  | { kind: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { kind: 'image'; src: string; alt: string }
  | { kind: 'hr' };

export interface TocItem {
  id: string;
  text: string;
  depth: 2 | 3;
}

export interface NavItem {
  title: string;
  href: string;
  badge?: string;
}

export interface NavGroup {
  id: string;
  title: string;
  items: NavItem[];
}

export interface HeaderLink {
  label: string;
  href: string;
  external?: boolean;
}

export interface FooterLink {
  label: string;
  href: string;
  external?: boolean;
}

export interface PageLink {
  title: string;
  href: string;
}

export interface PageMeta {
  title: string;
  description?: string;
  section?: string;
  route: string;
  markdownUrl?: string;
  markdownSource?: string;
  toc?: TocItem[];
  prev?: PageLink | null;
  next?: PageLink | null;
}

export type SearchEntryKind = 'page' | 'section' | 'command' | 'tool' | 'setting' | 'table';

export interface SearchEntry {
  id: string;
  url: string;
  title: string;
  path: string[];
  text: string;
  kind: SearchEntryKind;
  names?: string[];
}

export interface SemanticHit {
  id: string;
  score: number;
}

export interface SemanticResponse {
  hits: SemanticHit[];
}

export interface VectorEntry {
  id: string;
  vector: readonly number[] | Float32Array;
}

export interface KeywordMatch {
  entry: SearchEntry;
  score: number;
  isStrong: boolean;
  matchedTerms: string[];
}

export interface MergedSearchResult {
  entry: SearchEntry;
  source: 'keyword' | 'semantic' | 'both';
  matchedTerms: string[];
  score: number;
}

export interface SearchResults {
  best: MergedSearchResult[];
  related: MergedSearchResult[];
}

export interface StartHereItem {
  title: string;
  href: string;
  description?: string;
}

export interface SearchConfig {
  indexUrl?: string;
  entries?: SearchEntry[];
  semanticEndpoint?: string;
  semanticTimeoutMs?: number;
  debounceMs?: number;
  minSemanticChars?: number;
  startHere?: StartHereItem[];
  placeholder?: string;
}

export interface DocsConfig {
  name: string;
  homeHref?: string;
  version?: string;
  changelogHref?: string;
  headerLinks?: HeaderLink[];
  nav: NavGroup[];
  search?: SearchConfig;
  footerLinks?: FooterLink[];
  footerNote?: string;
  themeStorageKey?: string;
  motionStorageKey?: string;
  recentStorageKey?: string;
  sidebarStorageKey?: string;
}

export type ThemeChoice = 'system' | 'light' | 'dark';

export type RefKind = 'cli' | 'mcp' | 'env' | 'model';

export interface RefGroup {
  id: string;
  title: string;
  description: string;
}

export interface RefExample {
  title?: string;
  lang?: string;
  code: string;
  output?: string;
}

export interface RefManifestDoc {
  slug: string;
  route: string;
  path: string;
  section: string;
  title: string;
  optional?: boolean;
}

export interface RefManifestReference {
  kind: RefKind;
  slug: string;
  file: string;
  title: string;
}

export interface RefManifest {
  schemaVersion: 1;
  product: string;
  version: string;
  sourceRef: string;
  generatedBy: string;
  docs: RefManifestDoc[];
  references: RefManifestReference[];
}

export interface CliArg {
  name: string;
  type?: string;
  required?: boolean;
  variadic?: boolean;
  default?: string;
  description: string;
}

export interface CliFlag {
  name: string;
  short?: string;
  type: string;
  required?: boolean;
  repeatable?: boolean;
  default?: string;
  enum?: string[];
  env?: string;
  deprecated?: boolean;
  description: string;
}

export interface CliItem {
  id: string;
  path: string[];
  usage: string;
  summary: string;
  description?: string;
  group?: string;
  aliases?: string[];
  deprecated?: boolean;
  args?: CliArg[];
  flags?: CliFlag[];
  exitCodes?: { code: number; meaning: string }[];
  examples?: RefExample[];
  seeAlso?: string[];
}

export type McpCategory = 'tool' | 'resource' | 'prompt' | 'event' | 'human_only';

export interface McpParam {
  name: string;
  type: string;
  required?: boolean;
  default?: string;
  enum?: string[];
  description: string;
}

export interface McpItem {
  id: string;
  name: string;
  category: McpCategory;
  group?: string;
  scope?: string;
  operation?: string;
  summary: string;
  description?: string;
  uriTemplate?: string;
  uiPath?: string;
  deliveryModes?: string[];
  annotations?: {
    readOnly?: boolean;
    destructive?: boolean;
    idempotent?: boolean;
  };
  params?: McpParam[];
  inputSchema?: Record<string, unknown>;
  outputDescription?: string;
  examples?: RefExample[];
  seeAlso?: string[];
}

export interface EnvItem {
  id: string;
  name: string;
  group?: string;
  type: string;
  required?: boolean;
  requiredInProd?: boolean;
  default?: string;
  secret?: boolean;
  deprecated?: boolean;
  description: string;
  example?: string;
  usedBy?: string[];
  seeAlso?: string[];
}

export interface ModelField {
  name: string;
  type: string;
  required?: boolean;
  nullable?: boolean;
  default?: string;
  enum?: string[];
  ref?: string;
  description: string;
}

export interface ModelItem {
  id: string;
  name: string;
  group?: string;
  format?: 'sql' | 'toml' | 'json' | 'struct' | (string & {});
  summary: string;
  description?: string;
  fields: ModelField[];
  relations?: { target: string; kind: string; description?: string }[];
  examples?: RefExample[];
  seeAlso?: string[];
}

export interface RefPageBase<K extends RefKind, T> {
  schemaVersion: 1;
  kind: K;
  title: string;
  slug: string;
  sourceRef: string;
  generatedBy?: string;
  intro: string;
  groups: RefGroup[];
  items: T[];
}

export interface CliRefPage extends RefPageBase<'cli', CliItem> {
  globalFlags?: string[];
}

export type McpRefPage = RefPageBase<'mcp', McpItem>;
export type EnvRefPage = RefPageBase<'env', EnvItem>;
export type ModelRefPage = RefPageBase<'model', ModelItem>;
export type RefPageData = CliRefPage | McpRefPage | EnvRefPage | ModelRefPage;

export interface LinkBase {
  repo?: string;
  sha?: string;
  dir?: string;
  routes?: Record<string, string>;
}

export interface ParsedDoc {
  title: string;
  description?: string;
  frontmatter: Record<string, string>;
  blocks: Block[];
  toc: TocItem[];
  anchors: string[];
  dropped: string[];
  rawMarkdown: string;
}

export interface DocPageRecord {
  slug: string;
  route: string;
  title: string;
  section?: string;
  description?: string;
  blocks: Block[];
  toc: TocItem[];
  anchors: string[];
  rawMarkdown: string;
}

export interface LinkCheckViolation {
  source: string;
  href: string;
  reason: 'broken-route' | 'broken-anchor';
}

export interface LinkCheckResult {
  ok: boolean;
  checkedCount: number;
  violations: LinkCheckViolation[];
}

export interface ContrastFailure {
  mode: 'light' | 'dark';
  token: string;
  against: string;
  ratio: number;
  required: number;
  fg: string;
  bg: string;
}

export interface ContrastCheckResult {
  ok: boolean;
  checkedPairs: number;
  failures: ContrastFailure[];
  missingTokens: string[];
}

export interface ContentGateViolation {
  source: string;
  rule: string;
  match: string;
  line: number;
}

export interface ContentGateResult {
  ok: boolean;
  violations: ContentGateViolation[];
}

export type TopologyTone = 'work' | 'data' | 'human';
export type TopologyRoute = string[];
export type TopologyEdgeSpec = TopologyRoute | { wide: TopologyRoute; narrow: TopologyRoute };

export interface TopologyStep {
  e: string[];
  nodes: string[];
  tone?: TopologyTone;
  text: string;
}

export interface TopologyFlow {
  name: string;
  steps: TopologyStep[];
}

export interface TopologySpec {
  guides?: Record<string, string[]>;
  edges: Record<string, TopologyEdgeSpec>;
  flows?: TopologyFlow[];
  tones?: Record<string, TopologyTone>;
  words?: Record<string, string>;
}

export type TopologyCheckRule =
  | 'max-nodes'
  | 'min-steps'
  | 'max-steps'
  | 'step-words'
  | 'missing-edge'
  | 'missing-guide'
  | 'invalid-token';

export interface TopologyCheckViolation {
  rule: TopologyCheckRule;
  message: string;
}

export interface TopologyCheckResult {
  ok: boolean;
  nodeCount: number;
  violations: TopologyCheckViolation[];
}

export interface MotionLoopViolation {
  line: number;
  declaration: string;
}

export interface MotionLoopCheckResult {
  ok: boolean;
  violations: MotionLoopViolation[];
}
