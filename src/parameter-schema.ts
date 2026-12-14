import { Schema } from './schema.js';
import type { JSONSchema, StandardSchemaV1 } from './schema.js';
import { copyJSON, isRecord, resolvePointer } from './utils/json.js';

export function isSchema(value: unknown): value is JSONSchema {
  return typeof value === 'boolean' || isRecord(value);
}

export function parameterShape(value: JSONSchema, root: JSONSchema, prefix: string): JSONSchema {
  const seen = new Set<string>();

  while (isRecord(value) && typeof value['$ref'] === 'string') {
    const ref = value['$ref'];

    if (!ref.startsWith(prefix) || seen.has(ref)) {
      throw new Error('Parameter reference cannot be mapped to one wire value.');
    }

    if (
      Object.keys(value).some(
        (key) =>
          !['$ref', '$schema', '$defs', 'definitions', 'description', 'title', '$comment'].includes(
            key,
          ),
      )
    )
      throw new Error('Parameter reference has sibling constraints that require manual metadata.');

    const target = resolvePointer(root, `#${ref.slice(prefix.length)}`);

    if (!isSchema(target)) throw new Error('Parameter reference does not resolve to a schema.');

    seen.add(ref);

    value = target;
  }

  return value;
}

export function parameterArray(
  schema: JSONSchema,
  root: JSONSchema,
  prefix: string,
  allowArray: boolean,
): boolean {
  const shape = parameterShape(schema, root, prefix);

  if (typeof shape === 'boolean') return false;

  const types = Array.isArray(shape['type']) ? shape['type'] : [shape['type']];

  if (
    types.includes('object') ||
    'properties' in shape ||
    'patternProperties' in shape ||
    ['allOf', 'anyOf', 'oneOf', 'if', 'not', 'prefixItems'].some((keyword) => keyword in shape)
  )
    throw new Error('Nested or combined parameter schemas require manual serialization metadata.');

  if (!types.includes('array')) return false;

  const items = shape['items'];

  if (
    !allowArray ||
    types.length !== 1 ||
    (isSchema(items) && parameterArray(items, root, prefix, false))
  )
    throw new Error('Parameter array cannot be mapped to repeated query values.');

  return true;
}

export function parameterProperties(schema: JSONSchema) {
  let properties: Record<string, unknown> | undefined;
  let required: string[] = [];

  if (isRecord(schema)) {
    if (isRecord(schema['properties'])) properties = schema['properties'];
    if (
      Array.isArray(schema['required']) &&
      schema['required'].every((name) => typeof name === 'string')
    ) {
      required = schema['required'];
    } else if (schema['required'] !== undefined) {
      throw new Error('Parameter schema required must be an array of property names.');
    }
  }

  const structural = [
    'type',
    'properties',
    'required',
    'additionalProperties',
    '$schema',
    '$defs',
    'definitions',
    'title',
    'description',
    'default',
    'examples',
    'deprecated',
    '$comment',
    'readOnly',
    'writeOnly',
  ];

  if (
    !isRecord(schema) ||
    schema['type'] !== 'object' ||
    Object.keys(schema).some((key) => !structural.includes(key)) ||
    (schema['additionalProperties'] !== undefined &&
      typeof schema['additionalProperties'] !== 'boolean') ||
    required.some((name) => !Object.hasOwn(properties ?? {}, name))
  )
    throw new Error('Parameter schemas must be objects with individually serializable properties.');

  return { properties: properties ?? {}, required };
}

export function repeatedQueryNames(provider: StandardSchemaV1 | undefined): readonly string[] {
  if (!provider) return [];

  try {
    if (!Schema.canConvert(provider, 'input')) return [];
    const root = copyJSON(Schema.toJSONSchema(provider, 'input'));
    const { properties } = parameterProperties(parameterShape(root, root, '#'));

    return Object.keys(properties).filter((name) => {
      const schema = properties[name];
      try {
        return isSchema(schema) && parameterArray(schema, root, '#', true);
      } catch {
        return false;
      }
    });
  } catch {
    // Schema conversion is optional for runtime validation.
    return [];
  }
}
