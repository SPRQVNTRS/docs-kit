import type {
  CliArg,
  CliFlag,
  CliItem,
  CliRefPage,
  EnvItem,
  EnvRefPage,
  McpCategory,
  McpItem,
  McpParam,
  McpRefPage,
  ModelField,
  ModelItem,
  ModelRefPage,
  RefExample,
  RefGroup,
  RefKind,
  RefManifest,
  RefManifestDoc,
  RefManifestReference,
  RefPageData,
  TocItem,
} from '../shared/types.js';

const VALID_REF_KINDS: ReadonlySet<RefKind> = new Set(['cli', 'mcp', 'env', 'model']);
const VALID_MCP_CATEGORIES: ReadonlySet<McpCategory> = new Set([
  'tool',
  'resource',
  'prompt',
  'event',
  'human_only',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error(`Invalid ${label}: expected an object`);
  }
  return value;
}

function requireNonEmptyString(options: {
  obj: Record<string, unknown>;
  field: string;
  context: string;
}): string {
  const val = options.obj[options.field];
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new Error(`Invalid ${options.context}: "${options.field}" must be a non-empty string`);
  }
  return val;
}

function requireString(options: {
  obj: Record<string, unknown>;
  field: string;
  context: string;
}): string {
  const val = options.obj[options.field];
  if (typeof val !== 'string') {
    throw new Error(`Invalid ${options.context}: "${options.field}" must be a string`);
  }
  return val;
}

function optionalString(options: {
  obj: Record<string, unknown>;
  field: string;
  context: string;
}): string | undefined {
  const val = options.obj[options.field];
  if (val === undefined) {
    return undefined;
  }
  if (typeof val !== 'string') {
    throw new Error(`Invalid ${options.context}: "${options.field}" must be a string`);
  }
  return val;
}

function optionalBoolean(options: {
  obj: Record<string, unknown>;
  field: string;
  context: string;
}): boolean | undefined {
  const val = options.obj[options.field];
  if (val === undefined) {
    return undefined;
  }
  if (typeof val !== 'boolean') {
    throw new Error(`Invalid ${options.context}: "${options.field}" must be a boolean`);
  }
  return val;
}

function optionalStringArray(options: {
  obj: Record<string, unknown>;
  field: string;
  context: string;
}): string[] | undefined {
  const val = options.obj[options.field];
  if (val === undefined) {
    return undefined;
  }
  if (!Array.isArray(val) || !val.every((entry) => typeof entry === 'string')) {
    throw new Error(`Invalid ${options.context}: "${options.field}" must be an array of strings`);
  }
  return [...val];
}

function requireRefKind(value: unknown, context: string): RefKind {
  if (typeof value !== 'string' || !VALID_REF_KINDS.has(value as RefKind)) {
    throw new Error(
      `Invalid ${context}: unsupported kind "${String(value)}" (expected cli, mcp, env, or model)`,
    );
  }
  return value as RefKind;
}

function parseExamples(value: unknown, context: string): RefExample[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    throw new Error(`Invalid ${context}: "examples" must be an array`);
  }
  return value.map((entry, idx) => {
    const rec = assertRecord(entry, `${context}.examples[${idx}]`);
    const item: RefExample = {
      code: requireString({ obj: rec, field: 'code', context: `${context}.examples[${idx}]` }),
    };
    const title = optionalString({ obj: rec, field: 'title', context: `${context}.examples[${idx}]` });
    const lang = optionalString({ obj: rec, field: 'lang', context: `${context}.examples[${idx}]` });
    const output = optionalString({ obj: rec, field: 'output', context: `${context}.examples[${idx}]` });
    if (title !== undefined) {
      item.title = title;
    }
    if (lang !== undefined) {
      item.lang = lang;
    }
    if (output !== undefined) {
      item.output = output;
    }
    return item;
  });
}

function parseGroups(rawGroups: unknown, context: string): RefGroup[] {
  if (!Array.isArray(rawGroups)) {
    throw new Error(`Invalid ${context}: "groups" must be an array`);
  }
  const seenIds = new Set<string>();
  const groups: RefGroup[] = [];

  for (let i = 0; i < rawGroups.length; i += 1) {
    const gCtx = `${context}.groups[${i}]`;
    const rec = assertRecord(rawGroups[i], gCtx);
    const id = requireNonEmptyString({ obj: rec, field: 'id', context: gCtx });
    if (seenIds.has(id)) {
      throw new Error(`Duplicate group id "${id}" in ${context}`);
    }
    seenIds.add(id);
    const title = requireNonEmptyString({ obj: rec, field: 'title', context: gCtx });
    const description = requireString({ obj: rec, field: 'description', context: gCtx });
    groups.push({ id, title, description });
  }

  return groups;
}

