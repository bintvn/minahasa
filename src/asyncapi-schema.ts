import { isDeepStrictEqual } from 'node:util';
import { isSchema } from './parameter-schema.js';
import type { JSONSchema } from './schema.js';
import { copyJSON, isRecord, resolvePointer } from './utils/json.js';

export const draft07Format = 'application/schema+json;version=draft-07';

const schemaTypes = {
  array: Array.isArray,
  boolean: (value: unknown) => typeof value === 'boolean',
  integer: Number.isInteger,
  null: (value: unknown) => value === null,
  number: (value: unknown) => typeof value === 'number',
  object: isRecord,
  string: (value: unknown) => typeof value === 'string',
};
const countKeywords = [
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'minProperties',
  'maxProperties',
];
const boundKeywords = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf'];
const schemaMaps = ['properties', 'patternProperties', 'definitions', 'dependencies'];
const singleSchemas = [
  'additionalProperties',
  'additionalItems',
  'contains',
  'propertyNames',
  'not',
  'if',
  'then',
  'else',
];
const newerKeywords = [
  '$defs',
  '$anchor',
  '$dynamicAnchor',
  '$dynamicRef',
  '$recursiveAnchor',
  '$recursiveRef',
  '$vocabulary',
  'prefixItems',
  'unevaluatedItems',
  'unevaluatedProperties',
  'dependentSchemas',
  'dependentRequired',
  'minContains',
  'maxContains',
];

function strings(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === 'string') &&
    new Set(value).size === value.length
  );
}

