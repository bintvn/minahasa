import type { OpenapiDocument, OpenapiReference } from './openapi-types.js';
import type { JSONSchema } from './schema.js';
import { isRecord, resolvePointer } from './utils/json.js';

export function isPointer(ref: string): boolean {
  return ref === '#' || /^#(?:\/|%2f)/i.test(ref);
}

export function resolveObject<T extends object>(
  document: OpenapiDocument,
  value: T | OpenapiReference | undefined,
): T | undefined {
  const seen = new Set<string>();

  while (value && '$ref' in value) {
    const ref = value.$ref;

    if (typeof ref !== 'string') throw new Error('Expected a string $ref.');
    if (!isPointer(ref)) return undefined;
    if (seen.has(ref)) throw new Error(`Circular OpenAPI object reference "${ref}".`);

    seen.add(ref);

    const target = resolvePointer(document, ref);

    if (!isRecord(target)) throw new Error(`Unresolved OpenAPI object reference "${ref}".`);

    value = target as T;
  }
  return value as T | undefined;
}

export function visitSchema(
  schema: unknown,
  visit: (
    node: Record<string, unknown>,
    parentHasId: boolean,
    pointer: string,
    replace?: (schema: JSONSchema) => void,
  ) => void,
  parentHasId = false,
  pointer = '',
  replace?: (schema: JSONSchema) => void,
): void {
  if (!isRecord(schema)) return;

  visit(schema, parentHasId, pointer, replace);

  const hasId = parentHasId || typeof schema['$id'] === 'string';

  for (const keyword of [
    '$defs',
    'definitions',
    'properties',
    'patternProperties',
    'dependentSchemas',
  ]) {
    const map = schema[keyword];

    if (isRecord(map)) {
      for (const [key, child] of Object.entries(map)) {
        const token = key.replaceAll('~', '~0').replaceAll('/', '~1');
        visitSchema(child, visit, hasId, `${pointer}/${keyword}/${token}`, (value) => {
          map[key] = value;
        });
      }
    }
  }

  for (const keyword of ['allOf', 'anyOf', 'oneOf', 'prefixItems']) {
    const list = schema[keyword];

    if (Array.isArray(list)) {
      for (const [index, child] of list.entries()) {
        visitSchema(child, visit, hasId, `${pointer}/${keyword}/${index}`, (value) => {
          list[index] = value;
        });
      }
    }
  }

  for (const keyword of [
    'items',
    'contains',
    'additionalProperties',
    'unevaluatedProperties',
    'unevaluatedItems',
    'propertyNames',
    'if',
    'then',
    'else',
    'not',
    'contentSchema',
  ]) {
    visitSchema(schema[keyword], visit, hasId, `${pointer}/${keyword}`, (value) => {
      schema[keyword] = value;
    });
  }
}

export function componentReference(name: string): string {
  return `#/components/schemas/${encodeURIComponent(name.replaceAll('~', '~0').replaceAll('/', '~1'))}`;
}

export function rebaseProviderSchema(
  root: JSONSchema,
  component: string,
  relocated: ReadonlyMap<string, string> = new Map(),
): boolean {
  if (typeof root === 'boolean') return false;

  const references: { node: Record<string, unknown>; ref: string }[] = [];

  let resourceBoundary = false;

  visitSchema(root, (node) => {
    if ('$dynamicRef' in node || '$recursiveRef' in node)
      throw new Error('Provider schema uses a dynamic or recursive reference.');

    resourceBoundary ||= ['$id', '$anchor', '$dynamicAnchor', '$recursiveAnchor'].some(
      (key) => key in node,
    );

    const ref = node['$ref'];

    if (ref === undefined) return;
    if (typeof ref !== 'string') throw new Error('Provider schema has a non-string $ref.');
    if (isPointer(ref)) {
      const target = resolvePointer(root, ref);

      if (!isRecord(target) && typeof target !== 'boolean')
        throw new Error(`Unresolved provider reference "${ref}".`);

      references.push({ node, ref });
    } else if (!/^[a-z][a-z\d+.-]*:/i.test(ref)) {
      throw new Error(`Provider reference "${ref}" requires a resource base or anchor.`);
    }
  });

  if (resourceBoundary && (references.length || [...relocated.keys()].some(Boolean)))
    throw new Error('Provider references cannot be rebased across $id or anchors.');

  let needsComponent = false;
  const pointer = componentReference(component);

  for (const { node, ref } of references) {
    const target = decodeURIComponent(ref.slice(1));
    let parent = target;

    while (parent && !relocated.has(parent)) parent = parent.slice(0, parent.lastIndexOf('/'));

    const destination = relocated.get(parent);

    if (destination) {
      const suffix = encodeURI(target.slice(parent.length)).replaceAll('#', '%23');
      node['$ref'] = `${destination}${suffix}`;
    } else {
      node['$ref'] = `${pointer}${ref.slice(1)}`;
      needsComponent = true;
    }
  }

  return needsComponent;
}

export function verifyLocalReferences(document: OpenapiDocument): void {
  function check(ref: unknown) {
    if (ref !== undefined && typeof ref !== 'string') throw new Error('Expected a string $ref.');
    if (typeof ref === 'string' && isPointer(ref) && resolvePointer(document, ref) === undefined) {
      throw new Error(`Unresolved OpenAPI reference "${ref}".`);
    }
  }

  function checkSchema(schema: unknown) {
    visitSchema(schema, (node, parentHasId) => {
      if (!parentHasId && typeof node['$id'] !== 'string') check(node['$ref']);
    });
  }

  const mapKeys = new Set([
    'paths',
    'responses',
    'content',
    'headers',
    'links',
    'requestBodies',
    'securitySchemes',
    'examples',
    'pathItems',
    'callbacks',
    'encoding',
    'webhooks',
    'mediaTypes',
    'additionalOperations',
  ]);

  function walk(value: unknown, key?: string): void {
    if (key === 'schema' || key === 'itemSchema') {
      checkSchema(value);
    } else if (key === 'schemas' && isRecord(value)) {
      for (const schema of Object.values(value)) checkSchema(schema);
    } else if (Array.isArray(value)) {
      for (const entry of value) walk(entry);
    } else if (isRecord(value)) {
      if (key && (mapKeys.has(key) || key === 'parameters')) {
        for (const [name, entry] of Object.entries(value)) {
          if (!name.startsWith('x-') || !['paths', 'responses'].includes(key)) walk(entry);
        }
      } else {
        check(value['$ref']);

        for (const [name, entry] of Object.entries(value)) {
          if (
            name === '$ref' ||
            name === 'value' ||
            name === 'dataValue' ||
            name === 'example' ||
            name.startsWith('x-')
          )
            continue;
          walk(entry, name);
        }
      }
    }
  }
  walk(document);
}