export function parseRefManifest(raw: unknown): RefManifest {
  const obj = assertRecord(raw, 'reference manifest');
  if (obj['schemaVersion'] !== 1) {
    throw new Error(
      `Unsupported reference manifest schemaVersion: ${String(obj['schemaVersion'])} (expected 1)`,
    );
  }

  const product = requireNonEmptyString({ obj, field: 'product', context: 'reference manifest' });
  const version = requireNonEmptyString({ obj, field: 'version', context: 'reference manifest' });
  const sourceRef = requireNonEmptyString({ obj, field: 'sourceRef', context: 'reference manifest' });
  const generatedBy = requireNonEmptyString({
    obj,
    field: 'generatedBy',
    context: 'reference manifest',
  });

  if (!Array.isArray(obj['docs'])) {
    throw new Error('Invalid reference manifest: "docs" must be an array');
  }
  if (!Array.isArray(obj['references'])) {
    throw new Error('Invalid reference manifest: "references" must be an array');
  }

  const docSlugs = new Set<string>();
  const docs: RefManifestDoc[] = obj['docs'].map((entry, idx) => {
    const ctx = `reference manifest docs[${idx}]`;
    const rec = assertRecord(entry, ctx);
    const slug = requireNonEmptyString({ obj: rec, field: 'slug', context: ctx });
    if (docSlugs.has(slug)) {
      throw new Error(`Duplicate doc slug "${slug}" in reference manifest`);
    }
    docSlugs.add(slug);

    const doc: RefManifestDoc = {
      slug,
      route: requireNonEmptyString({ obj: rec, field: 'route', context: ctx }),
      path: requireNonEmptyString({ obj: rec, field: 'path', context: ctx }),
      section: requireNonEmptyString({ obj: rec, field: 'section', context: ctx }),
      title: requireNonEmptyString({ obj: rec, field: 'title', context: ctx }),
    };
    const optional = optionalBoolean({ obj: rec, field: 'optional', context: ctx });
    if (optional !== undefined) {
      doc.optional = optional;
    }
    return doc;
  });

  const refSlugs = new Set<string>();
  const references: RefManifestReference[] = obj['references'].map((entry, idx) => {
    const ctx = `reference manifest references[${idx}]`;
    const rec = assertRecord(entry, ctx);
    const slug = requireNonEmptyString({ obj: rec, field: 'slug', context: ctx });
    if (refSlugs.has(slug)) {
      throw new Error(`Duplicate reference slug "${slug}" in reference manifest`);
    }
    refSlugs.add(slug);

    return {
      kind: requireRefKind(rec['kind'], ctx),
      slug,
      file: requireNonEmptyString({ obj: rec, field: 'file', context: ctx }),
      title: requireNonEmptyString({ obj: rec, field: 'title', context: ctx }),
    };
  });

  return {
    schemaVersion: 1,
    product,
    version,
    sourceRef,
    generatedBy,
    docs,
    references,
  };
}

