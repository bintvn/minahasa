import { createSSEResponse, endJSON, isRequestBodyError } from './http.js';
import {
  getResponseMediaSchema,
  isJSONMediaType,
  isJSONResponseStatus,
  requestSchemaLocations,
  sseMediaType,
} from './route-schema.js';
import type {
  RegisteredRouteOptions,
  RequestSchemaLocation,
  RouteHandler,
  RouteSchema,
} from './route-types.js';
import { Schema } from './schema.js';
import type { StandardSchemaV1 } from './schema.js';
import type { MinahasaResponse, RequestHandler } from './types.js';
import { copyJSON } from './utils/json.js';

export class InternalRouteError extends Error {}

type ValidationIssue = {
  path: (string | number)[];
  message: string;
};

function formatIssue(issue: StandardSchemaV1.Issue): ValidationIssue {
  return {
    path: issuePath(issue),
    message: issue.message,
  };
}

class InvalidRequest extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly location: RequestSchemaLocation,
    readonly issues: readonly ValidationIssue[] = [],
  ) {
    super(message);
  }
}

function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = Object.create(null);
  for (const part of (header ?? '').split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    const name = part.slice(0, separator).trim();
    if (name && !Object.hasOwn(cookies, name)) cookies[name] = part.slice(separator + 1).trim();
  }
  return cookies;
}

function queryInput(
  query: Record<string, string | string[]>,
  arrayNames: readonly string[],
): Record<string, string | string[]> {
  const input: typeof query = Object.assign(Object.create(null), query);

  for (const name of arrayNames) {
    const value = input[name];
    if (typeof value === 'string') input[name] = [value];
  }

  return input;
}

async function readJSON(
  request: Parameters<RequestHandler>[0],
  required: boolean,
): Promise<unknown> {
  const raw = await request.text();
  if (raw === '') {
    if (required) throw new InvalidRequest(400, 'Request body is required', 'body');
    return undefined;
  }
  if (!isJSONMediaType(request.headers['content-type'] ?? '')) {
    throw new InvalidRequest(415, 'Unsupported Media Type', 'body');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new InvalidRequest(400, 'Malformed JSON', 'body');
  }
}

function issuePath(issue: StandardSchemaV1.Issue): (string | number)[] {
  return (issue.path ?? []).map((segment) => {
    const key = typeof segment === 'object' ? segment.key : segment;
    return typeof key === 'number' ? key : String(key);
  });
}

function responseContract(
  response: MinahasaResponse,
  schemas: NonNullable<RouteSchema['responses']>,
  method: string | undefined,
) {
  let pending: Promise<void> | undefined;
  let sseTail: Promise<void> | undefined;

  function selectStatus(status: number): void {
    if (!response.headersSent) response.statusCode = status;
  }

  function sendJSON(status: number, data: unknown): void | Promise<void> {
    if (response.headersSent) {
      throw new InternalRouteError(`JSON response validation failed for status ${status}.`, {
        cause: new Error('Response already committed.'),
      });
    }
    if (pending) return pending;
    const key = String(status);
    const provider = isJSONResponseStatus(key, method)
      ? getResponseMediaSchema(
          Object.hasOwn(schemas, key) ? schemas[key] : undefined,
          'application/json',
        )
      : undefined;
    if (!provider) {
      selectStatus(status);
      return response.json(data);
    }

    pending = (async () => {
      try {
        const result = await Schema.validate(provider, data);
        if (result.issues !== undefined)
          throw new Error('Response validation rejected the payload.');
        const json = JSON.stringify(copyJSON(result.value));
        if (response.headersSent) throw new Error('Response already committed.');
        selectStatus(status);
        endJSON(response, json);
      } catch (cause) {
        throw new InternalRouteError(`JSON response validation failed for status ${status}.`, {
          cause,
        });
      }
    })();

    void pending.catch(() => {});

    return pending;
  }

  function startSSE(status: number) {
    if (response.headersSent) {
      throw new InternalRouteError(`SSE response cannot start for status ${status}.`, {
        cause: new Error('Response already committed.'),
      });
    }
    if (pending) {
      throw new InternalRouteError(`SSE response cannot start for status ${status}.`, {
        cause: new Error('JSON response validation is already pending.'),
      });
    }

    const key = String(status);
    const provider = isJSONResponseStatus(key, method)
      ? getResponseMediaSchema(Object.hasOwn(schemas, key) ? schemas[key] : undefined, sseMediaType)
      : undefined;

    if (!provider) return createSSEResponse(response, status);

    return createSSEResponse(response, status, {
      validate: async (data) => {
        const result = await Schema.validate(provider, data);
        if (result.issues !== undefined) {
          throw new Error('SSE response validation rejected the event payload.');
        }
        return copyJSON(result.value);
      },
      onPending: (task) => {
        sseTail = task;
      },
      onError: (cause) =>
        new InternalRouteError(`SSE response validation failed for status ${status}.`, { cause }),
    });
  }

  function view(status: number): MinahasaResponse {
    const helpers = {
      status: view,
      json: (data: unknown) => sendJSON(status, data),
      send(body: Parameters<MinahasaResponse['send']>[0]) {
        if (typeof body === 'object' && !Buffer.isBuffer(body)) return sendJSON(status, body);
        if (pending) return pending;
        selectStatus(status);
        return response.send(body);
      },
      sse: () => startSSE(status),
      sendFile(...args: Parameters<MinahasaResponse['sendFile']>) {
        if (pending) return pending;
        selectStatus(status);
        return response.sendFile(...args);
      },
      download(...args: Parameters<MinahasaResponse['download']>) {
        if (pending) return pending;
        selectStatus(status);
        return response.download(...args);
      },
    };

    const proxy = new Proxy(response, {
      get(target, key) {
        if (key === 'statusCode') return status;
        if (Object.hasOwn(helpers, key)) return helpers[key as keyof typeof helpers];
        const value: unknown = Reflect.get(target, key);
        if (typeof value !== 'function' || key === 'constructor') return value;

        return (...args: unknown[]) => {
          if (key === 'end' || key === 'write' || key === 'flushHeaders') selectStatus(status);

          const result: unknown = Reflect.apply(value, target, args);

          return result === target ? proxy : result;
        };
      },
      set(target, key, value) {
        return key !== 'statusCode' && Reflect.set(target, key, value);
      },
    });
    return proxy;
  }

  return {
    response: view(200),
    pending: () =>
      pending && sseTail ? Promise.all([pending, sseTail]).then(() => {}) : (pending ?? sseTail),
  };
}

