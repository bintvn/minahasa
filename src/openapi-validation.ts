import type { OpenapiDocument } from './openapi-types.js';
import { resolveObject } from './openapi-references.js';
import { isRecord } from './utils/json.js';

export function validateOpenapiMetadata(document: OpenapiDocument): void {
  if (
    document.$self !== undefined &&
    (typeof document.$self !== 'string' || document.$self.includes('#'))
  )
    throw new Error('OpenAPI $self must be a URI reference without a fragment.');

  const tags = new Map((document.tags ?? []).map((tag) => [tag.name, tag]));

  for (const tag of tags.values()) {
    const seen = new Set<string>([tag.name]);
    let parent = tag.parent;

    while (parent !== undefined) {
      if (seen.has(parent)) throw new Error(`Circular OpenAPI tag parent "${parent}".`);

      const target = tags.get(parent);

      if (!target) throw new Error(`Unknown OpenAPI tag parent "${parent}".`);

      seen.add(parent);

      parent = target.parent;
    }
  }

  function encoding(value: Record<string, unknown>) {
    if (
      value['encoding'] !== undefined &&
      (value['prefixEncoding'] !== undefined || value['itemEncoding'] !== undefined)
    )
      throw new Error('encoding cannot be combined with prefixEncoding or itemEncoding.');
  }

  function example(value: unknown) {
    if (!isRecord(value) || '$ref' in value) return;
    if (
      value['value'] !== undefined &&
      ['dataValue', 'serializedValue', 'externalValue'].some((key) => value[key] !== undefined)
    )
      throw new Error(
        'Example value cannot be combined with dataValue, serializedValue, or externalValue.',
      );

    if (
      value['serializedValue'] !== undefined &&
      (typeof value['serializedValue'] !== 'string' || value['externalValue'] !== undefined)
    )
      throw new Error(
        'Example serializedValue must be a string and cannot be combined with externalValue.',
      );
  }

  const maps = new Set([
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
      if (typeof value !== 'boolean' && !isRecord(value))
        throw new Error(`Invalid OpenAPI ${key}.`);

      return;
    }

    if (key === 'schemas') return;
    if (Array.isArray(value)) {
      for (const entry of value) walk(entry);
    } else if (isRecord(value)) {
      if (key && (maps.has(key) || key === 'parameters')) {
        for (const [name, entry] of Object.entries(value)) {
          if (['paths', 'responses'].includes(key) && name.startsWith('x-')) continue;
          if (key === 'examples') example(entry);
          if ((key === 'content' || key === 'mediaTypes') && isRecord(entry))
            resolveObject(document, entry);

          walk(entry);
        }
      } else {
        encoding(value);

        if (value['example'] !== undefined && value['examples'] !== undefined)
          throw new Error('example and examples cannot be combined.');

        for (const [name, entry] of Object.entries(value)) {
          if (['$ref', 'value', 'dataValue', 'example'].includes(name) || name.startsWith('x-'))
            continue;

          walk(entry, name);
        }
      }
    }
  }

  walk(document);
}