function parseCliItem(raw: unknown, context: string): CliItem {
  const rec = assertRecord(raw, context);
  const id = requireNonEmptyString({ obj: rec, field: 'id', context });
  const rawPath = rec['path'];
  if (
    !Array.isArray(rawPath) ||
    rawPath.length === 0 ||
    !rawPath.every((seg) => typeof seg === 'string' && seg.trim().length > 0)
  ) {
    throw new Error(`Invalid ${context}: "path" must be a non-empty array of strings`);
  }

  const item: CliItem = {
    id,
    path: [...rawPath],
    usage: requireString({ obj: rec, field: 'usage', context }),
    summary: requireString({ obj: rec, field: 'summary', context }),
  };

  const description = optionalString({ obj: rec, field: 'description', context });
  const group = optionalString({ obj: rec, field: 'group', context });
  const aliases = optionalStringArray({ obj: rec, field: 'aliases', context });
  const deprecated = optionalBoolean({ obj: rec, field: 'deprecated', context });
  const seeAlso = optionalStringArray({ obj: rec, field: 'seeAlso', context });
  const examples = parseExamples(rec['examples'], context);

  if (description !== undefined) {
    item.description = description;
  }
  if (group !== undefined) {
    item.group = group;
  }
  if (aliases !== undefined) {
    item.aliases = aliases;
  }
  if (deprecated !== undefined) {
    item.deprecated = deprecated;
  }
  if (seeAlso !== undefined) {
    item.seeAlso = seeAlso;
  }
  if (examples !== undefined) {
    item.examples = examples;
  }

  if (rec['args'] !== undefined) {
    if (!Array.isArray(rec['args'])) {
      throw new Error(`Invalid ${context}: "args" must be an array`);
    }
    item.args = rec['args'].map((rawArg, idx): CliArg => {
      const aCtx = `${context}.args[${idx}]`;
      const argRec = assertRecord(rawArg, aCtx);
      const arg: CliArg = {
        name: requireNonEmptyString({ obj: argRec, field: 'name', context: aCtx }),
        description: requireString({ obj: argRec, field: 'description', context: aCtx }),
      };
      const type = optionalString({ obj: argRec, field: 'type', context: aCtx });
      const required = optionalBoolean({ obj: argRec, field: 'required', context: aCtx });
      const variadic = optionalBoolean({ obj: argRec, field: 'variadic', context: aCtx });
      const def = optionalString({ obj: argRec, field: 'default', context: aCtx });
      if (type !== undefined) {
        arg.type = type;
      }
      if (required !== undefined) {
        arg.required = required;
      }
      if (variadic !== undefined) {
        arg.variadic = variadic;
      }
      if (def !== undefined) {
        arg.default = def;
      }
      return arg;
    });
  }

  if (rec['flags'] !== undefined) {
    if (!Array.isArray(rec['flags'])) {
      throw new Error(`Invalid ${context}: "flags" must be an array`);
    }
    item.flags = rec['flags'].map((rawFlag, idx): CliFlag => {
      const fCtx = `${context}.flags[${idx}]`;
      const flagRec = assertRecord(rawFlag, fCtx);
      const flag: CliFlag = {
        name: requireNonEmptyString({ obj: flagRec, field: 'name', context: fCtx }),
        type: requireString({ obj: flagRec, field: 'type', context: fCtx }),
        description: requireString({ obj: flagRec, field: 'description', context: fCtx }),
      };
      const short = optionalString({ obj: flagRec, field: 'short', context: fCtx });
      const required = optionalBoolean({ obj: flagRec, field: 'required', context: fCtx });
      const repeatable = optionalBoolean({ obj: flagRec, field: 'repeatable', context: fCtx });
      const def = optionalString({ obj: flagRec, field: 'default', context: fCtx });
      const enumVals = optionalStringArray({ obj: flagRec, field: 'enum', context: fCtx });
      const env = optionalString({ obj: flagRec, field: 'env', context: fCtx });
      const flagDeprecated = optionalBoolean({ obj: flagRec, field: 'deprecated', context: fCtx });

      if (short !== undefined) {
        flag.short = short;
      }
      if (required !== undefined) {
        flag.required = required;
      }
      if (repeatable !== undefined) {
        flag.repeatable = repeatable;
      }
      if (def !== undefined) {
        flag.default = def;
      }
      if (enumVals !== undefined) {
        flag.enum = enumVals;
      }
      if (env !== undefined) {
        flag.env = env;
      }
      if (flagDeprecated !== undefined) {
        flag.deprecated = flagDeprecated;
      }
      return flag;
    });
  }

  if (rec['exitCodes'] !== undefined) {
    if (!Array.isArray(rec['exitCodes'])) {
      throw new Error(`Invalid ${context}: "exitCodes" must be an array`);
    }
    item.exitCodes = rec['exitCodes'].map((rawCode, idx) => {
      const eCtx = `${context}.exitCodes[${idx}]`;
      const codeRec = assertRecord(rawCode, eCtx);
      const code = codeRec['code'];
      if (typeof code !== 'number' || !Number.isInteger(code)) {
        throw new Error(`Invalid ${eCtx}: "code" must be an integer`);
      }
      return {
        code,
        meaning: requireString({ obj: codeRec, field: 'meaning', context: eCtx }),
      };
    });
  }

  return item;
}

