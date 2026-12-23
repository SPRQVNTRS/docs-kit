export function toMarkdownTwinPath(route: string): string {
  const withoutHash = route.split('#')[0] ?? '';
  const withoutQuery = withoutHash.split('?')[0] ?? '';
  const trimmed = withoutQuery.trim();

  if (trimmed.length === 0 || trimmed === '/') {
    return '/index.md';
  }

  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const withoutTrailingSlash = withLeadingSlash.replace(/\/+$/, '');

  if (withoutTrailingSlash.length === 0) {
    return '/index.md';
  }

  if (withoutTrailingSlash.endsWith('.md')) {
    return withoutTrailingSlash;
  }

  return `${withoutTrailingSlash}.md`;
}

function normalizeSiteUrl(siteUrl: string): string {
  return siteUrl.trim().replace(/\/+$/, '');
}

function normalizePageRoute(route: string): string {
  const trimmed = route.trim();
  if (trimmed.length === 0 || trimmed === '/') {
    return '/';
  }
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withSlash.replace(/\/+$/, '');
}

export interface LlmsTxtPageEntry {
  title: string;
  route: string;
  section?: string;
  description?: string;
  markdownUrl?: string;
}

export interface BuildLlmsTxtOptions {
  siteName: string;
  siteUrl: string;
  summary: string;
  version?: string;
  pages: readonly LlmsTxtPageEntry[];
}

export function buildLlmsTxt(options: BuildLlmsTxtOptions): string {
  const baseUrl = normalizeSiteUrl(options.siteUrl);
  const lines: string[] = [`# ${options.siteName.trim()}`, '', `> ${options.summary.trim()}`];

  if (options.version && options.version.trim().length > 0) {
    lines.push('', `Version: ${options.version.trim()}`);
  }

  const sections = new Map<string, LlmsTxtPageEntry[]>();
  for (const page of options.pages) {
    const sectionName = page.section?.trim() || 'Documentation';
    const existing = sections.get(sectionName);
    if (existing) {
      existing.push(page);
      continue;
    }
    sections.set(sectionName, [page]);
  }

  for (const [sectionName, pages] of sections.entries()) {
    lines.push('', `## ${sectionName}`, '');
    for (const page of pages) {
      const mdPath = page.markdownUrl
        ? page.markdownUrl.startsWith('http://') || page.markdownUrl.startsWith('https://')
          ? page.markdownUrl
          : `${baseUrl}${page.markdownUrl.startsWith('/') ? page.markdownUrl : `/${page.markdownUrl}`}`
        : `${baseUrl}${toMarkdownTwinPath(page.route)}`;

      const desc = page.description?.trim();
      const suffix = desc && desc.length > 0 ? `: ${desc}` : '';
      lines.push(`- [${page.title.trim()}](${mdPath})${suffix}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

export interface LlmsFullPageEntry {
  title: string;
  route: string;
  rawMarkdown: string;
}

export interface BuildLlmsFullTxtOptions {
  siteName: string;
  siteUrl: string;
  version?: string;
  pages: readonly LlmsFullPageEntry[];
}

export function buildLlmsFullTxt(options: BuildLlmsFullTxtOptions): string {
  const baseUrl = normalizeSiteUrl(options.siteUrl);
  const header: string[] = [
    `# ${options.siteName.trim()} (Full Documentation)`,
    '',
    `Source: ${baseUrl}`,
  ];

  if (options.version && options.version.trim().length > 0) {
    header.push(`Version: ${options.version.trim()}`);
  }

  const chunks: string[] = [header.join('\n')];

  for (const page of options.pages) {
    const route = normalizePageRoute(page.route);
    const mdPath = toMarkdownTwinPath(route);
    const pageMeta = [
      `URL: ${baseUrl}${route}`,
      `Markdown: ${baseUrl}${mdPath}`,
      '',
      page.rawMarkdown.trim(),
    ].join('\n');
    chunks.push(pageMeta);
  }

  return `${chunks.join('\n\n---\n\n')}\n`;
}
