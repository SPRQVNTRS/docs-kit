import { blocksText } from '../shared/slug.js';
import type {
  Block,
  CliRefPage,
  DocPageRecord,
  EnvRefPage,
  McpRefPage,
  ModelRefPage,
  RefPageData,
  SearchEntry,
} from '../shared/types.js';

function uniqueNonEmpty(values: readonly (string | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (!value) {
      continue;
    }
    const trimmed = value.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function joinParts(values: readonly (string | undefined)[]): string {
  const nonEmpty: string[] = [];
  for (const value of values) {
    if (!value) {
      continue;
    }
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      nonEmpty.push(trimmed);
    }
  }
  return nonEmpty.join(' ').replace(/\s+/g, ' ').trim();
}

function indexDocPage(page: DocPageRecord): SearchEntry[] {
  const entries: SearchEntry[] = [];
  const introBlocks: Block[] = [];

  interface SectionBucket {
    id: string;
    title: string;
    path: string[];
    blocks: Block[];
  }

  const sections: SectionBucket[] = [];
  const basePath = page.section ? [page.section, page.title] : [page.title];
  let currentH2: string | undefined;
  let currentSection: SectionBucket | null = null;

  for (const block of page.blocks) {
    if (block.kind === 'heading' && block.level === 1) {
      continue;
    }

    if (block.kind === 'heading' && (block.level === 2 || block.level === 3)) {
      if (block.level === 2) {
        currentH2 = block.text;
      }
      const sectionPath =
        block.level === 3 && currentH2 ? [...basePath, currentH2] : [...basePath];
      currentSection = {
        id: block.id,
        title: block.text,
        path: sectionPath,
        blocks: [],
      };
      sections.push(currentSection);
      continue;
    }

    if (currentSection) {
      currentSection.blocks.push(block);
      continue;
    }

    introBlocks.push(block);
  }

  const introBlockText = blocksText(introBlocks);
  const rootText = joinParts([
    page.description && !introBlockText.includes(page.description) ? page.description : '',
    introBlockText,
  ]);

  entries.push({
    id: page.slug.length > 0 ? page.slug : 'index',
    url: page.route,
    title: page.title,
    path: page.section ? [page.section] : [],
    text: rootText,
    kind: 'page',
  });

  for (const section of sections) {
    entries.push({
      id: `${page.slug}#${section.id}`,
      url: `${page.route}#${section.id}`,
      title: section.title,
      path: section.path,
      text: blocksText(section.blocks),
      kind: 'section',
    });
  }

  return entries;
}

function buildRefRoute(options: { slug: string; routePrefix?: string }): string {
  const cleanSlug = options.slug.replace(/^\/+|\/+$/g, '');
  const cleanPrefix = options.routePrefix
    ? `/${options.routePrefix.replace(/^\/+|\/+$/g, '')}`
    : '';
  return `${cleanPrefix}/${cleanSlug}`;
}

function indexCliReference(options: { ref: CliRefPage; pageUrl: string }): SearchEntry[] {
  const { ref, pageUrl } = options;
  const groupTitles = new Map(ref.groups.map((g) => [g.id, g.title]));

  return ref.items.map((item) => {
    const commandTitle = item.path.join(' ');
    const groupTitle = item.deprecated
      ? 'Deprecated'
      : item.group
        ? groupTitles.get(item.group)
        : undefined;
    const flagNames = (item.flags ?? []).flatMap((f) => (f.short ? [f.name, f.short] : [f.name]));
    const names = uniqueNonEmpty([commandTitle, ...(item.aliases ?? []), ...flagNames]);
    const text = joinParts([
      item.summary,
      item.usage,
      item.description,
      ...(item.args ?? []).map((a) => `${a.name} ${a.description}`),
      ...(item.flags ?? []).map((f) => `${f.name} ${f.description}`),
    ]);

    return {
      id: `${ref.slug}#${item.id}`,
      url: `${pageUrl}#${item.id}`,
      title: commandTitle,
      path: groupTitle ? [ref.title, groupTitle] : [ref.title],
      text,
      kind: 'command',
      names,
    };
  });
}

function indexMcpReference(options: { ref: McpRefPage; pageUrl: string }): SearchEntry[] {
  const { ref, pageUrl } = options;
  const groupTitles = new Map(ref.groups.map((g) => [g.id, g.title]));

  return ref.items.map((item) => {
    const groupTitle = item.group ? groupTitles.get(item.group) : undefined;
    const names = uniqueNonEmpty([
      item.name,
      item.operation,
      item.uriTemplate,
      ...(item.params ?? []).map((p) => p.name),
    ]);
    const text = joinParts([
      item.summary,
      item.description,
      item.scope,
      item.operation,
      item.uriTemplate,
      ...(item.params ?? []).map((p) => `${p.name} ${p.description}`),
    ]);

    return {
      id: `${ref.slug}#${item.id}`,
      url: `${pageUrl}#${item.id}`,
      title: item.name,
      path: groupTitle ? [ref.title, groupTitle] : [ref.title],
      text,
      kind: 'tool',
      names,
    };
  });
}

function indexEnvReference(options: { ref: EnvRefPage; pageUrl: string }): SearchEntry[] {
  const { ref, pageUrl } = options;
  const groupTitles = new Map(ref.groups.map((g) => [g.id, g.title]));

  return ref.items.map((item) => {
    const groupTitle = item.group ? groupTitles.get(item.group) : undefined;
    const text = joinParts([
      item.description,
      item.type,
      item.default ? `default ${item.default}` : undefined,
      ...(item.usedBy ?? []),
      !item.secret ? item.example : undefined,
    ]);

    return {
      id: `${ref.slug}#${item.id}`,
      url: `${pageUrl}#${item.id}`,
      title: item.name,
      path: groupTitle ? [ref.title, groupTitle] : [ref.title],
      text,
      kind: 'setting',
      names: [item.name],
    };
  });
}

function indexModelReference(options: { ref: ModelRefPage; pageUrl: string }): SearchEntry[] {
  const { ref, pageUrl } = options;
  const groupTitles = new Map(ref.groups.map((g) => [g.id, g.title]));

  return ref.items.map((item) => {
    const groupTitle = item.group ? groupTitles.get(item.group) : undefined;
    const names = uniqueNonEmpty([item.name, ...item.fields.map((f) => f.name)]);
    const text = joinParts([
      item.summary,
      item.description,
      ...item.fields.map((f) => `${f.name} ${f.type} ${f.description}`),
    ]);

    return {
      id: `${ref.slug}#${item.id}`,
      url: `${pageUrl}#${item.id}`,
      title: item.name,
      path: groupTitle ? [ref.title, groupTitle] : [ref.title],
      text,
      kind: 'table',
      names,
    };
  });
}

function indexReferencePage(options: { ref: RefPageData; routePrefix?: string }): SearchEntry[] {
  const pageUrl = buildRefRoute({
    slug: options.ref.slug,
    routePrefix: options.routePrefix,
  });

  switch (options.ref.kind) {
    case 'cli':
      return indexCliReference({ ref: options.ref, pageUrl });
    case 'mcp':
      return indexMcpReference({ ref: options.ref, pageUrl });
    case 'env':
      return indexEnvReference({ ref: options.ref, pageUrl });
    case 'model':
      return indexModelReference({ ref: options.ref, pageUrl });
  }
}

export interface BuildSearchIndexOptions {
  pages?: readonly DocPageRecord[];
  references?: readonly RefPageData[];
  routePrefix?: string;
}

export function buildSearchIndex(options: BuildSearchIndexOptions): SearchEntry[] {
  const entries: SearchEntry[] = [];

  for (const page of options.pages ?? []) {
    entries.push(...indexDocPage(page));
  }

  for (const ref of options.references ?? []) {
    entries.push(...indexReferencePage({ ref, routePrefix: options.routePrefix }));
  }

  return entries;
}