function parseMcpItem(raw: unknown, context: string): McpItem {
  const rec = assertRecord(raw, context);
  const id = requireNonEmptyString({ obj: rec, field: 'id', context });
  const name = requireNonEmptyString({ obj: rec, field: 'name', context });
  const rawCategory = rec['category'];
  if (typeof rawCategory !== 'string' || !VALID_MCP_CATEGORIES.has(rawCategory as McpCategory)) {
    throw new Error(`Invalid ${context}: unsupported MCP category "${String(rawCategory)}"`);
  }

  const item: McpItem = {
    id,
    name,
    category: rawCategory as McpCategory,
    summary: requireString({ obj: rec, field: 'summary', context }),
  };

  const group = optionalString({ obj: rec, field: 'group', context });
  const scope = optionalString({ obj: rec, field: 'scope', context });
  const operation = optionalString({ obj: rec, field: 'operation', context });
  const description = optionalString({ obj: rec, field: 'description', context });
  const uriTemplate = optionalString({ obj: rec, field: 'uriTemplate', context });
  const uiPath = optionalString({ obj: rec, field: 'uiPath', context });
  const deliveryModes = optionalStringArray({ obj: rec, field: 'deliveryModes', context });
  const outputDescription = optionalString({ obj: rec, field: 'outputDescription', context });
  const seeAlso = optionalStringArray({ obj: rec, field: 'seeAlso', context });
  const examples = parseExamples(rec['examples'], context);

  if (group !== undefined) {
    item.group = group;
  }
  if (scope !== undefined) {
    item.scope = scope;
  }
  if (operation !== undefined) {
    item.operation = operation;
  }
  if (description !== undefined) {
    item.description = description;
  }
  if (uriTemplate !== undefined) {
    item.uriTemplate = uriTemplate;
  }
  if (uiPath !== undefined) {
    item.uiPath = uiPath;
  }
  if (deliveryModes !== undefined) {
    item.deliveryModes = deliveryModes;
  }
  if (outputDescription !== undefined) {
    item.outputDescription = outputDescription;
  }
  if (seeAlso !== undefined) {
    item.seeAlso = seeAlso;
  }
  if (examples !== undefined) {
    item.examples = examples;
  }

  if (rec['annotations'] !== undefined) {
    const annRec = assertRecord(rec['annotations'], `${context}.annotations`);
    const annotations: NonNullable<McpItem['annotations']> = {};
    const readOnly = optionalBoolean({
      obj: annRec,
      field: 'readOnly',
      context: `${context}.annotations`,
    });
    const destructive = optionalBoolean({
      obj: annRec,
      field: 'destructive',
      context: `${context}.annotations`,
    });
    const idempotent = optionalBoolean({
      obj: annRec,
      field: 'idempotent',
      context: `${context}.annotations`,
    });
    if (readOnly !== undefined) {
      annotations.readOnly = readOnly;
    }
    if (destructive !== undefined) {
      annotations.destructive = destructive;
    }
    if (idempotent !== undefined) {
      annotations.idempotent = idempotent;
    }
    item.annotations = annotations;
  }

  if (rec['params'] !== undefined) {
    if (!Array.isArray(rec['params'])) {
      throw new Error(`Invalid ${context}: "params" must be an array`);
    }
    item.params = rec['params'].map((rawParam, idx): McpParam => {
      const pCtx = `${context}.params[${idx}]`;
      const paramRec = assertRecord(rawParam, pCtx);
      const param: McpParam = {
        name: requireNonEmptyString({ obj: paramRec, field: 'name', context: pCtx }),
        type: requireString({ obj: paramRec, field: 'type', context: pCtx }),
        description: requireString({ obj: paramRec, field: 'description', context: pCtx }),
      };
      const required = optionalBoolean({ obj: paramRec, field: 'required', context: pCtx });
      const def = optionalString({ obj: paramRec, field: 'default', context: pCtx });
      const enumVals = optionalStringArray({ obj: paramRec, field: 'enum', context: pCtx });
      if (required !== undefined) {
        param.required = required;
      }
      if (def !== undefined) {
        param.default = def;
      }
      if (enumVals !== undefined) {
        param.enum = enumVals;
      }
      return param;
    });
  }

  if (rec['inputSchema'] !== undefined) {
    item.inputSchema = assertRecord(rec['inputSchema'], `${context}.inputSchema`);
  }

  return item;
}

function parseEnvItem(raw: unknown, context: string): EnvItem {
  const rec = assertRecord(raw, context);
  const item: EnvItem = {
    id: requireNonEmptyString({ obj: rec, field: 'id', context }),
    name: requireNonEmptyString({ obj: rec, field: 'name', context }),
    type: requireString({ obj: rec, field: 'type', context }),
    description: requireString({ obj: rec, field: 'description', context }),
  };

  const group = optionalString({ obj: rec, field: 'group', context });
  const required = optionalBoolean({ obj: rec, field: 'required', context });
  const requiredInProd = optionalBoolean({ obj: rec, field: 'requiredInProd', context });
  const def = optionalString({ obj: rec, field: 'default', context });
  const secret = optionalBoolean({ obj: rec, field: 'secret', context });
  const deprecated = optionalBoolean({ obj: rec, field: 'deprecated', context });
  const example = optionalString({ obj: rec, field: 'example', context });
  const usedBy = optionalStringArray({ obj: rec, field: 'usedBy', context });
  const seeAlso = optionalStringArray({ obj: rec, field: 'seeAlso', context });

  if (group !== undefined) {
    item.group = group;
  }
  if (required !== undefined) {
    item.required = required;
  }
  if (requiredInProd !== undefined) {
    item.requiredInProd = requiredInProd;
  }
  if (def !== undefined) {
    item.default = def;
  }
  if (secret !== undefined) {
    item.secret = secret;
  }
  if (deprecated !== undefined) {
    item.deprecated = deprecated;
  }
  if (example !== undefined) {
    item.example = example;
  }
  if (usedBy !== undefined) {
    item.usedBy = usedBy;
  }
  if (seeAlso !== undefined) {
    item.seeAlso = seeAlso;
  }

  return item;
}

