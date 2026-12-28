import type { ResponseMediaType, RouteResponseSchema, RouteSchema } from './route-types.js';
import { Schema, type StandardSchemaV1 } from './schema.js';
import type { HttpMethod, JSONResponseStatus } from './types.js';
import { isRecord } from './utils/json.js';

const jsonMediaType = /^application\/(?:json|[a-z0-9!#$%&'+.^_`|~-]+\+json)$/i;
export const sseMediaType = 'text/event-stream';
export const responseMediaTypes = ['application/json', sseMediaType] as const;
const responseMediaTypeSet = new Set<PropertyKey>(responseMediaTypes);
export const requestSchemaLocations = ['params', 'query', 'headers', 'cookies', 'body'] as const;
const schemaKeys = new Set<PropertyKey>([...requestSchemaLocations, 'bodyRequired', 'responses']);

export function isJSONMediaType(value: string): boolean {
  return jsonMediaType.test(value.split(';', 1)[0]?.trim() ?? '');
}

export function isSSEMediaType(value: string): boolean {
  return (value.split(';', 1)[0]?.trim().toLowerCase() ?? '') === sseMediaType;
}

export function responseAllowsBody(method: string | undefined, status: number): boolean {
  return method !== 'HEAD' && status >= 200 && status !== 204 && status !== 205 && status !== 304;
}

export function isJSONResponseStatus(
  status: string,
  method: string | undefined,
): status is JSONResponseStatus {
  return /^[2-5]\d\d$/.test(status) && responseAllowsBody(method, Number(status));
}

export function getResponseMediaSchema(
  entry: RouteResponseSchema | undefined,
  mediaType: ResponseMediaType,
): StandardSchemaV1 | undefined {
  if (entry === undefined) return undefined;
  if (Schema.canValidate(entry)) {
    return mediaType === 'application/json' ? entry : undefined;
  }
  return Object.hasOwn(entry, mediaType) ? entry[mediaType] : undefined;
}

function snapshotResponseSchema(
  entry: RouteResponseSchema,
  method: HttpMethod | 'USE',
  path: string,
  status: string,
): RouteResponseSchema {
  if (Schema.canValidate(entry)) return entry;
  if (!isRecord(entry)) {
    throw new TypeError(
      `${method} ${path} response ${status} requires a Standard Schema v1 validator or media type schema map.`,
    );
  }

  const keys = Reflect.ownKeys(entry);
  if (keys.length === 0) {
    throw new TypeError(
      `${method} ${path} response ${status} must declare at least one media type schema.`,
    );
  }

  const mediaMap: Partial<Record<ResponseMediaType, StandardSchemaV1>> = {};
  for (const key of keys) {
    if (typeof key !== 'string' || !responseMediaTypeSet.has(key)) {
      throw new TypeError(
        `${method} ${path} response ${status} has an unsupported media type "${String(key)}".`,
      );
    }
    const media = key as ResponseMediaType;
    const validator = entry[media];
    if (!Schema.canValidate(validator)) {
      throw new TypeError(
        `${method} ${path} response ${status} (${media}) requires a Standard Schema v1 validator.`,
      );
    }
    mediaMap[media] = validator;
  }

  return mediaMap;
}

export function snapshotSchema(
  schema: RouteSchema,
  method: HttpMethod | 'USE',
  path: string,
): RouteSchema {
  if (!isRecord(schema)) throw new TypeError(`${method} ${path} requires a route schema object.`);

  for (const key of Reflect.ownKeys(schema)) {
    if (!schemaKeys.has(key)) {
      throw new TypeError(`${method} ${path} has an unknown route schema key "${String(key)}".`);
    }
  }

  const snapshot = { ...schema };

  if (method === 'TRACE' && ('body' in schema || 'bodyRequired' in schema))
    throw new TypeError(`${method} ${path} cannot declare a request body schema.`);

  for (const location of requestSchemaLocations) {
    if (Object.hasOwn(snapshot, location) && !Schema.canValidate(snapshot[location])) {
      throw new TypeError(`${method} ${path} ${location} requires a Standard Schema v1 validator.`);
    }
  }

  if (Object.hasOwn(snapshot, 'bodyRequired') && typeof snapshot.bodyRequired !== 'boolean')
    throw new TypeError(`${method} ${path} bodyRequired must be a boolean.`);
  if (!Object.hasOwn(snapshot, 'responses')) return snapshot;
  if (!isRecord(snapshot.responses))
    throw new TypeError(`${method} ${path} requires a response schema map.`);

  const responses = { ...snapshot.responses };

  for (const status of Reflect.ownKeys(responses)) {
    if (typeof status !== 'string' || !isJSONResponseStatus(status, method))
      throw new TypeError(
        `${method} ${path} cannot declare a response schema for status ${String(status)}.`,
      );

    const entry = responses[status];
    if (entry === undefined)
      throw new TypeError(
        `${method} ${path} response ${status} requires a Standard Schema v1 validator or media type schema map.`,
      );

    responses[status] = snapshotResponseSchema(entry, method, path, status);
  }

  return { ...snapshot, responses };
}
