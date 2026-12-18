import { Openapi } from './openapi.js';
import type { OpenapiDocument, OpenapiHttpOptions } from './openapi-types.js';
import { literalSpecEndpoint, SpecEndpoint } from './spec-endpoint.js';
import { copyJSON } from './utils/json.js';

export function openapiEndpoint(
  options: boolean | OpenapiHttpOptions | undefined,
): SpecEndpoint<OpenapiDocument> | undefined {
  if (!options || (typeof options === 'object' && options.enabled === false)) return undefined;
  // Discard the former UI option for JavaScript consumers using older configurations.
  const {
    endpoint = '/openapi.json',
    docsEndpoint: _docsEndpoint,
    enabled: _enabled,
    ...document
  } = options === true ? {} : copyJSON<OpenapiHttpOptions & { docsEndpoint?: unknown }>(options);

  return new SpecEndpoint(
    'OpenAPI',
    literalSpecEndpoint(endpoint, 'OpenAPI endpoint'),
    (application) =>
      Openapi.project(
        application.getOpenapiRouteDescriptors(),
        document,
        application.getRealtimeOpenapiProjections(document.includeUndocumented ?? true),
      ),
    (result) => result,
  );
}