function parseModelItem(raw: unknown, context: string): ModelItem {
  const rec = assertRecord(raw, context);
  if (!Array.isArray(rec['fields'])) {
    throw new Error(`Invalid ${context}: "fields" must be an array`);
  }

  const fields: ModelField[] = rec['fields'].map((rawField, idx) => {
    const fCtx = `${context}.fields[${idx}]`;
    const fieldRec = assertRecord(rawField, fCtx);
    const field: ModelField = {
      name: requireNonEmptyString({ obj: fieldRec, field: 'name', context: fCtx }),
      type: requireString({ obj: fieldRec, field: 'type', context: fCtx }),
      description: requireString({ obj: fieldRec, field: 'description', context: fCtx }),
    };
    const required = optionalBoolean({ obj: fieldRec, field: 'required', context: fCtx });
    const nullable = optionalBoolean({ obj: fieldRec, field: 'nullable', context: fCtx });
    const def = optionalString({ obj: fieldRec, field: 'default', context: fCtx });
    const enumVals = optionalStringArray({ obj: fieldRec, field: 'enum', context: fCtx });
    const ref = optionalString({ obj: fieldRec, field: 'ref', context: fCtx });

    if (required !== undefined) {
      field.required = required;
    }
    if (nullable !== undefined) {
      field.nullable = nullable;
    }
    if (def !== undefined) {
      field.default = def;
    }
    if (enumVals !== undefined) {
      field.enum = enumVals;
    }
    if (ref !== undefined) {
      field.ref = ref;
    }
    return field;
  });

  const item: ModelItem = {
    id: requireNonEmptyString({ obj: rec, field: 'id', context }),
    name: requireNonEmptyString({ obj: rec, field: 'name', context }),
    summary: requireString({ obj: rec, field: 'summary', context }),
    fields,
  };

  const group = optionalString({ obj: rec, field: 'group', context });
  const format = optionalString({ obj: rec, field: 'format', context });
  const description = optionalString({ obj: rec, field: 'description', context });
  const seeAlso = optionalStringArray({ obj: rec, field: 'seeAlso', context });
  const examples = parseExamples(rec['examples'], context);

  if (group !== undefined) {
    item.group = group;
  }
  if (format !== undefined) {
    item.format = format;
  }
  if (description !== undefined) {
    item.description = description;
  }
  if (seeAlso !== undefined) {
    item.seeAlso = seeAlso;
  }
  if (examples !== undefined) {
    item.examples = examples;
  }

  if (rec['relations'] !== undefined) {
    if (!Array.isArray(rec['relations'])) {
      throw new Error(`Invalid ${context}: "relations" must be an array`);
    }
    item.relations = rec['relations'].map((rawRel, idx) => {
      const rCtx = `${context}.relations[${idx}]`;
      const relRec = assertRecord(rawRel, rCtx);
      const rel: { target: string; kind: string; description?: string } = {
        target: requireNonEmptyString({ obj: relRec, field: 'target', context: rCtx }),
        kind: requireNonEmptyString({ obj: relRec, field: 'kind', context: rCtx }),
      };
      const relDesc = optionalString({ obj: relRec, field: 'description', context: rCtx });
      if (relDesc !== undefined) {
        rel.description = relDesc;
      }
      return rel;
    });
  }

  return item;
}

function assertUniqueItemIds(items: readonly { id: string }[], slug: string): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) {
      throw new Error(`Duplicate reference item id "${item.id}" in "${slug}"`);
    }
    seen.add(item.id);
  }
}

export interface ParseRefPageOptions {
  raw: unknown;
  expectedSourceRef?: string;
}

