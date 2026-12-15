import { isDeepStrictEqual } from 'node:util';
import {
  componentReference,
  isPointer,
  rebaseProviderSchema,
  visitSchema,
} from './openapi-references.js';
import type { JSONSchema } from './schema.js';
import { isRecord, resolvePointer } from './utils/json.js';

const marker = 'x-minahasa-model';
const defaultDialect = 'https://json-schema.org/draft/2020-12/schema';

interface ModelLocation {
  name: unknown;
  pointer: string;
  node: Record<string, unknown>;
  replace: ((schema: JSONSchema) => void) | undefined;
}

export function findSchemaModels(root: JSONSchema): ModelLocation[] {
  const models: ModelLocation[] = [];

  visitSchema(root, (node, _parentHasId, pointer, replace) => {
    if (Object.hasOwn(node, marker)) models.push({ name: node[marker], node, pointer, replace });
  });

  return models;
}

export function schemaMatches(
  first: JSONSchema,
  second: JSONSchema,
  dialect: string | undefined,
): boolean {
  function normalize(schema: JSONSchema): JSONSchema {
    if (!isRecord(schema) || schema['$schema'] !== defaultDialect) return schema;
    const { $schema: _, ...rest } = schema;

    return rest;
  }

  if (dialect && dialect !== defaultDialect) return isDeepStrictEqual(first, second);
  return isDeepStrictEqual(normalize(first), normalize(second));
}

export function promoteSchemaModels(
  root: JSONSchema,
  wrapper: string,
  models: readonly ModelLocation[],
  dialect: string | undefined,
): { schema: JSONSchema; components: Map<string, JSONSchema> } {
  const names = models.map(({ name }) => {
    if (typeof name !== 'string' || !/^[a-zA-Z0-9._-]+$/.test(name))
      throw new Error(`Invalid ${marker} value. Use an OpenAPI component name.`);
    return name;
  });
  const locations = new Map(
    models.map(({ pointer }, index) => [pointer, componentReference(names[index]!)]),
  );

  const referenced = new Set<unknown>();

  visitSchema(root, (node) => {
    const ref = node['$ref'];
    if (typeof ref === 'string' && isPointer(ref)) referenced.add(resolvePointer(root, ref));
  });

  const needsWrapper = rebaseProviderSchema(root, wrapper, locations);
  const inheritedDialect = isRecord(root) ? root['$schema'] : undefined;
  const components = new Map<string, JSONSchema>();
  let schema = root;

  for (const [index, { node, pointer, replace }] of [...models.entries()].reverse()) {
    const name = names[index]!;
    const ref = { $ref: locations.get(pointer)! };
    const definition = /^(.*)\/(\$defs|definitions)\/([^/]+)$/.exec(pointer);

    if (definition) {
      const [, ownerPointer, keyword, token] = definition;
      const owner = resolvePointer(root, `#${encodeURIComponent(ownerPointer!)}`);
      const map = isRecord(owner) ? owner[keyword!] : undefined;

      if (isRecord(owner) && isRecord(map) && !referenced.has(map)) {
        delete map[token!.replaceAll('~1', '/').replaceAll('~0', '~')];

        if (!Object.keys(map).length) delete owner[keyword!];
      } else {
        replace?.(ref);
      }
    } else if (replace) {
      replace(ref);
    } else {
      schema = ref;
    }

    delete node[marker];

    if (node['$schema'] === undefined && typeof inheritedDialect === 'string')
      node['$schema'] = inheritedDialect;

    const previous = components.get(name);

    if (previous !== undefined && !schemaMatches(previous, node, dialect))
      throw new Error(
        `Conflicting OpenAPI model "${name}". Use distinct names for different schemas.`,
      );

    components.set(name, node);
  }

  if (needsWrapper) {
    components.set(wrapper, root);
    schema = { $ref: componentReference(wrapper) };
  }

  return { schema, components };
}
