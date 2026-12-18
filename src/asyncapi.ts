import { isDeepStrictEqual } from 'node:util';
import { draft07Format, draft07Schema, matchesDraft07 } from './asyncapi-schema.js';
import type {
  AsyncapiAction,
  AsyncapiChannel,
  AsyncapiDocument,
  AsyncapiMountDescriptor,
  AsyncapiOptions,
  AsyncapiParameter,
  AsyncapiReference,
  RealtimeAsyncapiChannel,
  RealtimeAsyncapiMessage,
} from './asyncapi-types.js';
import { Schema, type JSONSchema, type StandardTypedV1 } from './schema.js';
import type { JSONValue } from './openapi-types.js';
import { copyJSON, isRecord, resolvePointer } from './utils/json.js';
import { writeJsonDocument } from './utils/write-json-document.js';

const actions = ['receive', 'send'] as const;
const componentId = /^[\w-]+$/;

function reference(...keys: string[]): AsyncapiReference {
  return {
    $ref:
      '#/' +
      keys
        .map((key) => encodeURIComponent(key.replaceAll('~', '~0').replaceAll('/', '~1')))
        .join('/'),
  };
}

function generatedId(...parts: string[]): string {
  return parts.map((part) => Buffer.from(part).toString('hex')).join('-');
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function requireRecord(value: unknown, label: string): asserts value is Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${label} must be an object.`);
}

function stringFields(value: object, fields: string[], label: string): void {
  for (const field of fields) {
    const entry = Reflect.get(value, field);
    if (entry !== undefined && typeof entry !== 'string')
      throw new Error(`${label}.${field} must be a string.`);
  }
}

function validateSecurity(security: unknown, document: AsyncapiDocument): void {
  if (security === undefined) return;
  if (!Array.isArray(security))
    throw new Error('AsyncAPI security must be an array of references.');
  for (const entry of security) {
    const seen = new Set<string>();
    let current: unknown = entry;
    while (isRecord(current) && Object.hasOwn(current, '$ref')) {
      const ref = current['$ref'];
      if (
        typeof ref !== 'string' ||
        !/^#\/components\/securitySchemes\/[\w-]+$/.test(ref) ||
        seen.has(ref)
      )
        throw new Error(`Invalid AsyncAPI security reference "${String(ref)}".`);
      seen.add(ref);
      current = resolvePointer(document, ref);
    }
    if (!seen.size || !isRecord(current) || !text(current['type']))
      throw new Error(`Unresolved AsyncAPI security reference "${[...seen].at(-1)}".`);
  }
}

function validateOptions(document: AsyncapiDocument, includeUndocumented: unknown): void {
  if (typeof includeUndocumented !== 'boolean')
    throw new Error('AsyncAPI includeUndocumented must be a boolean.');
  if (!text(document.info.title) || !text(document.info.version))
    throw new Error('AsyncAPI info requires a non-empty title and API version.');
  stringFields(document.info, ['description', 'termsOfService'], 'AsyncAPI info');
  const { contact, license } = document.info;
  if (contact !== undefined) {
    requireRecord(contact, 'AsyncAPI info.contact');
    stringFields(contact, ['name', 'url', 'email'], 'AsyncAPI info.contact');
  }
  if (license !== undefined) {
    requireRecord(license, 'AsyncAPI info.license');
    if (!text(license.name)) throw new Error('AsyncAPI info.license requires a name.');
    stringFields(license, ['url'], 'AsyncAPI info.license');
  }
  if (!text(document.defaultContentType))
    throw new Error('AsyncAPI defaultContentType must be a non-empty string.');
  if (document.components !== undefined) requireRecord(document.components, 'AsyncAPI components');
  const schemes = document.components?.securitySchemes;
  if (schemes !== undefined) requireRecord(schemes, 'AsyncAPI security schemes');
  for (const [id, scheme] of Object.entries(schemes ?? {})) {
    if (!componentId.test(id) || !isRecord(scheme))
      throw new Error(`Invalid AsyncAPI security scheme "${id}".`);
    if ('type' in scheme && scheme['type'] === 'http' && !text(scheme['scheme']))
      throw new Error(`AsyncAPI security scheme "${id}" requires a non-empty string "scheme".`);
    validateSecurity([reference('components', 'securitySchemes', id)], document);
  }
  if (document.servers !== undefined) requireRecord(document.servers, 'AsyncAPI servers');
  for (const [id, server] of Object.entries(document.servers ?? {})) {
    if (
      !componentId.test(id) ||
      !isRecord(server) ||
      !text(server.host) ||
      !text(server.protocol) ||
      /[\s/?#]/.test(server.host) ||
      !/^[\w+.-]+$/.test(server.protocol)
    )
      throw new Error(`Invalid AsyncAPI server "${id}". Supply a host and protocol.`);
    stringFields(
      server,
      ['pathname', 'description', 'protocolVersion', 'title', 'summary'],
      `AsyncAPI server "${id}"`,
    );
    if (server.pathname !== undefined && !server.pathname.startsWith('/'))
      throw new Error(`AsyncAPI server "${id}" pathname must start with "/".`);
    validateSecurity(server.security, document);
  }
}

function selectServers(document: AsyncapiDocument, protocol: string, ids?: readonly string[]) {
  const servers = Object.entries(document.servers ?? {});
  if (ids !== undefined && (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length))
    throw new Error('AsyncAPI serverIds must be a non-empty array of distinct server IDs.');
  const matching = servers.filter(
    ([, server]) =>
      server.protocol === protocol ||
      (protocol === 'ws' && server.protocol === 'wss') ||
      (protocol === 'http' && server.protocol === 'https'),
  );
  for (const id of ids ?? []) {
    if (!matching.some(([name]) => name === id))
      throw new Error(`Unknown or incompatible AsyncAPI server "${id}" for ${protocol}.`);
  }
  if (servers.length && !matching.length)
    throw new Error(`No compatible AsyncAPI server for ${protocol}.`);
  return (ids ?? matching.map(([name]) => name)).map((id) => reference('servers', id));
}

function channelAddress(pattern: string): string {
  if (!pattern.startsWith('/') || /[*{}?#\\\s]/.test(pattern))
    throw new Error(`Invalid realtime pattern "${pattern}".`);
  return pattern.replace(/(^|\/):([^/]+)/g, '$1{$2}');
}

function parametersFor(address: string, declared: RealtimeAsyncapiChannel['parameters']) {
  const names = [...address.matchAll(/\{([\w-]+)\}/g)].map(([, name]) => name!);
  if (/[{}]/.test(address.replace(/\{[\w-]+\}/g, '')) || names.length !== new Set(names).size)
    throw new Error(`Invalid parameters in AsyncAPI address "${address}".`);
  if (declared !== undefined) requireRecord(declared, 'AsyncAPI parameters');
  for (const [name, parameter] of Object.entries(declared ?? {})) {
    if (!names.includes(name) || !isRecord(parameter))
      throw new Error(`Unexpected AsyncAPI parameter "${name}".`);
    stringFields(parameter, ['description', 'default', 'location'], `AsyncAPI parameter "${name}"`);
    for (const key of ['enum', 'examples'] as const) {
      const values = parameter[key];
      if (
        values !== undefined &&
        (!Array.isArray(values) || !values.every((value) => typeof value === 'string'))
      )
        throw new Error(`AsyncAPI parameter "${name}" ${key} must contain strings.`);
    }
  }
  return Object.fromEntries(
    names.map((name) => [
      name,
      Object.hasOwn(declared ?? {}, name) ? declared![name]! : ({} satisfies AsyncapiParameter),
    ]),
  );
}

function buildMessage(message: RealtimeAsyncapiMessage, schemaIds: Set<string>) {
  requireRecord(message, 'AsyncAPI message');
  const { action, schema, payload, ...metadata } = message;
  const directions = Array.isArray(action)
    ? (action as readonly AsyncapiAction[])
    : [action as AsyncapiAction];
  if (
    !directions.length ||
    new Set(directions).size !== directions.length ||
    directions.some((direction) => !actions.includes(direction))
  )
    throw new Error('Message action must be send, receive or both.');
  stringFields(
    metadata,
    ['name', 'title', 'summary', 'description', 'contentType'],
    'AsyncAPI message',
  );
  const examples = metadata.examples;
  if (
    examples !== undefined &&
    (!Array.isArray(examples) ||
      examples.some((example) => !isRecord(example) || !Object.hasOwn(example, 'payload')))
  )
    throw new Error('AsyncAPI message examples must be objects with a payload.');
  for (const example of examples ?? [])
    stringFields(example, ['name', 'summary'], 'AsyncAPI message example');
  const explicit = payload === undefined ? undefined : draft07Schema(payload, schemaIds);
  const schemas: JSONSchema[] = [];
  for (const direction of directions) {
    if (explicit !== undefined || schema === undefined) break;
    const io = direction === 'receive' ? 'input' : 'output';
    const provider = ('~standard' in schema ? schema : schema[direction]) as
      StandardTypedV1 | undefined;
    if (!provider || !Schema.canConvert(provider, io))
      throw new Error(
        `Missing ${io} JSON Schema converter for ${direction}. Supply an explicit Draft 07 payload.`,
      );
    // A bidirectional message can use one schema only if both wire schemas match.
    const localIds = schemas.length ? new Set<string>() : schemaIds;
    schemas.push(draft07Schema(Schema.toJSONSchema(provider, io, 'draft-07'), localIds));
  }
  if (schemas.length === 2 && !isDeepStrictEqual(schemas[0], schemas[1]))
    throw new Error(
      'The send and receive schemas differ. Declare distinct messages or supply one explicit payload.',
    );
  const wire = explicit ?? schemas[0];
  return {
    directions,
    definition: {
      ...metadata,
      ...(wire === undefined ? {} : { payload: { schemaFormat: draft07Format, schema: wire } }),
    },
  };
}

function validateSocketProfile(channel: AsyncapiChannel, pattern: string, protocol: string): void {
  const profile = channel['x-socket-io'];
  if (profile === undefined && protocol !== 'socketio') return;
  requireRecord(profile, 'x-socket-io');
  if (protocol !== 'socketio' || profile['path'] !== pattern)
    throw new Error('x-socket-io requires the socketio protocol and the effective transport path.');
  const namespace = profile['namespace'];
  const event = profile['event'];
  const transports = profile['transports'];
  if (namespace !== undefined && (typeof namespace !== 'string' || !namespace.startsWith('/')))
    throw new Error('x-socket-io namespace must start with "/".');
  if (event !== undefined && (!text(event) || event !== channel.address || namespace === undefined))
    throw new Error('x-socket-io event must match the channel address and have a namespace.');
  if (
    transports !== undefined &&
    (!Array.isArray(transports) ||
      !transports.length ||
      new Set(transports).size !== transports.length ||
      transports.some((value) => value !== 'polling' && value !== 'websocket'))
  )
    throw new Error('x-socket-io transports must contain distinct polling or websocket entries.');
}

function checkMessages(messages: NonNullable<AsyncapiChannel['messages']>): void {
  const earlier = new Map<string, JSONSchema>();
  for (const [id, message] of Object.entries(messages)) {
    const schema = message.payload?.schema ?? true;
    for (const [other, previous] of earlier) {
      if (isDeepStrictEqual(schema, previous))
        throw new Error(`Messages "${id}" and "${other}" have duplicate payload schemas.`);
    }
    earlier.set(id, schema);
  }
  for (const [id, message] of Object.entries(messages)) {
    for (const { payload } of message.examples ?? []) {
      const matching = [...earlier]
        .filter(([, schema]) => matchesDraft07(schema, payload))
        .map(([name]) => name);
      if (matching.length !== 1 || matching[0] !== id)
        throw new Error(
          `Example for message "${id}" must match exactly that payload schema. Matched: ${matching.join(', ') || 'none'}.`,
        );
    }
  }
}

function addChannel(
  document: AsyncapiDocument,
  metadata: RealtimeAsyncapiChannel,
  id: string,
  pattern: string,
  protocol: string,
  servers: readonly AsyncapiReference[],
  schemaIds: Set<string>,
): void {
  const {
    channelId: _channelId,
    address = channelAddress(pattern),
    parameters,
    messages,
    security,
    ...fields
  } = metadata;
  if (!text(address)) throw new Error('AsyncAPI channel address must be a non-empty string.');
  stringFields(fields, ['title', 'summary', 'description'], 'AsyncAPI channel');
  validateSecurity(security, document);
  const channel: AsyncapiChannel = { ...copyJSON(fields), address };
  const pathParameters = parametersFor(address, parameters);
  if (Object.keys(pathParameters).length) channel.parameters = copyJSON(pathParameters);
  if (servers.length) channel.servers = servers;
  if (channel.bindings !== undefined) requireRecord(channel.bindings, 'AsyncAPI channel bindings');
  if (channel.bindings && Object.hasOwn(channel.bindings, 'socketio'))
    throw new Error('Describe Socket.IO transport using the x-socket-io extension.');
  validateSocketProfile(channel, pattern, protocol);
  if ((protocol === 'ws' || protocol === 'wss') && address === channelAddress(pattern)) {
    const binding = channel.bindings?.['ws'] ?? {};
    requireRecord(binding, 'AsyncAPI WebSocket binding');
    if (binding['method'] !== undefined && binding['method'] !== 'GET')
      throw new Error('WebSocket bindings must use GET.');
    const websocket: Record<string, JSONValue> = {
      bindingVersion: '0.1.0',
      ...(binding as Record<string, JSONValue>),
      method: 'GET',
    };
    for (const name of ['query', 'headers'] as const) {
      if (binding[name] !== undefined)
        websocket[name] = draft07Schema(binding[name], schemaIds) as JSONValue;
    }
    channel.bindings = { ...channel.bindings, ws: websocket };
  }
  const byAction = { receive: [] as AsyncapiReference[], send: [] as AsyncapiReference[] };
  if (messages !== undefined) requireRecord(messages, 'AsyncAPI messages');
  const definitions = Object.entries(messages ?? {}).map(([name, message]) => {
    try {
      if (!text(name)) throw new Error('Message ID must be non-empty.');
      const { directions, definition } = buildMessage(message, schemaIds);
      for (const direction of directions)
        byAction[direction].push(reference('channels', id, 'messages', name));
      return [name, copyJSON(definition)] as const;
    } catch (cause) {
      throw new Error(`Message "${name}": ${(cause as Error).message}`, { cause });
    }
  });
  if (definitions.length) {
    channel.messages = Object.fromEntries(definitions);
    checkMessages(channel.messages);
  }
  Object.defineProperty(document.channels, id, { value: channel, enumerable: true });
  for (const action of actions) {
    if (!byAction[action].length) continue;
    document.operations[`${id}-${action}`] = {
      action,
      channel: reference('channels', id),
      messages: byAction[action],
      ...(security ? { security: copyJSON(security) } : {}),
    };
  }
}

export class Asyncapi {
  public static generate(
    descriptors: readonly AsyncapiMountDescriptor[],
    options: AsyncapiOptions = {},
  ): AsyncapiDocument {
    return this.project(descriptors, options).document;
  }

  public static async writeDocument(
    document: AsyncapiDocument,
    destination: string,
  ): Promise<void> {
    await writeJsonDocument(document, destination);
  }

  /** @internal */
  public static project(descriptors: readonly AsyncapiMountDescriptor[], options: AsyncapiOptions) {
    const {
      info,
      includeUndocumented = true,
      defaultContentType = 'application/json',
      ...metadata
    } = copyJSON(options);
    if (info !== undefined) requireRecord(info, 'AsyncAPI info');
    const document: AsyncapiDocument = {
      ...metadata,
      asyncapi: '3.1.0',
      info: { title: 'Minahasa API', version: '1.0.0', ...info },
      defaultContentType,
      channels: {},
      operations: {},
    };
    validateOptions(document, includeUndocumented);
    const sources = new Map<string, string>();
    const channelIds = new Map<AsyncapiMountDescriptor, string[]>();
    const schemaIds = new Set<string>();
    for (const mount of descriptors) {
      if (mount.asyncapi === false || (mount.asyncapi === undefined && !includeUndocumented))
        continue;
      const source = `${mount.name} ${mount.pattern}`;
      try {
        const options = mount.asyncapi ?? {};
        requireRecord(options, 'AsyncAPI mount metadata');
        const {
          protocol = mount.upgrade ? 'ws' : 'http',
          serverIds,
          channels,
          undocumented,
          ...base
        } = options;
        if (undocumented && !includeUndocumented) continue;
        if (!text(protocol)) throw new Error('AsyncAPI protocol must be a non-empty string.');
        if (channels !== undefined && !Array.isArray(channels))
          throw new Error('AsyncAPI channels must be an array.');
        const servers = selectServers(document, protocol, serverIds);
        const ids: string[] = [];
        const entries: readonly RealtimeAsyncapiChannel[] = channels?.length ? channels : [base];
        for (const channel of entries) {
          requireRecord(channel, 'AsyncAPI channel');
          const socket = channel['x-socket-io'];
          const namespace =
            isRecord(socket) && text(socket['namespace']) ? socket['namespace'] : '';
          const address = channel.address;
          if (address !== undefined && !text(address))
            throw new Error('AsyncAPI channel address must be a non-empty string.');
          const id =
            channel.channelId ??
            `channel-${generatedId(mount.name, mount.pattern, namespace, address ?? '')}`;
          if (!text(id)) throw new Error('Channel ID must be non-empty.');
          const previous = sources.get(id);
          if (previous) throw new Error(`Channel ID "${id}" conflicts with ${previous}.`);
          addChannel(document, channel, id, mount.pattern, protocol, servers, schemaIds);
          sources.set(id, source);
          ids.push(id);
        }
        channelIds.set(mount, ids);
      } catch (cause) {
        throw new Error(`AsyncAPI ${source}: ${(cause as Error).message}`, { cause });
      }
    }
    return { document, channelIds };
  }
}