export function parseRefPage(options: ParseRefPageOptions): RefPageData {
  const obj = assertRecord(options.raw, 'reference page');
  if (obj['schemaVersion'] !== 1) {
    throw new Error(
      `Unsupported reference page schemaVersion: ${String(obj['schemaVersion'])} (expected 1)`,
    );
  }

  const kind = requireRefKind(obj['kind'], 'reference page');
  const slug = requireNonEmptyString({ obj, field: 'slug', context: 'reference page' });
  const context = `reference "${slug}"`;
  const title = requireNonEmptyString({ obj, field: 'title', context });
  const sourceRef = requireNonEmptyString({ obj, field: 'sourceRef', context });
  const intro = requireString({ obj, field: 'intro', context });
  const generatedBy = optionalString({ obj, field: 'generatedBy', context });

  if (options.expectedSourceRef !== undefined && sourceRef !== options.expectedSourceRef) {
    throw new Error(
      `Reference "${slug}" sourceRef "${sourceRef}" does not match expected docs version "${options.expectedSourceRef}"`,
    );
  }

  const groups = parseGroups(obj['groups'], context);
  const rawItems = obj['items'];
  if (!Array.isArray(rawItems)) {
    throw new Error(`Invalid ${context}: "items" must be an array`);
  }

  switch (kind) {
    case 'cli': {
      const items = rawItems.map((entry, idx) => parseCliItem(entry, `${context}.items[${idx}]`));
      assertUniqueItemIds(items, slug);
      const page: CliRefPage = {
        schemaVersion: 1,
        kind: 'cli',
        title,
        slug,
        sourceRef,
        intro,
        groups,
        items,
      };
      if (generatedBy !== undefined) {
        page.generatedBy = generatedBy;
      }
      const globalFlags = optionalStringArray({ obj, field: 'globalFlags', context });
      if (globalFlags !== undefined) {
        page.globalFlags = globalFlags;
      }
      return page;
    }
    case 'mcp': {
      const items = rawItems.map((entry, idx) => parseMcpItem(entry, `${context}.items[${idx}]`));
      assertUniqueItemIds(items, slug);
      const page: McpRefPage = {
        schemaVersion: 1,
        kind: 'mcp',
        title,
        slug,
        sourceRef,
        intro,
        groups,
        items,
      };
      if (generatedBy !== undefined) {
        page.generatedBy = generatedBy;
      }
      return page;
    }
    case 'env': {
      const items = rawItems.map((entry, idx) => parseEnvItem(entry, `${context}.items[${idx}]`));
      assertUniqueItemIds(items, slug);
      const page: EnvRefPage = {
        schemaVersion: 1,
        kind: 'env',
        title,
        slug,
        sourceRef,
        intro,
        groups,
        items,
      };
      if (generatedBy !== undefined) {
        page.generatedBy = generatedBy;
      }
      return page;
    }
    case 'model': {
      const items = rawItems.map((entry, idx) => parseModelItem(entry, `${context}.items[${idx}]`));
      assertUniqueItemIds(items, slug);
      const page: ModelRefPage = {
        schemaVersion: 1,
        kind: 'model',
        title,
        slug,
        sourceRef,
        intro,
        groups,
        items,
      };
      if (generatedBy !== undefined) {
        page.generatedBy = generatedBy;
      }
      return page;
    }
  }
}

export function refPageAnchors(page: RefPageData): string[] {
  const anchors: string[] = [];
  const seen = new Set<string>();

  const add = (id: string): void => {
    if (seen.has(id)) {
      return;
    }
    seen.add(id);
    anchors.push(id);
  };

  for (const group of page.groups) {
    add(group.id);
  }

  if (page.kind === 'cli' && page.items.some((item) => item.deprecated === true)) {
    add('deprecated');
  }

  for (const item of page.items) {
    add(item.id);
  }

  return anchors;
}

export function refPageToToc(page: RefPageData): TocItem[] {
  const toc: TocItem[] = [];
  const activeGroupIds = new Set<string>();
  let hasDeprecatedCli = false;

  if (page.kind === 'cli') {
    for (const item of page.items) {
      if (item.deprecated) {
        hasDeprecatedCli = true;
        continue;
      }
      if (item.group) {
        activeGroupIds.add(item.group);
      }
    }
  }

  if (page.kind !== 'cli') {
    for (const item of page.items) {
      if (item.group) {
        activeGroupIds.add(item.group);
      }
    }
  }

  for (const group of page.groups) {
    if (!activeGroupIds.has(group.id)) {
      continue;
    }
    toc.push({
      id: group.id,
      text: group.title,
      depth: 2,
    });
  }

  if (hasDeprecatedCli && !toc.some((entry) => entry.id === 'deprecated')) {
    toc.push({
      id: 'deprecated',
      text: 'Deprecated',
      depth: 2,
    });
  }

  return toc;
}

function escapeTableCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function isRedundantFieldDescription(options: { name: string; description: string }): boolean {
  const cleaned = options.description
    .trim()
    .replace(/^`+|`+$/g, '')
    .replace(/\.+$/, '')
    .trim()
    .toLowerCase();

  if (cleaned.length === 0) {
    return true;
  }

  const nameLower = options.name.trim().toLowerCase();
  if (cleaned === nameLower) {
    return true;
  }

  const normalizedName = nameLower.replace(/[_.]+/g, ' ');
  return cleaned === normalizedName;
}