function checkKeywords(schema: Record<string, unknown>): void {
  const dialect = schema['$schema'];
  if (
    dialect !== undefined &&
    (typeof dialect !== 'string' ||
      !/^https?:\/\/json-schema\.org\/draft-07\/schema#?$/.test(dialect))
  )
    throw new Error('Expected a Draft 07 JSON Schema.');
  for (const key of newerKeywords)
    if (Object.hasOwn(schema, key))
      throw new Error(`"${key}" is incompatible with JSON Schema Draft 07.`);
  const types = schema['type'];
  if (types !== undefined) {
    const names = typeof types === 'string' ? [types] : types;
    if (
      !strings(names) ||
      !names.length ||
      !names.every((name) => Object.hasOwn(schemaTypes, name))
    )
      throw new Error('Invalid Draft 07 type.');
  }
  if (schema['required'] !== undefined && !strings(schema['required']))
    throw new Error('Invalid Draft 07 required array.');
  for (const key of countKeywords) {
    const value = schema[key];
    if (value !== undefined && (typeof value !== 'number' || !Number.isInteger(value) || value < 0))
      throw new Error(`Invalid Draft 07 ${key}.`);
  }
  for (const key of boundKeywords) {
    const value = schema[key];
    if (value !== undefined && (typeof value !== 'number' || (key === 'multipleOf' && value <= 0)))
      throw new Error(`Invalid Draft 07 ${key}.`);
  }
  const pattern = schema['pattern'];
  if (pattern !== undefined) {
    if (typeof pattern !== 'string') throw new Error('Invalid Draft 07 pattern.');
    new RegExp(pattern, 'u');
  }
  if (schema['enum'] !== undefined && !Array.isArray(schema['enum']))
    throw new Error('Invalid Draft 07 enum.');
  if (schema['uniqueItems'] !== undefined && typeof schema['uniqueItems'] !== 'boolean')
    throw new Error('Invalid Draft 07 uniqueItems.');
}

// Inline local references so the payload remains standalone inside a Multi Format Schema Object.
export function draft07Schema(value: unknown, ids: Set<string>): JSONSchema {
  const root = copyJSON(value);
  const scopes = new Map<object, unknown>();
  const active = new Set<object>();

  function visit(node: unknown, scope?: unknown): JSONSchema {
    if (!isSchema(node)) throw new Error('Expected a Draft 07 JSON Schema object or boolean.');
    if (typeof node === 'boolean') return node;
    if (active.has(node))
      throw new Error(
        'Recursive Draft 07 references are unsupported. Supply a non-recursive payload schema.',
      );
    active.add(node);
    try {
      if (scope !== undefined) {
        if (node['$id'] !== undefined) {
          const id = node['$id'];
          if (typeof id !== 'string' || !id || id.includes('#'))
            throw new Error('Expected a Draft 07 $id without a fragment.');
          if (ids.has(id)) throw new Error(`Duplicate Draft 07 $id "${id}".`);
          ids.add(id);
          scope = node;
        }
        scopes.set(node, scope);
      }
      checkKeywords(node);
      const output = { ...node };
      delete output['$id'];
      for (const key of schemaMaps) {
        const map = node[key];
        if (map === undefined) continue;
        if (!isRecord(map)) throw new Error(`Invalid Draft 07 ${key} map.`);
        output[key] = Object.fromEntries(
          Object.entries(map).map(([name, child]) => {
            if (key === 'patternProperties') new RegExp(name, 'u');
            return [name, key === 'dependencies' && strings(child) ? child : visit(child, scope)];
          }),
        );
      }
      for (const key of singleSchemas) {
        if (node[key] !== undefined) output[key] = visit(node[key], scope);
      }
      for (const key of ['allOf', 'anyOf', 'oneOf', 'items']) {
        const child = node[key];
        if (child === undefined) continue;
        if (Array.isArray(child) && child.length)
          output[key] = child.map((entry) => visit(entry, scope));
        else if (key === 'items') output[key] = visit(child, scope);
        else throw new Error(`Invalid Draft 07 ${key} array.`);
      }
      const ref = node['$ref'];
      if (ref === undefined || scope !== undefined) return output;
      if (typeof ref !== 'string' || !/^#(?:\/|$)/.test(ref))
        throw new Error(
          `Unsupported Draft 07 reference "${String(ref)}". Use a local JSON Pointer.`,
        );
      const target = resolvePointer(scopes.get(node), ref);
      if (!isSchema(target) || (typeof target !== 'boolean' && !scopes.has(target)))
        throw new Error(`Unresolved Draft 07 reference "${ref}".`);
      return visit(target);
    } finally {
      active.delete(node);
    }
  }

  visit(root, root);
  return visit(root);
}

export function matchesDraft07(schema: JSONSchema, value: unknown): boolean {
  if (typeof schema === 'boolean') return schema;
  const rule = schema as {
    type?: (keyof typeof schemaTypes)[] | keyof typeof schemaTypes;
    const?: unknown;
    enum?: unknown[];
    allOf?: JSONSchema[];
    anyOf?: JSONSchema[];
    oneOf?: JSONSchema[];
    not?: JSONSchema;
    if?: JSONSchema;
    then?: JSONSchema;
    else?: JSONSchema;
    minLength?: number;
    maxLength?: number;
    pattern?: string;
    minimum?: number;
    maximum?: number;
    exclusiveMinimum?: number;
    exclusiveMaximum?: number;
    multipleOf?: number;
    minItems?: number;
    maxItems?: number;
    uniqueItems?: boolean;
    items?: JSONSchema | JSONSchema[];
    additionalItems?: JSONSchema;
    contains?: JSONSchema;
    minProperties?: number;
    maxProperties?: number;
    required?: string[];
    properties?: Record<string, JSONSchema>;
    patternProperties?: Record<string, JSONSchema>;
    additionalProperties?: JSONSchema;
    propertyNames?: JSONSchema;
    dependencies?: Record<string, string[] | JSONSchema>;
  };
  const matches = (child: JSONSchema) => matchesDraft07(child, value);
  const types = typeof rule.type === 'string' ? [rule.type] : rule.type;
  if (types && !types.some((type) => schemaTypes[type](value))) return false;
  if (Object.hasOwn(rule, 'const') && !isDeepStrictEqual(rule.const, value)) return false;
  if (rule.enum && !rule.enum.some((item) => isDeepStrictEqual(item, value))) return false;
  if (rule.allOf && !rule.allOf.every(matches)) return false;
  if (rule.anyOf && !rule.anyOf.some(matches)) return false;
  if (rule.oneOf && rule.oneOf.filter(matches).length !== 1) return false;
  if (rule.not !== undefined && matches(rule.not)) return false;
  const conditional = rule.if === undefined ? undefined : matches(rule.if) ? rule.then : rule.else;
  if (conditional !== undefined && !matches(conditional)) return false;

  if (typeof value === 'number') {
    const units = rule.multipleOf === undefined ? 0 : value / rule.multipleOf;
    return (
      value >= (rule.minimum ?? -Infinity) &&
      value <= (rule.maximum ?? Infinity) &&
      value > (rule.exclusiveMinimum ?? -Infinity) &&
      value < (rule.exclusiveMaximum ?? Infinity) &&
      Math.abs(units - Math.round(units)) <= Number.EPSILON * Math.abs(units)
    );
  }
  if (typeof value === 'string') {
    const length = [...value].length;
    return (
      length >= (rule.minLength ?? 0) &&
      length <= (rule.maxLength ?? Infinity) &&
      (rule.pattern === undefined || new RegExp(rule.pattern, 'u').test(value))
    );
  }
  if (Array.isArray(value)) {
    const { items, contains } = rule;
    return (
      value.length >= (rule.minItems ?? 0) &&
      value.length <= (rule.maxItems ?? Infinity) &&
      (!rule.uniqueItems ||
        value.every(
          (item, index) => !value.slice(0, index).some((other) => isDeepStrictEqual(item, other)),
        )) &&
      (contains === undefined || value.some((item) => matchesDraft07(contains, item))) &&
      (items === undefined ||
        value.every((item, index) =>
          matchesDraft07(
            Array.isArray(items) ? (items[index] ?? rule.additionalItems ?? true) : items,
            item,
          ),
        ))
    );
  }
  if (isRecord(value)) {
    const keys = Object.keys(value);
    if (
      keys.length < (rule.minProperties ?? 0) ||
      keys.length > (rule.maxProperties ?? Infinity) ||
      rule.required?.some((key) => !Object.hasOwn(value, key))
    )
      return false;
    for (const [key, dependency] of Object.entries(rule.dependencies ?? {})) {
      if (!Object.hasOwn(value, key)) continue;
      if (
        Array.isArray(dependency)
          ? dependency.some((name) => !Object.hasOwn(value, name))
          : !matches(dependency)
      )
        return false;
    }
    return keys.every((key) => {
      if (!matchesDraft07(rule.propertyNames ?? true, key)) return false;
      const schemas = Object.entries(rule.patternProperties ?? {})
        .filter(([pattern]) => new RegExp(pattern, 'u').test(key))
        .map(([, child]) => child);
      if (rule.properties && Object.hasOwn(rule.properties, key))
        schemas.push(rule.properties[key]!);
      if (!schemas.length) schemas.push(rule.additionalProperties ?? true);
      return schemas.every((child) => matchesDraft07(child, value[key]));
    });
  }
  return true;
}
