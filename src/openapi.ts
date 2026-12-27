import { isRouteMethod } from './http-methods.js';
import { findSchemaModels, promoteSchemaModels, schemaMatches } from './openapi-models.js';
import { validateOpenapiMetadata, validateParameterStyle } from './openapi-validation.js';
import { STATUS_CODES } from 'node:http';
import { isDeepStrictEqual } from 'node:util';
import {
  componentReference,
  rebaseProviderSchema,
  resolveObject,
  verifyLocalReferences,
} from './openapi-references.js';
import type {
  OpenapiContent,
  OpenapiDocument,
  OpenapiMediaType,
  OpenapiOperation,
  OpenapiOptions,
  OpenapiParameter,
  OpenapiReference,
  OpenapiResponse,
} from './openapi-types.js';
import type { RouteDescriptor, RouteSchema } from './route-types.js';
import type { Router } from './router.js';
import type { RealtimeOpenapiProjection } from './realtime/documents.js';
import type { JSONResponseStatus } from './types.js';
import { Schema } from './schema.js';
import {
  isSchema,
  parameterArray,
  parameterProperties,
  parameterShape,
} from './parameter-schema.js';
import type { JSONSchema, SchemaDirection, StandardSchemaV1 } from './schema.js';
import {
  getResponseMediaSchema,
  isJSONMediaType,
  isSSEMediaType,
  responseAllowsBody,
  snapshotSchema,
  sseMediaType,
} from './route-schema.js';
import { copyJSON, isRecord, resolvePointer } from './utils/json.js';
import { writeJsonDocument } from './utils/write-json-document.js';
import { compilePattern, joinPaths, normalizePath } from './utils/path.js';

const methods = new Set([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
  'HEAD',
  'QUERY',
  'TRACE',
]);
type FixedMethod =
  'get' | 'post' | 'put' | 'patch' | 'delete' | 'options' | 'head' | 'query' | 'trace';
type NamedLocation = Exclude<OpenapiParameter['in'], 'querystring'>;
const parameterLocations = {
  params: 'path',
  query: 'query',
  headers: 'header',
  cookies: 'cookie',
} as const;
const ignoredHeaders = new Set(['accept', 'content-type', 'authorization']);
const json = 'application/json';
type Parameter = OpenapiParameter | OpenapiReference;
type Response = OpenapiResponse | OpenapiReference;
type ParametersByName = Map<string, { entry: Parameter; resolved?: OpenapiParameter }>;

function sseItemSchema(contentSchema: JSONSchema): JSONSchema {
  return {
    type: 'object',
    required: ['data'],
    properties: {
      event: { type: 'string' },
      id: { type: 'string' },
      retry: { type: 'integer', minimum: 0 },
      data: {
        type: 'string',
        contentMediaType: json,
        contentSchema,
      },
    },
  };
}

function parameterKey(location: string, name: string): string {
  return `${location}:${location === 'header' ? name.toLowerCase() : name}`;
}

function ignoredParameter(location: string, name: string): boolean {
  return location === 'header' && ignoredHeaders.has(name.toLowerCase());
}

function isReference<T extends object>(value: T | OpenapiReference): value is OpenapiReference {
  return '$ref' in value;
}

