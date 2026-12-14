import { isIPv6 } from 'node:net';
import type { OpenapiDocument, OpenapiParameter, OpenapiReference } from './openapi-types.js';
import { resolveObject } from './openapi-references.js';
import { isRecord } from './utils/json.js';

const parameterStyles: Record<OpenapiParameter['in'], readonly string[]> = {
  path: ['matrix', 'label', 'simple'],
  query: ['form', 'spaceDelimited', 'pipeDelimited', 'deepObject'],
  header: ['simple'],
  cookie: ['form', 'cookie'],
  querystring: [],
};

export function validateParameterStyle(parameter: OpenapiParameter, location: string): void {
  const { in: parameterLocation, name, style } = parameter;

  if (
    style !== undefined &&
    (!Object.hasOwn(parameterStyles, parameterLocation) ||
      !parameterStyles[parameterLocation].includes(style))
  )
    throw new Error(
      `${location}: parameter "${name}" in "${parameterLocation}" cannot use style "${style}".`,
    );
}

function isUriReference(value: string): boolean {
  const match =
    /^(?<scheme>[a-z][a-z\d+.-]*:)?(?:\/\/(?<authority>[^/?#]*))?(?<path>[^?#]*)(?:\?(?<query>[^#]*))?(?:#(?<fragment>[^#]*))?$/i.exec(
      value,
    );
  const { scheme, authority, path = '', query = '', fragment = '' } = match?.groups ?? {};
  const invalidQueryCharacter = /[^a-z\d._~!$&'()*+,;=:@%/?-]/i;

  if (
    !match ||
    /%(?![a-f\d]{2})/i.test(value) ||
    /[^a-z\d._~!$&'()*+,;=:@%/-]/i.test(path) ||
    invalidQueryCharacter.test(query) ||
    invalidQueryCharacter.test(fragment)
  )
    return false;

  if (authority === undefined)
    return Boolean(scheme) || path.startsWith('/') || !/^[^/]*:/.test(path);

  const host =
    /^(?:[a-z\d._~!$&'()*+,;=:%-]*@)?(?:\[([^\]]+)\]|[a-z\d._~!$&'()*+,;=%-]*)(?::\d*)?$/i.exec(
      authority,
    );
  if (!host) return false;

  const literal = host[1];
  return (
    literal === undefined ||
    (!literal.includes('%') && isIPv6(literal)) ||
    /^v[a-f\d]+\.[a-z\d._~!$&'()*+,;=:-]+$/i.test(literal)
  );
}

export function validateOpenapiMetadata(document: OpenapiDocument): void {
  if (
    document.$self !== undefined &&
    (typeof document.$self !== 'string' || document.$self.includes('#'))
  )
    throw new Error('OpenAPI $self must be a URI reference without a fragment.');

  const { license, termsOfService } = document.info;
  if (license?.identifier !== undefined && license.url !== undefined)
    throw new Error('OpenAPI info.license must only declare one of identifier and url.');
  if (
    termsOfService !== undefined &&
    (typeof termsOfService !== 'string' || !isUriReference(termsOfService))
  )
    throw new Error('OpenAPI info.termsOfService must be a valid URI reference.');

  for (const [section, entries] of Object.entries(document.components ?? {})) {
    if (section.startsWith('x-') || !isRecord(entries)) continue;
    for (const name of Object.keys(entries)) {
      if (!/^[a-z\d._-]+$/i.test(name))
        throw new Error(`OpenAPI components.${section} has an invalid name "${name}".`);
    }
  }

  const tags = new Map<string, NonNullable<OpenapiDocument['tags']>[number]>();
  for (const [index, tag] of (document.tags ?? []).entries()) {
    if (tags.has(tag.name))
      throw new Error(`OpenAPI tags[${index}].name duplicates "${tag.name}".`);
    tags.set(tag.name, tag);
  }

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

  function walk(value: unknown, key?: string, location = 'OpenAPI'): void {
    if (key === 'schema' || key === 'itemSchema') {
      if (typeof value !== 'boolean' && !isRecord(value))
        throw new Error(`Invalid OpenAPI ${key}.`);

      return;
    }

    if (key === 'schemas') return;

    if (key === 'parameters' && (Array.isArray(value) || isRecord(value))) {
      for (const [name, entry] of Object.entries(value)) {
        if (!isRecord(entry)) continue;
        const parameterLocation = `${location}[${name}]`;
        const parameter = resolveObject<OpenapiParameter>(
          document,
          entry as OpenapiParameter | OpenapiReference,
        );
        if (parameter) validateParameterStyle(parameter, parameterLocation);
        walk(entry, undefined, parameterLocation);
      }
      return;
    }

    if (Array.isArray(value)) {
      for (const [index, entry] of value.entries()) walk(entry, undefined, `${location}[${index}]`);
    } else if (isRecord(value)) {
      if (key && maps.has(key)) {
        for (const [name, entry] of Object.entries(value)) {
          if (['paths', 'responses'].includes(key) && name.startsWith('x-')) continue;
          if (key === 'examples') example(entry);
          if ((key === 'content' || key === 'mediaTypes') && isRecord(entry))
            resolveObject(document, entry);

          walk(entry, undefined, `${location}.${name}`);
        }
      } else {
        encoding(value);

        if (value['example'] !== undefined && value['examples'] !== undefined)
          throw new Error('example and examples cannot be combined.');

        for (const [name, entry] of Object.entries(value)) {
          if (['$ref', 'value', 'dataValue', 'example'].includes(name) || name.startsWith('x-'))
            continue;

          walk(entry, name, `${location}.${name}`);
        }
      }
    }
  }

  walk(document);
}