export function contractHandler(
  schema: RouteSchema,
  handler: RegisteredRouteOptions['handler'],
  queryArrays: readonly string[],
  params: Record<string, string>,
  malformedPath: boolean,
): RequestHandler {
  return async (request, response, next) => {
    const validated: Record<string, unknown> = Object.create(null);
    try {
      if (malformedPath) throw new InvalidRequest(400, 'Malformed path parameter', 'params');
      if (request.path.includes('%')) {
        try {
          decodeURI(request.path);
        } catch {
          throw new InvalidRequest(400, 'Malformed path parameter', 'params');
        }
      }
      for (const location of requestSchemaLocations) {
        const provider = schema[location];
        if (!provider) continue;
        let input: unknown;
        switch (location) {
          case 'params':
            input = params;
            break;
          case 'body':
            input = await readJSON(request, schema.bodyRequired ?? true);
            break;
          case 'cookies':
            input = parseCookies(request.headers.cookie);
            break;
          case 'headers':
            input = Object.assign(Object.create(null), request.headers);
            break;
          default:
            input = queryInput(request.query, queryArrays);
        }

        let result: StandardSchemaV1.Result<unknown>;
        try {
          result = await Schema.validate(provider, input);
        } catch (cause) {
          throw new InternalRouteError(`Request validator failed for ${location}.`, { cause });
        }
        if (result.issues !== undefined) {
          throw new InvalidRequest(
            400,
            'Request validation failed',
            location,
            result.issues.map(formatIssue),
          );
        }
        validated[location] = result.value;
      }
    } catch (error) {
      if (isRequestBodyError(error)) {
        response
          .status(error.statusCode)
          .json({ error: error.message, location: 'body', issues: [] });
        return;
      }
      if (!(error instanceof InvalidRequest)) throw error;
      response.status(error.status).json({
        error: error.message,
        location: error.location,
        issues: error.issues,
      });
      return;
    }

    const originalValidated = Object.getOwnPropertyDescriptor(request, 'validated');
    const schemas = schema.responses;
    const contract =
      schemas && Object.keys(schemas).length
        ? responseContract(response, schemas, request.method)
        : undefined;
    const routeHandler = handler as RouteHandler<{}>;

    Object.defineProperty(request, 'validated', { configurable: true, value: validated });
    try {
      await routeHandler(
        request as Parameters<typeof routeHandler>[0],
        contract?.response ?? response,
        next,
      );
    } finally {
      try {
        await contract?.pending();
      } finally {
        if (originalValidated) Object.defineProperty(request, 'validated', originalValidated);
        else Reflect.deleteProperty(request, 'validated');
      }
    }
  };
}