function routePath(pattern: string): { path: string; shape: string; names: string[] } {
  const names = new Set<string>();
  const parts = pattern.split('/').map((segment) => {
    if (segment.startsWith(':')) {
      const name = segment.slice(1);

      if (!/^[\w.-]+$/.test(name)) throw new Error(`Unsupported path parameter "${name}".`);
      if (names.has(name)) throw new Error(`Duplicate path parameter "${name}".`);

      names.add(name);

      return { path: `{${name}}`, shape: '{}' };
    }

    if (/[{}?#\\\s]/.test(segment) || /^\.{1,2}$/.test(segment))
      throw new Error(`Unsupported OpenAPI path segment "${segment}".`);

    return { path: segment, shape: segment };
  });

  if (
    pattern.startsWith('//') ||
    /%(?![a-f\d]{2})/i.test(pattern) ||
    new URL(pattern, 'http://localhost').pathname !== pattern
  )
    throw new Error('The route pattern does not map to a literal OpenAPI path.');

  return {
    path: parts.map((part) => part.path).join('/'),
    shape: parts.map((part) => part.shape).join('/'),
    names: [...names],
  };
}

function collectParameterNames(schema: JSONSchema): string[] {
  if (!isRecord(schema)) return [];

  const names = Object.keys(isRecord(schema['properties']) ? schema['properties'] : {});

  if (Array.isArray(schema['required']))
    names.push(...schema['required'].filter((value) => typeof value === 'string'));

  for (const keyword of ['allOf', 'anyOf', 'oneOf']) {
    const list = schema[keyword];

    if (Array.isArray(list))
      for (const child of list) if (isSchema(child)) names.push(...collectParameterNames(child));
  }

  for (const keyword of ['if', 'then', 'else']) {
    const child = schema[keyword];

    if (isSchema(child)) names.push(...collectParameterNames(child));
  }

  return names;
}

class OperationBuilder {
  private readonly parameters: ParametersByName = new Map();
  private readonly document: OpenapiDocument;
  private readonly label: string;
  private readonly pathNames: readonly string[];

  constructor(document: OpenapiDocument, label: string, pathNames: readonly string[]) {
    this.document = document;
    this.label = label;
    this.pathNames = pathNames;
  }

  public build(route: RouteDescriptor, operation: OpenapiOperation): OpenapiOperation {
    if (route.method === 'TRACE' && operation.requestBody !== undefined) {
      throw new Error('TRACE cannot declare a requestBody.');
    }

    this.readParameters(operation.parameters ?? []);
    const schema = route.schema && snapshotSchema(route.schema, route.method, this.label);

    if (
      schema?.query &&
      [...this.parameters.values()].some(({ resolved }) => resolved?.in === 'querystring')
    )
      throw new Error('A querystring parameter cannot be combined with schema.query.');

    for (const [section, location] of Object.entries(parameterLocations) as [
      keyof typeof parameterLocations,
      NamedLocation,
    ][]) {
      const provider = schema?.[section];

      if (provider) this.addParameterSchemas(section, location, provider);
    }

    for (const name of this.pathNames) {
      if (!this.hasManualSchema(this.parameters.get(parameterKey('path', name))?.resolved))
        this.addParameter('path', name, { type: 'string' }, true);
    }

    for (const [key, { resolved }] of this.parameters) {
      if (resolved && !this.hasManualSchema(resolved))
        throw new Error(`Parameter ${key} requires schema or content.`);
    }

    if (schema?.body) {
      const required = schema.bodyRequired ?? true;
      const manual = this.resolve(operation.requestBody);

      if (operation.requestBody && !manual)
        throw new Error('requestBody requires a local reference when a body schema is set.');

      if (manual?.required !== undefined && manual.required !== required)
        throw new Error('Conflicting requestBody.required and schema.bodyRequired.');

      if (
        manual?.content &&
        Object.keys(manual.content).some((media) => !isJSONMediaType(media) || media.includes(';'))
      )
        throw new Error(
          'Body validation accepts application/json and application/*+json media types.',
        );

      const content = this.mergeJSON('body', 'input', schema.body, manual?.content);

      if (operation.requestBody && isReference(operation.requestBody)) {
        if (
          this.resolve(manual?.content?.[json])?.schema === undefined ||
          (manual?.required ?? false) !== required
        ) {
          throw new Error(
            'The requestBody reference must declare the matching required flag and JSON schema.',
          );
        }
      } else {
        for (const [media, entry] of Object.entries(content)) {
          if (media !== json) {
            const resolved = this.resolve(entry);
            const generated = this.resolve(content[json])!.schema!;
            if (isReference(entry)) {
              if (!resolved || !isSchema(resolved.schema))
                throw new Error(
                  'A media type reference requires a local JSON schema when a body schema is set.',
                );

              this.matchSchema(resolved.schema, generated, `body.content.${media}`);
            } else if (entry.schema === undefined) {
              content[media] = { ...entry, schema: generated };
            }
          }
        }

        operation.requestBody = { ...manual, required, content };
      }
    }

    const body = this.resolve(operation.requestBody);

    if (body && (!isRecord(body.content) || !Object.keys(body.content).length))
      throw new Error('requestBody must declare content.');

    if (body) this.checkContent(body.content);
    if (this.parameters.size || operation.parameters)
      operation.parameters = [...this.parameters.values()].map(({ entry }) => entry);

    operation.responses = this.buildResponses(route, operation.responses, schema?.responses);

    return operation;
  }

  private resolve<T extends object>(value: T | OpenapiReference | undefined): T | undefined {
    return resolveObject<T>(this.document, value);
  }

  private convert(
    section: string,
    io: SchemaDirection,
    provider: StandardSchemaV1,
    promoteModels = false,
  ) {
    const root = copyJSON(Schema.toJSONSchema(provider, io));

    if (!isSchema(root)) throw new Error('Converter did not return a JSON Schema.');

    const nameBase = `Minahasa_${this.label}_${section}_${io}`.replace(/[^a-zA-Z0-9_.-]/g, '_');
    let name = nameBase;
    let suffix = 1;
    const models = promoteModels ? findSchemaModels(root) : [];

    while (
      Object.hasOwn(this.document.components?.schemas ?? {}, name) ||
      models.some((model) => model.name === name)
    )
      name = `${nameBase}_${++suffix}`;

    const rebased = models.length === 0 && rebaseProviderSchema(root, name);

    return { root, name, rebased, models };
  }

  private saveComponent(converted: ReturnType<OperationBuilder['convert']>): JSONSchema {
    if (!converted.rebased) return converted.root;

    const components = (this.document.components ??= {});
    const schemas = (components.schemas ??= {});

    schemas[converted.name] = converted.root;

    return { $ref: componentReference(converted.name) };
  }

  private saveModels(converted: ReturnType<OperationBuilder['convert']>, section: string) {
    const dialect = this.document.jsonSchemaDialect;
    const { schema, components } = promoteSchemaModels(
      converted.root,
      converted.name,
      converted.models,
      dialect,
    );
    const schemas = ((this.document.components ??= {}).schemas ??= {});

    for (const [name, model] of components) {
      if (Object.hasOwn(schemas, name) && !schemaMatches(schemas[name]!, model, dialect))
        throw new Error(
          `${section}: Conflicting OpenAPI model "${name}". Use distinct names for different schemas.`,
        );
    }
    for (const [name, model] of components) {
      if (!Object.hasOwn(schemas, name))
        Object.defineProperty(schemas, name, {
          value: model,
          enumerable: true,
          writable: true,
          configurable: true,
        });
    }
    return schema;
  }

  private conversionError(section: string, io: SchemaDirection, cause: unknown): Error {
    const reason = cause instanceof Error ? cause.message : String(cause);

    return new Error(
      `${section} (${io}): ${reason} Supply a complete manual OpenAPI schema for this section.`,
      { cause },
    );
  }

  private mergeJSON(
    section: string,
    io: SchemaDirection,
    provider: StandardSchemaV1,
    content?: OpenapiContent,
  ): OpenapiContent {
    const entry = content?.[json];
    const manual = this.resolve<OpenapiMediaType>(entry);

    if (entry && (!manual || (isReference(entry) && !isSchema(manual.schema))))
      throw new Error(`${section} requires a local media type reference with a JSON schema.`);

    let converted: ReturnType<OperationBuilder['convert']> | undefined;

    try {
      converted = this.convert(section, io, provider, true);
    } catch (cause) {
      if (!isSchema(manual?.schema)) throw this.conversionError(section, io, cause);
    }

    const schema = converted?.models.length
      ? this.saveModels(converted, section)
      : converted
        ? this.saveComponent(converted)
        : manual!.schema!;

    const manualSchema = manual?.schema;
    const target =
      converted?.models.length && isRecord(schema) && typeof schema['$ref'] === 'string'
        ? resolvePointer(this.document, schema['$ref'])
        : undefined;
    const matchesModel =
      converted?.models.length &&
      isSchema(manualSchema) &&
      isSchema(target) &&
      schemaMatches(manualSchema, target, this.document.jsonSchemaDialect);
    if (!matchesModel) this.matchSchema(manualSchema, schema, `${section}.content.${json}`);

    return { ...content, [json]: entry && isReference(entry) ? entry : { ...manual, schema } };
  }

  private mergeSSE(
    section: string,
    provider: StandardSchemaV1,
    content?: OpenapiContent,
  ): OpenapiContent {
    const entry = content?.[sseMediaType];
    const manual = this.resolve<OpenapiMediaType>(entry);

    if (entry && (!manual || (isReference(entry) && !isSchema(manual.itemSchema))))
      throw new Error(`${section} requires a local media type reference with an itemSchema.`);

    const manualItemSchema = manual?.itemSchema;
    const manualData =
      isRecord(manualItemSchema) &&
      isRecord(manualItemSchema['properties']) &&
      isRecord(manualItemSchema['properties']['data'])
        ? manualItemSchema['properties']['data']
        : undefined;
    const rawManualContent = manualData?.['contentSchema'];
    const manualContentSchema = isSchema(rawManualContent) ? rawManualContent : undefined;
    const sseSection = `${section}.sse`;

    let converted: ReturnType<OperationBuilder['convert']> | undefined;

    try {
      converted = this.convert(sseSection, 'output', provider, true);
    } catch (cause) {
      if (!isSchema(manualItemSchema)) throw this.conversionError(sseSection, 'output', cause);
    }

    const payloadSchema = converted
      ? converted.models.length
        ? this.saveModels(converted, sseSection)
        : this.saveComponent(converted)
      : undefined;
    const itemSchema =
      payloadSchema !== undefined ? sseItemSchema(payloadSchema) : manualItemSchema!;

    const target =
      converted?.models.length &&
      isRecord(payloadSchema) &&
      typeof payloadSchema['$ref'] === 'string'
        ? resolvePointer(this.document, payloadSchema['$ref'])
        : undefined;
    const matchesModel =
      converted?.models.length &&
      isSchema(manualContentSchema) &&
      isSchema(target) &&
      schemaMatches(manualContentSchema, target, this.document.jsonSchemaDialect) &&
      isDeepStrictEqual(manualItemSchema, sseItemSchema(manualContentSchema));

    if (!matchesModel) {
      this.matchSchema(
        manualItemSchema,
        itemSchema,
        `${section}.content.${sseMediaType}.itemSchema`,
      );
    }

    return {
      ...content,
      [sseMediaType]: entry && isReference(entry) ? entry : { ...manual, itemSchema },
    };
  }

  private matchSchema(manual: JSONSchema | undefined, generated: JSONSchema, section: string) {
    if (manual !== undefined && !isDeepStrictEqual(manual, generated))
      throw new Error(`Conflicting manual and generated schema for ${section}.`);
  }

  private readParameters(parameters: readonly Parameter[]) {
    if (!Array.isArray(parameters)) throw new Error('OpenAPI parameters must be an array.');

    for (const entry of parameters) {
      const resolved = this.resolve(entry);

      if (!resolved) {
        const key = `ref:${(entry as OpenapiReference).$ref}`;

        if (this.parameters.has(key)) throw new Error(`Duplicate OpenAPI parameter ${key}.`);

        this.parameters.set(key, { entry });

        continue;
      }

      const { name, in: location, schema, content } = resolved;

      if (
        typeof name !== 'string' ||
        !name ||
        ![...Object.values(parameterLocations), 'querystring'].includes(location)
      )
        throw new Error('An OpenAPI parameter must declare its name and location.');

      if (location === 'querystring') {
        if (
          !content ||
          ['schema', 'style', 'explode', 'allowReserved', 'allowEmptyValue'].some(
            (key) => resolved[key as keyof typeof resolved] !== undefined,
          )
        )
          throw new Error(
            'A querystring parameter requires content and cannot declare schema serialization fields.',
          );

        if (
          [...this.parameters.values()].some(
            ({ resolved }) => resolved?.in === 'querystring' || resolved?.in === 'query',
          )
        )
          throw new Error('Only one querystring parameter is allowed, without query parameters.');
      } else if (
        location === 'query' &&
        [...this.parameters.values()].some(({ resolved }) => resolved?.in === 'querystring')
      )
        throw new Error('Query and querystring parameters cannot be combined.');

      if (ignoredParameter(location, name)) continue;
      validateParameterStyle(resolved, 'Invalid serialization');

      const key = parameterKey(location, name);

      if (this.parameters.has(key)) throw new Error(`Duplicate OpenAPI parameter ${key}.`);
      if (location === 'path') {
        if (!this.pathNames.includes(name)) throw new Error(`Unexpected path parameter "${name}".`);
        if (resolved.required !== true && (resolved.required !== undefined || isReference(entry))) {
          throw new Error(`Path parameter "${name}" must be required.`);
        }
        resolved.required = true;
      }

      if (
        (schema !== undefined && !isSchema(schema)) ||
        (content !== undefined &&
          (!isRecord(content) || Object.keys(content).length !== 1 || schema !== undefined))
      )
        throw new Error(`Invalid schema or content for OpenAPI parameter ${key}.`);

      if (content) this.checkContent(content);

      this.parameters.set(key, { entry, resolved });
    }
  }

  private addParameterSchemas(
    section: string,
    location: NamedLocation,
    provider: StandardSchemaV1,
  ) {
    let converted: ReturnType<OperationBuilder['convert']> | undefined;
    let required: string[] = [];
    let knownNames: string[] = [];
    let automatic: { name: string; schema: JSONSchema; array: boolean }[];

    try {
      converted = this.convert(section, 'input', provider);
      const prefix = `#/components/schemas/${converted.name}`;
      const schema = parameterShape(converted.root, converted.root, prefix);
      knownNames = collectParameterNames(schema);

      const { properties, required: requiredNames } = parameterProperties(schema);
      required = requiredNames;

      const root = converted.root;
      automatic = Object.entries(properties)
        .filter(([name]) => !ignoredParameter(location, name))
        .map(([name, schema]) => {
          if (!isSchema(schema)) throw new Error(`Invalid parameter schema for "${name}".`);
          return {
            name,
            schema,
            array: parameterArray(schema, root, prefix, location === 'query'),
          };
        });
    } catch (cause) {
      const names = [...(location === 'path' ? this.pathNames : []), ...knownNames].filter(
        (name) => !ignoredParameter(location, name),
      );

      if (
        names.length
          ? names.every((name) =>
              this.hasManualSchema(this.parameters.get(parameterKey(location, name))?.resolved),
            )
          : [...this.parameters.values()].some(
              ({ resolved }) => resolved?.in === location && this.hasManualSchema(resolved),
            )
      )
        return;

      throw this.conversionError(section, 'input', cause);
    }

    this.saveComponent(converted);

    for (const { name, schema, array } of automatic) {
      this.addParameter(
        location,
        name,
        schema,
        location === 'path' || required.includes(name),
        array,
      );
    }
  }

  private hasManualSchema(parameter?: OpenapiParameter): boolean {
    return isSchema(parameter?.schema) || Boolean(parameter?.content);
  }

  private addParameter(
    location: NamedLocation,
    name: string,
    schema: JSONSchema,
    required: boolean,
    array = false,
  ) {
    const key = parameterKey(location, name);

    if (location === 'path' && !this.pathNames.includes(name))
      throw new Error(`Unexpected path parameter "${name}".`);

    const existing = this.parameters.get(key);
    const manual = existing?.resolved;

    if (manual?.in === 'querystring')
      throw new Error('Cannot generate a named querystring parameter.');

    const { content, ...metadata } = manual ?? {};

    if (manual?.required !== undefined && manual.required !== required)
      throw new Error(`Conflicting required flag for ${key}.`);

    if (content) throw new Error(`Conflicting manual content and generated schema for ${key}.`);

    this.matchSchema(manual?.schema, schema, key);

    if (
      array &&
      ((manual?.style !== undefined && manual.style !== 'form') || manual?.explode === false)
    )
      throw new Error(`Conflicting serialization for repeated query parameter "${name}".`);

    const generated: OpenapiParameter = {
      ...metadata,
      ...(location === 'path' ? { in: location, required: true } : { in: location, required }),
      name: manual?.name ?? name,
      schema,
    };

    if (array) Object.assign(generated, { style: 'form', explode: true });
    if (existing && isReference(existing.entry)) {
      if (
        manual?.schema === undefined ||
        (manual.required ?? false) !== required ||
        (array && ((manual.style ?? 'form') !== 'form' || manual.explode === false))
      )
        throw new Error(
          `Parameter reference must contain the matching schema and serialization for ${key}.`,
        );
    } else {
      this.parameters.set(key, { entry: generated, resolved: generated });
    }
  }

  private checkContent(content: unknown): void {
    if (!isRecord(content)) throw new Error('Expected an OpenAPI content map.');

    for (const entry of Object.values(content)) {
      if (!isRecord(entry)) throw new Error('Expected an OpenAPI media type object.');

      const media = this.resolve(entry);

      if (!media) continue;
      if (['schema', 'itemSchema'].some((key) => media[key] !== undefined && !isSchema(media[key])))
        throw new Error('Expected an OpenAPI media type with a JSON Schema.');
    }
  }

  private buildResponses(
    route: RouteDescriptor,
    manual: OpenapiOperation['responses'],
    schemas?: RouteSchema['responses'],
  ): OpenapiOperation['responses'] & object {
    if (manual !== undefined && !isRecord(manual))
      throw new Error('Expected an OpenAPI responses object.');

    const responses = { ...manual };

    for (const [key, responseSchema] of Object.entries(schemas ?? {})) {
      const status = key as JSONResponseStatus;
      const entry = responses[status];
      const resolved = this.resolve<OpenapiResponse>(entry);

      if (entry && !resolved)
        throw new Error(
          `Response ${status} requires a local reference when a response schema is set.`,
        );

      const jsonSchema = getResponseMediaSchema(responseSchema, json);
      const sseSchema = getResponseMediaSchema(responseSchema, sseMediaType);
      let content = resolved?.content;

      if (jsonSchema) {
        content = this.mergeJSON(`responses.${status}`, 'output', jsonSchema, content);
      }
      if (sseSchema) {
        content = this.mergeSSE(`responses.${status}`, sseSchema, content);
      }

      if (entry && isReference(entry)) {
        if (jsonSchema && this.resolve(resolved?.content?.[json])?.schema === undefined)
          throw new Error(`Response ${status} reference must contain the matching JSON schema.`);
        if (sseSchema && this.resolve(resolved?.content?.[sseMediaType])?.itemSchema === undefined)
          throw new Error(`Response ${status} reference must contain the matching SSE itemSchema.`);
      } else {
        responses[status] = { ...resolved, ...(content === undefined ? {} : { content }) };
      }
    }

    for (const [status, entry] of Object.entries(responses)) {
      if (status.startsWith('x-')) continue;
      if (!/^(?:[1-5](?:\d\d|XX)|default)$/.test(status) || !isRecord(entry)) {
        throw new Error(`Invalid OpenAPI response "${status}".`);
      }

      const response = this.resolve<OpenapiResponse>(entry as Response);

      if (!response) continue;
      if (response.content) {
        this.checkContent(response.content);

        if (!responseAllowsBody(route.method, /^\d{3}$/.test(status) ? Number(status) : 200)) {
          if (Object.keys(response.content).some(isJSONMediaType)) {
            throw new Error(`Cannot declare JSON content for response ${status}.`);
          }
          if (Object.keys(response.content).some(isSSEMediaType)) {
            throw new Error(`Cannot declare SSE content for response ${status}.`);
          }
        }
      }

      if (!isReference(entry as Response))
        response.description ??= STATUS_CODES[Number(status)] ?? 'Response';
    }

    if (!Object.keys(responses).some((status) => !status.startsWith('x-')))
      responses.default = { description: 'Response' };

    return responses;
  }
}

function wsResponse(document: OpenapiDocument, response: Response): OpenapiResponse {
  const resolved = resolveObject<OpenapiResponse>(document, response);
  if (!resolved || resolved.content !== undefined)
    throw new Error('A WebSocket response 101 must resolve to a response without content.');
  return resolved;
}

function mergeWebSocket(
  document: OpenapiDocument,
  principal: OpenapiOperation,
  handshake: OpenapiOperation,
  explicitParameters: readonly Parameter[],
): void {
  const {
    operationId: _operationId,
    responses: { 101: upgrade, ...otherResponses } = {},
    parameters: _parameters,
    'x-asyncapi': link,
    ...metadata
  } = handshake;
  const existing = principal.responses?.[101];
  if (existing && upgrade) {
    const old = wsResponse(document, existing);
    const added = wsResponse(document, upgrade);
    for (const field of ['headers', 'links'] as const) {
      if (added[field] !== undefined && !isDeepStrictEqual(old[field], added[field]))
        throw new Error('Conflicting response 101 on the HTTP GET and WebSocket handshake.');
    }
  }
  if (upgrade && !existing) principal.responses = { ...principal.responses, 101: upgrade };

  const ordinaryParameters = principal.parameters?.map((entry) =>
    resolveObject<OpenapiParameter>(document, entry),
  );
  for (const entry of explicitParameters) {
    const parameter = resolveObject<OpenapiParameter>(document, entry);
    if (parameter?.in !== 'path') continue;
    const ordinary = ordinaryParameters?.find(
      (item) => item?.in === 'path' && item.name === parameter.name,
    );
    if (
      ordinary &&
      (!isDeepStrictEqual(ordinary.schema, parameter.schema) ||
        !isDeepStrictEqual(ordinary.content, parameter.content) ||
        (ordinary.style ?? 'simple') !== (parameter.style ?? 'simple') ||
        (ordinary.explode ?? false) !== (parameter.explode ?? false))
    )
      throw new Error(`Conflicting WebSocket path parameter "${parameter.name}".`);
  }
  if (link) {
    const current = principal['x-asyncapi'];
    if (
      isRecord(current) &&
      isRecord(link) &&
      current['endpoint'] === link['endpoint'] &&
      Array.isArray(current['channels']) &&
      Array.isArray(link['channels'])
    ) {
      principal['x-asyncapi'] = {
        ...link,
        channels: [...new Set([...current['channels'], ...link['channels']])],
      };
    } else principal['x-asyncapi'] = link;
  }
  const detail = {
    ...metadata,
    ...(explicitParameters.length ? { parameters: explicitParameters } : {}),
    ...(Object.keys(otherResponses).length ? { responses: otherResponses } : {}),
  };
  if (Object.keys(detail).length)
    principal['x-websocket-handshake'] = copyJSON(
      detail,
    ) as OpenapiOperation['x-websocket-handshake'];
}

export class Openapi {
  constructor(
    private readonly routes: readonly RouteDescriptor[] = [],
    private readonly options: OpenapiOptions = {},
  ) {}

  public async generateFile(path: string): Promise<void> {
    await Openapi.writeDocument(Openapi.generate(this.routes, this.options), path);
  }

  /** @internal */
  public static async writeDocument(document: OpenapiDocument, path: string): Promise<void> {
    await writeJsonDocument(document, path);
  }

  public static snapshot(
    router: Pick<Router, 'getRouteDescriptors'>,
    prefix?: string,
  ): RouteDescriptor[] {
    return router.getRouteDescriptors(prefix);
  }

  public static generate(
    routes: readonly RouteDescriptor[],
    options: OpenapiOptions = {},
  ): OpenapiDocument {
    return this.project(routes, options, []);
  }

  /** @internal */
  public static project(
    routes: readonly RouteDescriptor[],
    options: OpenapiOptions,
    realtime: readonly RealtimeOpenapiProjection[],
  ): OpenapiDocument {
    const { info, includeUndocumented = true, ...metadata } = copyJSON(options);
    const document: OpenapiDocument = {
      ...metadata,
      openapi: '3.2.1',
      info: { title: 'Minahasa API', version: '1.0.0', ...info },
      paths: {},
    };

    if (
      typeof document.info.title !== 'string' ||
      !document.info.title.trim() ||
      typeof document.info.version !== 'string' ||
      !document.info.version.trim()
    )
      throw new Error('OpenAPI info requires a non-empty title and API version.');

    const pathShapes = new Map<string, { path: string; source: string }>();
    const operations = new Map<string, string>();
    const ids = new Map<string, string>();
    const builders: (() => void)[] = [];
    const earlierTemplates: { method: string; regex: RegExp; source: string }[] = [];

    const sources = [
      ...routes.map((route) => ({ route, projection: undefined })),
      ...realtime.map((projection) => ({ route: projection.route, projection })),
    ];
    for (const { route, projection } of sources) {
      if (route.method === 'USE') continue;

      const pattern = route.prefix
        ? joinPaths(route.prefix, route.pattern)
        : normalizePath(route.pattern);
      const source = `${route.method} ${pattern}${route.prefix ? ` (mount "${route.prefix}", route "${route.pattern}")` : ''}`;

      if (!projection && pattern.split('/').some((segment) => segment.startsWith(':')))
        earlierTemplates.push({
          method: route.method,
          regex: compilePattern(pattern, false).regex,
          source,
        });

      if (route.openapi === false || (route.openapi === undefined && !includeUndocumented))
        continue;

      try {
        if (!isRouteMethod(route.method) || pattern.split('/').includes('*')) {
          if (route.openapi === undefined) continue;

          throw new Error(
            'Declare a concrete path and HTTP method for explicit OpenAPI documentation.',
          );
        }

        const { path, shape, names } = routePath(pattern);
        if (!projection && names.length === 0) {
          const pathname = normalizePath(path);
          const conflict = earlierTemplates.find(
            ({ method, regex }) =>
              (method === route.method || method === 'ALL') && regex.test(pathname),
          );
          if (conflict)
            throw new Error(
              `Earlier templated route ${conflict.source} can intercept this request. Register the concrete route first to give it priority.`,
            );
        }

        const existingShape = pathShapes.get(shape);

        if (existingShape && existingShape.path !== path)
          throw new Error(`Equivalent template conflicts with ${existingShape.source}.`);

        const key = `${route.method} ${path}`;
        const existing = operations.get(key);

        const operation = typeof route.openapi === 'object' ? copyJSON(route.openapi) : {};
        if (existing) {
          const ordinary = document.paths[path]?.get;
          if (!projection?.upgradeOnly || route.method !== 'GET' || !ordinary)
            throw new Error(`Duplicate operation conflicts with ${existing}.`);
          builders.push(() => {
            try {
              const parameters = operation.parameters ?? [];
              new OperationBuilder(document, key, names).build(route, operation);
              wsResponse(document, operation.responses![101]!);
              mergeWebSocket(document, ordinary, operation, parameters);
            } catch (cause) {
              throw operationError(source, cause);
            }
          });
          continue;
        }

        if (operation.operationId !== undefined) {
          if (typeof operation.operationId !== 'string' || !operation.operationId.trim())
            throw new Error('operationId must be a non-empty string.');

          const other = ids.get(operation.operationId);

          if (other)
            throw new Error(
              `Duplicate operationId "${operation.operationId}" conflicts with ${other}.`,
            );

          ids.set(operation.operationId, source);
        }

        pathShapes.set(shape, { path, source });
        operations.set(key, source);

        const item = (document.paths[path] ??= {});

        if (methods.has(route.method)) {
          item[route.method.toLowerCase() as FixedMethod] = operation;
        } else {
          (item.additionalOperations ??= {})[route.method] = operation;
        }

        builders.push(() => {
          try {
            new OperationBuilder(document, key, names).build(route, operation);
            if (projection?.upgrade) wsResponse(document, operation.responses![101]!);
          } catch (cause) {
            throw operationError(source, cause);
          }
        });
      } catch (cause) {
        throw operationError(source, cause);
      }
    }

    for (const build of builders) build();

    validateOpenapiMetadata(document);
    verifyLocalReferences(document);

    return copyJSON(document);
  }
}

function operationError(source: string, cause: unknown): Error {
  return new Error(`OpenAPI ${source}: ${cause instanceof Error ? cause.message : String(cause)}`, {
    cause,
  });
}
