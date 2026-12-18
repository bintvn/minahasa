import { Asyncapi } from './asyncapi.js';
import type { AsyncapiDocument, AsyncapiHttpOptions } from './asyncapi-types.js';
import { literalSpecEndpoint, SpecEndpoint } from './spec-endpoint.js';
import { copyJSON, isRecord } from './utils/json.js';

export function asyncapiEndpoint(
  options: boolean | AsyncapiHttpOptions | undefined,
): SpecEndpoint<AsyncapiDocument, ReturnType<typeof Asyncapi.project>> | undefined {
  if (!options || (typeof options === 'object' && options.enabled === false)) return undefined;
  const {
    endpoint = '/asyncapi.json',
    enabled: _enabled,
    ...document
  } = options === true ? {} : copyJSON(options);
  if (document.info !== undefined && !isRecord(document.info))
    throw new Error('AsyncAPI info must be an object.');

  return new SpecEndpoint(
    'AsyncAPI',
    literalSpecEndpoint(endpoint, 'AsyncAPI endpoint'),
    (host) =>
      Asyncapi.project(host.getRealtimeDocumentMounts(), {
        ...document,
        info: { title: host.configuredHostname ?? 'Minahasa API', ...document.info },
      }),
    (result) => result.document,
  );
}
