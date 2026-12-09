import type { MinahasaRequest, MinahasaResponse, RequestHandler } from '../types.js';

export type StaticOrigin = boolean | string | RegExp | Array<string | RegExp>;

export type CustomOrigin = (
  origin: string | undefined,
  request: MinahasaRequest,
) => StaticOrigin | Promise<StaticOrigin>;

export type CorsOptions = {
  origin?: StaticOrigin | CustomOrigin;
  methods?: string | string[];
  allowedHeaders?: string | string[];
  exposedHeaders?: string | string[];
  credentials?: boolean;
  maxAge?: number;
  preflightContinue?: boolean;
  optionsSuccessStatus?: number;
};

function appendVary(response: MinahasaResponse, field: string): void {
  const existing = response.getHeader('Vary');

  if (!existing) {
    response.setHeader('Vary', field);

    return;
  }

  const currentValues = (Array.isArray(existing) ? existing.join(', ') : String(existing))
    .split(',')
    .map((item) => item.trim().toLowerCase());

  if (!currentValues.includes(field.toLowerCase())) {
    const raw = Array.isArray(existing) ? existing.join(', ') : String(existing);

    response.setHeader('Vary', `${raw}, ${field}`);
  }
}

function isOriginAllowed(origin: string, allowed: StaticOrigin): boolean {
  if (typeof allowed === 'boolean') {
    return allowed;
  }

  if (typeof allowed === 'string') {
    return allowed === '*' || origin === allowed;
  }

  if (allowed instanceof RegExp) {
    allowed.lastIndex = 0;
    return allowed.test(origin);
  }

  if (Array.isArray(allowed)) {
    return allowed.some((item) => isOriginAllowed(origin, item));
  }

  return false;
}

function normalizeList(value: string | string[] | undefined): string | undefined {
  if (value === undefined) return undefined;

  return Array.isArray(value) ? value.join(', ') : value;
}

export function cors(options: CorsOptions = {}): RequestHandler {
  const {
    origin = '*',
    methods = ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE'],
    allowedHeaders,
    exposedHeaders,
    credentials = false,
    maxAge,
    preflightContinue = false,
    optionsSuccessStatus = 204,
  } = options;

  const methodsHeader = normalizeList(methods);
  const allowedHeadersValue = normalizeList(allowedHeaders);
  const exposedHeadersValue = normalizeList(exposedHeaders);

  return async (request, response, next) => {
    const requestOrigin = request.headers.origin;
    const resolvedOrigin =
      typeof origin === 'function' ? await origin(requestOrigin, request) : origin;

    if (resolvedOrigin === false) {
      await next();

      return;
    }

    if (resolvedOrigin === '*' && !credentials) {
      response.setHeader('Access-Control-Allow-Origin', '*');
    } else if (typeof resolvedOrigin === 'string' && resolvedOrigin !== '*') {
      response.setHeader('Access-Control-Allow-Origin', resolvedOrigin);

      appendVary(response, 'Origin');
    } else if (requestOrigin && isOriginAllowed(requestOrigin, resolvedOrigin)) {
      response.setHeader('Access-Control-Allow-Origin', requestOrigin);

      appendVary(response, 'Origin');
    } else {
      appendVary(response, 'Origin');
    }

    if (credentials) {
      response.setHeader('Access-Control-Allow-Credentials', 'true');
    }

    if (exposedHeadersValue) {
      response.setHeader('Access-Control-Expose-Headers', exposedHeadersValue);
    }

    const isPreflight =
      (request.method ?? '').toUpperCase() === 'OPTIONS' &&
      requestOrigin &&
      request.headers['access-control-request-method'];
    if (isPreflight) {
      if (methodsHeader) {
        response.setHeader('Access-Control-Allow-Methods', methodsHeader);
      }

      if (allowedHeadersValue) {
        response.setHeader('Access-Control-Allow-Headers', allowedHeadersValue);
      } else {
        const reqHeaders = request.headers['access-control-request-headers'];

        if (reqHeaders) {
          response.setHeader(
            'Access-Control-Allow-Headers',
            Array.isArray(reqHeaders) ? reqHeaders.join(', ') : reqHeaders,
          );
          appendVary(response, 'Access-Control-Request-Headers');
        }
      }

      if (typeof maxAge === 'number') {
        response.setHeader('Access-Control-Max-Age', String(maxAge));
      }

      if (!preflightContinue) {
        response.status(optionsSuccessStatus);
        response.setHeader('Content-Length', '0');
        response.end();
        return;
      }
    }

    await next();
  };
}
