import type {
  AsyncapiMountDescriptor,
  RealtimeAsyncapi,
  RealtimeAsyncapiChannel,
} from '../asyncapi-types.js';
import type { RouteDescriptor } from '../route-types.js';
import { copyJSON, isRecord } from '../utils/json.js';
import type { RealtimeDescriptor, RealtimeHttpMethod } from './types.js';

export type RealtimeDocumentMount = AsyncapiMountDescriptor & {
  readonly httpMethods: readonly RealtimeHttpMethod[];
  readonly openapi: RealtimeDescriptor['openapi'];
  readonly openapiUndocumented?: boolean;
};

function snapshotChannel<T extends RealtimeAsyncapiChannel>(channel: T) {
  const { messages, ...metadata } = channel;
  const output = copyJSON(metadata);
  if (messages === undefined) return output;
  if (!isRecord(messages)) throw new Error('AsyncAPI messages must be an object.');
  return {
    ...output,
    messages: Object.fromEntries(
      Object.entries(messages).map(([id, message]) => {
        const { schema, ...fields } = message;
        return [
          id,
          schema === undefined
            ? copyJSON(fields)
            : {
                ...copyJSON(fields),
                schema: '~standard' in schema ? schema : { ...schema },
              },
        ];
      }),
    ),
  };
}

export function snapshotAsyncapi(
  options: RealtimeDescriptor['asyncapi'],
): RealtimeDescriptor['asyncapi'] {
  if (options === undefined || options === false) return options;
  if (!isRecord(options)) throw new Error('AsyncAPI mount metadata must be an object.');
  const { channels, ...base } = options;
  if (channels !== undefined && !Array.isArray(channels))
    throw new Error('AsyncAPI channels must be an array.');
  return {
    ...snapshotChannel<RealtimeAsyncapi>(base),
    ...(channels ? { channels: channels.map(snapshotChannel) } : {}),
  };
}

export interface RealtimeOpenapiProjection {
  readonly route: RouteDescriptor;
  readonly upgrade: boolean;
  readonly upgradeOnly: boolean;
}

export function projectRealtimeOpenapi(
  mount: RealtimeDocumentMount,
  includeUndocumented: boolean,
  endpoint?: string,
  channels?: string[],
): RealtimeOpenapiProjection[] {
  const openapi = mount.openapi;
  if (openapi === false) return [];
  const methods = new Set(mount.httpMethods);
  if (mount.upgrade) methods.add('GET');
  if (openapi !== undefined && !isRecord(openapi))
    throw new Error('OpenAPI transport metadata must be an object.');
  for (const method of Object.keys(openapi ?? {})) {
    if (!methods.has(method as RealtimeHttpMethod))
      throw new Error(
        `OpenAPI ${mount.name} ${mount.pattern}: ${method} is not owned by this transport.`,
      );
  }
  return [...methods].flatMap((method) => {
    const options = openapi?.[method];
    if (
      options === false ||
      (!includeUndocumented && (options === undefined || mount.openapiUndocumented))
    )
      return [];
    if (options !== undefined && !isRecord(options))
      throw new Error(`OpenAPI ${mount.name} ${mount.pattern}: invalid ${method} metadata.`);
    const operation = { ...options };
    delete operation['x-asyncapi'];
    const upgrade = method === 'GET' && mount.upgrade === true;
    if (operation.responses !== undefined && !isRecord(operation.responses))
      throw new Error(`OpenAPI ${method} ${mount.pattern}: responses must be an object.`);
    if (!upgrade && operation.responses?.[101] !== undefined)
      throw new Error(
        `OpenAPI ${method} ${mount.pattern}: response 101 requires an upgrade transport.`,
      );
    if (upgrade)
      operation.responses = { 101: { description: 'Switching Protocols' }, ...operation.responses };
    if (endpoint && channels?.length) operation['x-asyncapi'] = { endpoint, channels };
    return [
      {
        route: { method, pattern: mount.pattern, openapi: operation },
        upgrade,
        upgradeOnly: upgrade && !mount.httpMethods.includes('GET'),
      },
    ];
  });
}