function renderCliItemMarkdown(item: CliItem): string {
  const lines: string[] = [];
  lines.push(`### \`${item.path.join(' ')}\``);
  lines.push('');

  if (item.summary.trim().length > 0) {
    lines.push(item.summary.trim());
    lines.push('');
  }

  if (item.usage.trim().length > 0) {
    lines.push('```console');
    lines.push(`$ ${item.usage.trim()}`);
    lines.push('```');
    lines.push('');
  }

  if (item.description && item.description.trim().length > 0) {
    if (item.description.includes('\n')) {
      lines.push('```text');
      lines.push(item.description.trimEnd());
      lines.push('```');
    }
    if (!item.description.includes('\n')) {
      lines.push(item.description.trim());
    }
    lines.push('');
  }

  if (item.flags && item.flags.length > 0) {
    const hasDescriptions = item.flags.some((flag) => flag.description.trim().length > 0);
    if (hasDescriptions) {
      lines.push('| Flag | Type | Default | Description |');
      lines.push('| --- | --- | --- | --- |');
      for (const flag of item.flags) {
        const flagName = flag.short ? `\`${flag.name}\`, \`${flag.short}\`` : `\`${flag.name}\``;
        const def = flag.default ? `\`${escapeTableCell(flag.default)}\`` : '';
        lines.push(
          `| ${flagName} | \`${escapeTableCell(flag.type)}\` | ${def} | ${escapeTableCell(flag.description)} |`,
        );
      }
      lines.push('');
    }
    if (!hasDescriptions) {
      const names = item.flags.map((flag) =>
        flag.short ? `\`${flag.name}\` (\`${flag.short}\`)` : `\`${flag.name}\``,
      );
      lines.push(`Flags: ${names.join(', ')}`);
      lines.push('');
    }
  }

  if (item.exitCodes && item.exitCodes.length > 0) {
    lines.push('| Exit code | Meaning |');
    lines.push('| --- | --- |');
    for (const entry of item.exitCodes) {
      lines.push(`| \`${entry.code}\` | ${escapeTableCell(entry.meaning)} |`);
    }
    lines.push('');
  }

  return lines.join('\n').trimEnd();
}

function renderMcpItemMarkdown(item: McpItem): string {
  const lines: string[] = [];
  lines.push(`### \`${item.name}\``);
  lines.push('');

  const metaParts: string[] = [`Category: \`${item.category}\``];
  if (item.scope) {
    metaParts.push(`Scope: \`${item.scope}\``);
  }
  if (item.operation) {
    metaParts.push(`Operation: \`${item.operation}\``);
  }
  if (item.uriTemplate) {
    metaParts.push(`URI: \`${item.uriTemplate}\``);
  }
  if (item.deliveryModes && item.deliveryModes.length > 0) {
    metaParts.push(`Delivery: ${item.deliveryModes.map((m) => `\`${m}\``).join(', ')}`);
  }
  if (item.category === 'human_only') {
    const target = item.uiPath ? ` via \`${item.uiPath}\`` : '';
    metaParts.push(`Human approval required${target}`);
  }
  lines.push(metaParts.join(' · '));
  lines.push('');

  if (item.summary.trim().length > 0) {
    lines.push(item.summary.trim());
    lines.push('');
  }

  if (item.description && item.description.trim().length > 0) {
    lines.push(item.description.trim());
    lines.push('');
  }

  if (item.params && item.params.length > 0) {
    const ordered = item.params.toSorted(
      (a, b) => Number(Boolean(b.required)) - Number(Boolean(a.required)),
    );
    lines.push('| Parameter | Type | Required | Description |');
    lines.push('| --- | --- | --- | --- |');
    for (const param of ordered) {
      const req = param.required ? 'yes' : 'no';
      const enumSuffix =
        param.enum && param.enum.length > 0
          ? ` Values: ${param.enum.map((v) => `\`${escapeTableCell(v)}\``).join(', ')}.`
          : '';
      lines.push(
        `| \`${escapeTableCell(param.name)}\` | \`${escapeTableCell(param.type)}\` | ${req} | ${escapeTableCell(param.description)}${enumSuffix} |`,
      );
    }
    lines.push('');
  }

  return lines.join('\n').trimEnd();
}

function renderEnvItemMarkdown(item: EnvItem): string {
  const lines: string[] = [];
  lines.push(`### \`${item.name}\``);
  lines.push('');

  const metaParts: string[] = [`Type: \`${item.type}\``];
  if (item.default !== undefined) {
    metaParts.push(`Default: \`${item.default}\``);
  }
  if (item.required) {
    metaParts.push('Required');
  }
  if (item.requiredInProd) {
    metaParts.push('Required in production');
  }
  if (item.secret) {
    metaParts.push('Secret');
  }
  if (item.deprecated) {
    metaParts.push('Deprecated');
  }
  if (item.usedBy && item.usedBy.length > 0) {
    metaParts.push(`Used by: ${item.usedBy.map((u) => `\`${u}\``).join(', ')}`);
  }
  lines.push(metaParts.join(' · '));
  lines.push('');

  if (item.description.trim().length > 0) {
    lines.push(item.description.trim());
    lines.push('');
  }

  // SPEC A7: A secret never shows an example.
  if (!item.secret && item.example !== undefined && item.example.trim().length > 0) {
    lines.push(`Example: \`${item.example.trim()}\``);
    lines.push('');
  }

  return lines.join('\n').trimEnd();
}

