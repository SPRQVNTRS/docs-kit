import { Fragment, useEffect, useMemo, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { parseInlineText } from '../shared/slug.js';
import type {
  CliFlag,
  CliItem,
  EnvItem,
  McpItem,
  McpParam,
  ModelField,
  ModelItem,
  RefExample,
  RefGroup,
  RefPageData,
} from '../shared/types.js';
import { CodeBlock, Command, DataTable, InlineSpans } from './blocks.js';
import type { DataTableCell } from './blocks.js';
import { useOptionalDocsControls } from './context.js';
import { DocsIcon } from './icons.js';

const OPEN_MCP_PARAMS_LIMIT = 3;

interface FilterChip {
  id: string;
  label: string;
  count: number;
}

type RefItemUnion = CliItem | McpItem | EnvItem | ModelItem;

interface ResolvedGroup<T> {
  id: string;
  title: string;
  description: string;
  items: T[];
}

export interface RefPageProps {
  data: RefPageData;
  onVisibleGroupsChange?: (ids: string[]) => void;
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

function normalizeIdentifier(text: string): string {
  return text
    .toLowerCase()
    .replaceAll('`', '')
    .replace(/[_./-]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isRedundantFieldDescription(options: {
  fieldName: string;
  description: string;
}): boolean {
  const normDesc = normalizeIdentifier(options.description);
  if (normDesc.length === 0) {
    return true;
  }
  const normName = normalizeIdentifier(options.fieldName);
  if (normDesc === normName) {
    return true;
  }
  return normDesc === `${normName} column` || normDesc === `${normName} field`;
}

function tokenizeFilterQuery(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

function matchesSearchTokens(options: { haystack: string; tokens: readonly string[] }): boolean {
  if (options.tokens.length === 0) {
    return true;
  }
  const lower = options.haystack.toLowerCase();
  return options.tokens.every((token) => lower.includes(token));
}

function buildCliHaystack(item: CliItem): string {
  const parts: string[] = [
    item.path.join(' '),
    item.usage,
    item.summary,
    item.description ?? '',
    item.group ?? '',
    ...(item.aliases ?? []),
    ...(item.flags?.map((flag) => `${flag.name} ${flag.short ?? ''} ${flag.description}`) ?? []),
    ...(item.args?.map((arg) => `${arg.name} ${arg.description}`) ?? []),
  ];
  return parts.join(' ');
}

function buildMcpHaystack(item: McpItem): string {
  const parts: string[] = [
    item.name,
    item.category,
    item.scope ?? '',
    item.operation ?? '',
    item.group ?? '',
    item.summary,
    item.description ?? '',
    item.uriTemplate ?? '',
    item.uiPath ?? '',
    ...(item.params?.map((param) => `${param.name} ${param.type} ${param.description}`) ?? []),
  ];
  return parts.join(' ');
}

function buildEnvHaystack(item: EnvItem): string {
  const parts: string[] = [
    item.name,
    item.type,
    item.group ?? '',
    item.description,
    item.default ?? '',
    ...(item.usedBy ?? []),
    item.required ? 'required' : '',
    item.requiredInProd ? 'required in production prod' : '',
    item.secret ? 'secret' : '',
  ];
  return parts.join(' ');
}

function buildModelHaystack(item: ModelItem): string {
  const parts: string[] = [
    item.name,
    item.format ?? '',
    item.group ?? '',
    item.summary,
    item.description ?? '',
    ...item.fields.map((field) => `${field.name} ${field.type} ${field.description}`),
  ];
  return parts.join(' ');
}

function matchesMcpFilter(options: { item: McpItem; filterId: string }): boolean {
  switch (options.filterId) {
    case 'all':
      return true;
    case 'read':
      return options.item.category === 'tool' && options.item.scope === 'read';
    case 'order':
      return options.item.category === 'tool' && options.item.scope === 'order';
    case 'approve':
      return options.item.category === 'human_only' || options.item.scope === 'approve';
    case 'resource':
      return options.item.category === 'resource';
    case 'prompt':
      return options.item.category === 'prompt';
    case 'event':
      return options.item.category === 'event';
    default:
      return options.item.group === options.filterId;
  }
}

function matchesEnvFilter(options: { item: EnvItem; filterId: string }): boolean {
  switch (options.filterId) {
    case 'all':
      return true;
    case 'required':
      return Boolean(options.item.required);
    case 'prod':
      return Boolean(options.item.requiredInProd);
    case 'secret':
      return Boolean(options.item.secret);
    default:
      return options.item.group === options.filterId;
  }
}

function buildFilterChips(data: RefPageData): FilterChip[] {
  const total = data.items.length;
  const allChip: FilterChip = { id: 'all', label: 'All', count: total };

  switch (data.kind) {
    case 'mcp': {
      const candidates: { id: string; label: string }[] = [
        { id: 'read', label: 'read' },
        { id: 'order', label: 'order' },
        { id: 'approve', label: 'approve' },
        { id: 'resource', label: 'resource' },
        { id: 'prompt', label: 'prompt' },
        { id: 'event', label: 'event' },
      ];
      const chips: FilterChip[] = [allChip];
      for (const candidate of candidates) {
        const count = data.items.filter((item) =>
          matchesMcpFilter({ item, filterId: candidate.id }),
        ).length;
        if (count > 0) {
          chips.push({ id: candidate.id, label: candidate.label, count });
        }
      }
      return chips;
    }
    case 'env': {
      const candidates: { id: string; label: string }[] = [
        { id: 'required', label: 'required' },
        { id: 'prod', label: 'prod' },
        { id: 'secret', label: 'secret' },
      ];
      const chips: FilterChip[] = [allChip];
      for (const candidate of candidates) {
        const count = data.items.filter((item) =>
          matchesEnvFilter({ item, filterId: candidate.id }),
        ).length;
        if (count > 0) {
          chips.push({ id: candidate.id, label: candidate.label, count });
        }
      }
      return chips;
    }
    case 'cli': {
      const chips: FilterChip[] = [allChip];
      for (const group of data.groups) {
        const count = data.items.filter(
          (item) => !item.deprecated && item.group === group.id,
        ).length;
        if (count > 0) {
          chips.push({ id: group.id, label: group.title, count });
        }
      }
      return chips;
    }
    case 'model': {
      const chips: FilterChip[] = [allChip];
      for (const group of data.groups) {
        const count = data.items.filter((item) => item.group === group.id).length;
        if (count > 0) {
          chips.push({ id: group.id, label: group.title, count });
        }
      }
      return chips;
    }
  }
}

function groupItemsByDefinition<T extends { group?: string }>(options: {
  groups: readonly RefGroup[];
  items: readonly T[];
}): ResolvedGroup<T>[] {
  const buckets = new Map<string, T[]>();
  const knownGroupIds = new Set(options.groups.map((group) => group.id));
  const ungrouped: T[] = [];

  for (const item of options.items) {
    if (item.group && knownGroupIds.has(item.group)) {
      const list = buckets.get(item.group);
      if (list) {
        list.push(item);
        continue;
      }
      buckets.set(item.group, [item]);
      continue;
    }
    ungrouped.push(item);
  }

  const resolved: ResolvedGroup<T>[] = [];
  for (const group of options.groups) {
    const groupItems = buckets.get(group.id);
    if (!groupItems || groupItems.length === 0) {
      continue;
    }
    resolved.push({
      id: group.id,
      title: group.title,
      description: group.description,
      items: groupItems,
    });
  }

  if (ungrouped.length > 0) {
    resolved.push({
      id: 'other',
      title: 'Other',
      description: '',
      items: ungrouped,
    });
  }

  return resolved;
}

function renderAnchorLink(options: { id: string; label: string }): ReactElement {
  return (
    <a className="dk-anchor" href={`#${options.id}`} aria-label={`Link to ${options.label}`}>
      <DocsIcon name="anchor" />
    </a>
  );
}

function renderInlineMarkdown(text: string): ReactElement {
  return <InlineSpans spans={parseInlineText(text)} />;
}

function renderExamples(examples?: readonly RefExample[]): ReactNode {
  if (!examples || examples.length === 0) {
    return null;
  }
  const nextKey = createKeyDisambiguator();
  return examples.map((example) => {
    const key = nextKey(`example:${example.title ?? example.lang ?? example.code.slice(0, 24)}`);
    return (
      <CodeBlock
        key={key}
        name={example.title}
        lang={example.lang}
        code={example.output ? `${example.code}\n${example.output}` : example.code}
      />
    );
  });
}

function formatFlagName(flag: CliFlag): string {
  if (flag.short) {
    return `${flag.short}, ${flag.name}`;
  }
  return flag.name;
}

function renderCliFlags(flags?: readonly CliFlag[]): ReactNode {
  if (!flags || flags.length === 0) {
    return null;
  }
  const hasDescriptions = flags.some((flag) => flag.description.trim().length > 0);
  if (!hasDescriptions) {
    return (
      <p className="dk-ref-desc">
        Flags:{' '}
        {flags.map((flag, index) => (
          <Fragment key={flag.name}>
            {index > 0 ? ', ' : null}
            <code>{formatFlagName(flag)}</code>
          </Fragment>
        ))}
      </p>
    );
  }

  const rows: DataTableCell[][] = flags.map((flag) => {
    const metaParts: string[] = [];
    if (flag.required) {
      metaParts.push('required');
    }
    if (flag.repeatable) {
      metaParts.push('repeatable');
    }
    if (flag.default !== undefined && flag.default !== '') {
      metaParts.push(`default: ${flag.default}`);
    }
    if (flag.env) {
      metaParts.push(`env: ${flag.env}`);
    }
    return [
      <code key="flag">{formatFlagName(flag)}</code>,
      <code key="type">{flag.type}</code>,
      metaParts.join(', '),
      flag.description.trim().length > 0 ? renderInlineMarkdown(flag.description) : '',
    ];
  });

  return <DataTable headers={['Flag', 'Type', 'Details', 'Description']} rows={rows} />;
}

function renderCliEntry(item: CliItem): ReactElement {
  const commandName = item.path.join(' ');

  return (
    <article key={item.id} id={item.id} className="dk-ref">
      <div className="dk-ref-head">
        <h3 className="dk-ref-name">
          {commandName}
          {renderAnchorLink({ id: item.id, label: commandName })}
        </h3>
        {item.aliases && item.aliases.length > 0 ? (
          <span className="dk-tag">alias: {item.aliases.join(', ')}</span>
        ) : null}
        {item.deprecated ? (
          <span className="dk-tag" data-tone="warn">
            deprecated
          </span>
        ) : null}
      </div>

      {item.summary.length > 0 ? (
        <p className="dk-ref-desc">{renderInlineMarkdown(item.summary)}</p>
      ) : null}

      {item.usage.length > 0 ? <Command>{item.usage}</Command> : null}

      {item.description && item.description.trim().length > 0 ? (
        <div className="dk-code">
          {/* SPEC A5 + WCAG scrollable-region-focusable: preformatted help text can scroll horizontally. */}
          {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
          <pre tabIndex={0}>
            <code>{item.description}</code>
          </pre>
        </div>
      ) : null}

      {item.args && item.args.length > 0 ? (
        <DataTable
          headers={['Argument', 'Type', 'Required', 'Description']}
          rows={item.args.map((arg) => [
            <code key="arg">{arg.variadic ? `${arg.name}...` : arg.name}</code>,
            arg.type ? <code key="type">{arg.type}</code> : '',
            arg.required ? 'yes' : 'no',
            arg.description.trim().length > 0 ? renderInlineMarkdown(arg.description) : '',
          ])}
        />
      ) : null}

      {renderCliFlags(item.flags)}

      {item.exitCodes && item.exitCodes.length > 0 ? (
        <DataTable
          headers={['Exit code', 'Meaning']}
          rows={item.exitCodes.map((entry) => [
            <code key="code">{String(entry.code)}</code>,
            renderInlineMarkdown(entry.meaning),
          ])}
        />
      ) : null}

      {renderExamples(item.examples)}
    </article>
  );
}

function sortMcpParams(params: readonly McpParam[]): McpParam[] {
  const requiredParams: McpParam[] = [];
  const optionalParams: McpParam[] = [];
  for (const param of params) {
    if (param.required) {
      requiredParams.push(param);
      continue;
    }
    optionalParams.push(param);
  }
  return [...requiredParams, ...optionalParams];
}

function renderMcpParamTable(params: readonly McpParam[]): ReactElement {
  const rows: DataTableCell[][] = params.map((param) => {
    const typeParts: string[] = [param.type];
    if (param.enum && param.enum.length > 0) {
      typeParts.push(`(${param.enum.join(' | ')})`);
    }
    const extraParts: string[] = [];
    if (param.required) {
      extraParts.push('required');
    }
    if (param.default !== undefined && param.default !== '') {
      extraParts.push(`default: ${param.default}`);
    }
    return [
      <Fragment key="param">
        <code>{param.name}</code>
        {extraParts.length > 0 ? ` (${extraParts.join(', ')})` : null}
      </Fragment>,
      <code key="type">{typeParts.join(' ')}</code>,
      param.description.trim().length > 0 ? renderInlineMarkdown(param.description) : '',
    ];
  });

  return <DataTable headers={['Parameter', 'Type', 'Description']} rows={rows} />;
}

function renderMcpScopeTag(item: McpItem): ReactNode {
  if (item.category === 'human_only') {
    return (
      <span className="dk-tag" data-tone="warn">
        <DocsIcon name="seal" />
        <span>approve</span>
      </span>
    );
  }
  if (!item.scope) {
    return null;
  }
  switch (item.scope) {
    case 'read':
      return (
        <span className="dk-tag" data-tone="ok">
          read
        </span>
      );
    case 'order':
      return (
        <span className="dk-tag" data-tone="info">
          order
        </span>
      );
    case 'approve':
      return (
        <span className="dk-tag" data-tone="warn">
          <DocsIcon name="seal" />
          <span>approve</span>
        </span>
      );
    default:
      return <span className="dk-tag">{item.scope}</span>;
  }
}

function renderMcpEntry(item: McpItem): ReactElement {
  const sortedParams = item.params ? sortMcpParams(item.params) : [];
  const openParams = sortedParams.slice(0, OPEN_MCP_PARAMS_LIMIT);
  const foldedParams = sortedParams.slice(OPEN_MCP_PARAMS_LIMIT);

  return (
    <article key={item.id} id={item.id} className="dk-ref">
      <div className="dk-ref-head">
        <h3 className="dk-ref-name">
          {item.name}
          {renderAnchorLink({ id: item.id, label: item.name })}
        </h3>
        {renderMcpScopeTag(item)}
        {item.category !== 'tool' && item.category !== 'human_only' ? (
          <span className="dk-tag">{item.category}</span>
        ) : null}
      </div>

      {item.summary.length > 0 ? (
        <p className="dk-ref-desc">{renderInlineMarkdown(item.summary)}</p>
      ) : null}

      {item.description && item.description.trim().length > 0 ? (
        <p className="dk-ref-desc">{renderInlineMarkdown(item.description)}</p>
      ) : null}

      {item.uiPath ? (
        <p className="dk-ref-desc">
          Operator UI: <code>{item.uiPath}</code>
        </p>
      ) : null}

      {item.uriTemplate ? (
        <p className="dk-ref-desc">
          URI template: <code>{item.uriTemplate}</code>
        </p>
      ) : null}

      {item.deliveryModes && item.deliveryModes.length > 0 ? (
        <p className="dk-ref-desc">
          Delivery modes:{' '}
          {item.deliveryModes.map((mode, index) => (
            <Fragment key={mode}>
              {index > 0 ? ', ' : null}
              <code>{mode}</code>
            </Fragment>
          ))}
        </p>
      ) : null}

      {openParams.length > 0 ? renderMcpParamTable(openParams) : null}

      {foldedParams.length > 0 ? (
        <details>
          <summary>Show all {sortedParams.length} parameters</summary>
          {renderMcpParamTable(foldedParams)}
        </details>
      ) : null}

      {renderExamples(item.examples)}
    </article>
  );
}

function renderEnvEntry(item: EnvItem): ReactElement {
  return (
    <article key={item.id} id={item.id} className="dk-ref">
      <div className="dk-ref-head">
        <h3 className="dk-ref-name">
          {item.name}
          {renderAnchorLink({ id: item.id, label: item.name })}
        </h3>
        <span className="dk-tag">{item.type}</span>
        {item.required ? (
          <span className="dk-tag" data-tone="warn">
            required
          </span>
        ) : null}
        {item.requiredInProd ? (
          <span className="dk-tag" data-tone="warn">
            required in production
          </span>
        ) : null}
        {item.secret ? (
          <span className="dk-tag" data-tone="danger">
            <DocsIcon name="seal" />
            <span>secret</span>
          </span>
        ) : null}
        {item.deprecated ? (
          <span className="dk-tag" data-tone="danger">
            deprecated
          </span>
        ) : null}
      </div>

      {item.description.length > 0 ? (
        <p className="dk-ref-desc">{renderInlineMarkdown(item.description)}</p>
      ) : null}

      {item.default !== undefined && item.default.length > 0 ? (
        <p className="dk-ref-desc">
          Default: <code>{item.default}</code>
        </p>
      ) : null}

      {!item.secret && item.example && item.example.length > 0 ? (
        <p className="dk-ref-desc">
          Example: <code>{item.example}</code>
        </p>
      ) : null}

      {item.usedBy && item.usedBy.length > 0 ? (
        <p className="dk-ref-desc">
          Used by:{' '}
          {item.usedBy.map((component, index) => (
            <Fragment key={component}>
              {index > 0 ? ', ' : null}
              <code>{component}</code>
            </Fragment>
          ))}
        </p>
      ) : null}
    </article>
  );
}

function formatModelFieldFlags(field: ModelField): string {
  const flags: string[] = [];
  if (field.required) {
    flags.push('required');
  }
  if (field.nullable) {
    flags.push('nullable');
  }
  if (field.default !== undefined && field.default !== '') {
    flags.push(`default: ${field.default}`);
  }
  if (field.ref) {
    flags.push(`ref: ${field.ref}`);
  }
  if (field.enum && field.enum.length > 0) {
    flags.push(`enum: ${field.enum.join(' | ')}`);
  }
  return flags.join(', ');
}

function renderModelEntry(item: ModelItem): ReactElement {
  const rows: DataTableCell[][] = item.fields.map((field) => {
    const omitDescription = isRedundantFieldDescription({
      fieldName: field.name,
      description: field.description,
    });
    return [
      <code key="name">{field.name}</code>,
      <code key="type">{field.type}</code>,
      formatModelFieldFlags(field),
      omitDescription ? '' : renderInlineMarkdown(field.description),
    ];
  });

  return (
    <article key={item.id} id={item.id} className="dk-ref">
      <div className="dk-ref-head">
        <h3 className="dk-ref-name">
          {item.name}
          {renderAnchorLink({ id: item.id, label: item.name })}
        </h3>
        {item.format ? <span className="dk-tag">{item.format}</span> : null}
      </div>

      {item.summary.length > 0 ? (
        <p className="dk-ref-desc">{renderInlineMarkdown(item.summary)}</p>
      ) : null}

      {item.description && item.description.trim().length > 0 ? (
        <p className="dk-ref-desc">{renderInlineMarkdown(item.description)}</p>
      ) : null}

      {rows.length > 0 ? (
        <DataTable headers={['Name', 'Type', 'Flags', 'Description']} rows={rows} />
      ) : null}

      {renderExamples(item.examples)}
    </article>
  );
}

function renderItemByKind(options: { kind: RefPageData['kind']; item: RefItemUnion }): ReactElement {
  switch (options.kind) {
    case 'cli':
      return renderCliEntry(options.item as CliItem);
    case 'mcp':
      return renderMcpEntry(options.item as McpItem);
    case 'env':
      return renderEnvEntry(options.item as EnvItem);
    case 'model':
      return renderModelEntry(options.item as ModelItem);
  }
}

function filterItems(options: {
  data: RefPageData;
  filterId: string;
  tokens: readonly string[];
}): { active: RefItemUnion[]; deprecatedCli: CliItem[] } {
  switch (options.data.kind) {
    case 'cli': {
      const active: CliItem[] = [];
      const deprecatedCli: CliItem[] = [];
      for (const item of options.data.items) {
        if (!matchesSearchTokens({ haystack: buildCliHaystack(item), tokens: options.tokens })) {
          continue;
        }
        if (item.deprecated) {
          if (options.filterId === 'all' || item.group === options.filterId) {
            deprecatedCli.push(item);
          }
          continue;
        }
        if (options.filterId === 'all' || item.group === options.filterId) {
          active.push(item);
        }
      }
      return { active, deprecatedCli };
    }
    case 'mcp': {
      const active = options.data.items.filter(
        (item) =>
          matchesMcpFilter({ item, filterId: options.filterId }) &&
          matchesSearchTokens({ haystack: buildMcpHaystack(item), tokens: options.tokens }),
      );
      return { active, deprecatedCli: [] };
    }
    case 'env': {
      const active = options.data.items.filter(
        (item) =>
          matchesEnvFilter({ item, filterId: options.filterId }) &&
          matchesSearchTokens({ haystack: buildEnvHaystack(item), tokens: options.tokens }),
      );
      return { active, deprecatedCli: [] };
    }
    case 'model': {
      const active = options.data.items.filter(
        (item) =>
          (options.filterId === 'all' || item.group === options.filterId) &&
          matchesSearchTokens({ haystack: buildModelHaystack(item), tokens: options.tokens }),
      );
      return { active, deprecatedCli: [] };
    }
  }
}

export function RefPage({ data, onVisibleGroupsChange }: RefPageProps): ReactElement {
  if (data.schemaVersion !== 1) {
    throw new Error(
      `Unsupported reference page schemaVersion: ${String(data.schemaVersion)}. Expected 1.`,
    );
  }

  const setVisibleRefGroupIds = useOptionalDocsControls()?.setVisibleRefGroupIds;
  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');

  const chips = useMemo(() => buildFilterChips(data), [data]);
  const tokens = useMemo(() => tokenizeFilterQuery(query), [query]);

  const { active, deprecatedCli } = useMemo(
    () => filterItems({ data, filterId: activeFilter, tokens }),
    [activeFilter, data, tokens],
  );

  const visibleGroups = useMemo(
    () => groupItemsByDefinition({ groups: data.groups, items: active }),
    [active, data.groups],
  );

  const visibleGroupIds = useMemo(() => {
    const ids = visibleGroups.map((group) => group.id);
    if (deprecatedCli.length > 0) {
      ids.push('deprecated');
    }
    return ids;
  }, [deprecatedCli.length, visibleGroups]);

  const visibleGroupIdsKey = visibleGroupIds.join('\u0000');

  useEffect(() => {
    const ids = visibleGroupIdsKey.length > 0 ? visibleGroupIdsKey.split('\u0000') : [];
    onVisibleGroupsChange?.(ids);
    setVisibleRefGroupIds?.(new Set(ids));
  }, [onVisibleGroupsChange, setVisibleRefGroupIds, visibleGroupIdsKey]);

  useEffect(() => {
    return () => {
      setVisibleRefGroupIds?.(null);
    };
  }, [setVisibleRefGroupIds]);

  const visibleCount = active.length + deprecatedCli.length;
  const totalCount = data.items.length;

  return (
    <div>
      <search className="dk-ref-bar" aria-label={`Filter ${data.title}`}>
        <input
          type="search"
          className="dk-field"
          value={query}
          placeholder={`Filter ${data.title.toLowerCase()}...`}
          aria-label={`Filter ${data.title}`}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        {chips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            className="dk-chip"
            aria-pressed={activeFilter === chip.id}
            onClick={() => setActiveFilter(chip.id)}
          >
            {chip.label}
            <span className="dk-chip-n"> {chip.count}</span>
          </button>
        ))}
      </search>

      {/* Explicit role="status" ensures reliable live-region announcements and SSR markup parity. */}
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role */}
      <p className="dk-ref-count" role="status">
        Showing {visibleCount} of {totalCount} entries
      </p>

      {visibleGroups.map((group) => (
        <section key={group.id} data-ref-group={group.id}>
          <h2 id={group.id}>
            {group.title}
            {renderAnchorLink({ id: group.id, label: group.title })}
          </h2>
          {group.description.length > 0 ? (
            <p className="dk-ref-desc">{renderInlineMarkdown(group.description)}</p>
          ) : null}
          {group.items.map((item) => renderItemByKind({ kind: data.kind, item }))}
        </section>
      ))}

      {deprecatedCli.length > 0 ? (
        <section data-ref-group="deprecated">
          <h2 id="deprecated">
            Deprecated
            {renderAnchorLink({ id: 'deprecated', label: 'Deprecated' })}
          </h2>
          <details>
            <summary>
              Show {deprecatedCli.length} deprecated{' '}
              {deprecatedCli.length === 1 ? 'command' : 'commands'}
            </summary>
            {deprecatedCli.map((item) => renderCliEntry(item))}
          </details>
        </section>
      ) : null}

      {visibleCount === 0 ? (
        <p className="dk-ref-desc">No entries match the current filter.</p>
      ) : null}
    </div>
  );
}