function renderModelItemMarkdown(item: ModelItem): string {
  const lines: string[] = [];
  lines.push(`### \`${item.name}\``);
  lines.push('');

  if (item.summary.trim().length > 0) {
    lines.push(item.summary.trim());
    lines.push('');
  }

  if (item.description && item.description.trim().length > 0) {
    lines.push(item.description.trim());
    lines.push('');
  }

  if (item.fields.length > 0) {
    const fieldRows = item.fields.map((field) => ({
      field,
      desc: isRedundantFieldDescription({ name: field.name, description: field.description })
        ? ''
        : field.description.trim(),
    }));
    const includeDesc = fieldRows.some((row) => row.desc.length > 0);

    if (includeDesc) {
      lines.push('| Field | Type | Description |');
      lines.push('| --- | --- | --- |');
      for (const row of fieldRows) {
        lines.push(
          `| \`${escapeTableCell(row.field.name)}\` | \`${escapeTableCell(row.field.type)}\` | ${escapeTableCell(row.desc)} |`,
        );
      }
      lines.push('');
    }
    if (!includeDesc) {
      lines.push('| Field | Type |');
      lines.push('| --- | --- |');
      for (const row of fieldRows) {
        lines.push(
          `| \`${escapeTableCell(row.field.name)}\` | \`${escapeTableCell(row.field.type)}\` |`,
        );
      }
      lines.push('');
    }
  }

  return lines.join('\n').trimEnd();
}

function renderGroupedItems<T extends { group?: string }>(options: {
  groups: readonly RefGroup[];
  items: readonly T[];
  renderItem: (item: T) => string;
}): string[] {
  const sections: string[] = [];
  const byGroup = new Map<string, T[]>();
  const ungrouped: T[] = [];

  for (const item of options.items) {
    if (!item.group) {
      ungrouped.push(item);
      continue;
    }
    const list = byGroup.get(item.group);
    if (list) {
      list.push(item);
      continue;
    }
    byGroup.set(item.group, [item]);
  }

  for (const group of options.groups) {
    const list = byGroup.get(group.id);
    if (!list || list.length === 0) {
      continue;
    }
    const groupLines: string[] = [`## ${group.title}`];
    if (group.description.trim().length > 0) {
      groupLines.push('', group.description.trim());
    }
    for (const item of list) {
      groupLines.push('', options.renderItem(item));
    }
    sections.push(groupLines.join('\n'));
  }

  if (ungrouped.length > 0) {
    const otherLines: string[] = ['## Other'];
    for (const item of ungrouped) {
      otherLines.push('', options.renderItem(item));
    }
    sections.push(otherLines.join('\n'));
  }

  return sections;
}

export function refPageToMarkdown(page: RefPageData): string {
  // SPEC A7: `intro` names source files; never show it to readers.
  const sections: string[] = [`# ${page.title}`];

  switch (page.kind) {
    case 'cli': {
      const activeItems = page.items.filter((item) => !item.deprecated);
      const deprecatedItems = page.items.filter((item) => item.deprecated === true);

      sections.push(
        ...renderGroupedItems({
          groups: page.groups,
          items: activeItems,
          renderItem: renderCliItemMarkdown,
        }),
      );

      if (deprecatedItems.length > 0) {
        const depLines: string[] = ['## Deprecated'];
        for (const item of deprecatedItems) {
          depLines.push('', renderCliItemMarkdown(item));
        }
        sections.push(depLines.join('\n'));
      }
      break;
    }
    case 'mcp': {
      sections.push(
        ...renderGroupedItems({
          groups: page.groups,
          items: page.items,
          renderItem: renderMcpItemMarkdown,
        }),
      );
      break;
    }
    case 'env': {
      sections.push(
        ...renderGroupedItems({
          groups: page.groups,
          items: page.items,
          renderItem: renderEnvItemMarkdown,
        }),
      );
      break;
    }
    case 'model': {
      sections.push(
        ...renderGroupedItems({
          groups: page.groups,
          items: page.items,
          renderItem: renderModelItemMarkdown,
        }),
      );
      break;
    }
  }

  return `${sections.join('\n\n')}\n`;
}
