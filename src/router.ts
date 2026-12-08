import type {
  DisabledHandler,
  HttpMethod,
  MinahasaRequest,
  MinahasaResponse,
  NextFunction,
  RequestHandler,
} from './types.js';

type CompiledRoute = {
  method: HttpMethod | 'USE';
  pattern: string;
  regex: RegExp;
  paramNames: string[];
  handlers: RequestHandler[];
};

function normalizePath(path: string): string {
  if (!path || path === '/') return '/';
  const withLeading = path.startsWith('/') ? path : `/${path}`;
  return withLeading.length > 1 && withLeading.endsWith('/')
    ? withLeading.slice(0, -1)
    : withLeading;
}

function joinPaths(prefix: string, path: string): string {
  const cleanPrefix = normalizePath(prefix);
  const cleanPath = normalizePath(path);
  if (cleanPrefix === '/') return cleanPath;
  if (cleanPath === '/') return cleanPrefix;
  return `${cleanPrefix}${cleanPath}`;
}

function compilePattern(
  pattern: string,
  isPrefixMatch: boolean,
): { regex: RegExp; paramNames: string[] } {
  const normalized = normalizePath(pattern);
  if (normalized === '/' && isPrefixMatch) {
    return { regex: /^\/.*$/, paramNames: [] };
  }

  const paramNames: string[] = [];
  const escaped = normalized
    .split('/')
    .map((segment) => {
      if (segment.startsWith(':')) {
        paramNames.push(segment.slice(1));
        return '([^/]+)';
      }
      if (segment === '*') {
        return '(.*)';
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');

  const suffix = isPrefixMatch ? '(?:/.*)?$' : '/?$';
  return {
    regex: new RegExp(`^${escaped}${suffix}`),
    paramNames,
  };
}

async function runHandlers(
  handlers: readonly RequestHandler[],
  request: MinahasaRequest,
  response: MinahasaResponse,
): Promise<boolean> {
  let index = 0;

  const dispatch = async (): Promise<boolean> => {
    if (response.writableEnded) return false;
    if (index >= handlers.length) return true;

    const handler = handlers[index++];
    if (!handler) return true;

    let nextCalled = false;
    let nextError: unknown = undefined;

    const next: NextFunction = (err?: unknown) => {
      nextCalled = true;
      if (err !== undefined) {
        nextError = err;
      }
    };

    await handler(request, response, next);

    if (nextError !== undefined) {
      throw nextError;
    }
    if (response.writableEnded) {
      return false;
    }
    if (nextCalled) {
      return dispatch();
    }
    return false;
  };

  return dispatch();
}

class Router {
  private readonly routes: CompiledRoute[] = [];
  private disabledHandler: DisabledHandler | null = null;

  public onDisabled(handler: DisabledHandler): this {
    this.disabledHandler = handler;
    return this;
  }

  public getDisabledHandler(): DisabledHandler | null {
    return this.disabledHandler;
  }

  public matches(request: MinahasaRequest, basePrefix = ''): boolean {
    const method = (request.method ?? 'GET').toUpperCase();
    const pathname = normalizePath(request.path);

    for (const route of this.routes) {
      if (route.method === 'USE' && route.pattern === '/' && !basePrefix) {
        continue;
      }

      if (route.method !== 'USE' && route.method !== 'ALL' && route.method !== method) {
        continue;
      }

      const fullPattern = basePrefix ? joinPaths(basePrefix, route.pattern) : route.pattern;
      const { regex, paramNames } = basePrefix
        ? compilePattern(fullPattern, route.method === 'USE')
        : route;

      const match = regex.exec(pathname);
      if (!match) continue;

      const extractedParams: Record<string, string> = {};
      paramNames.forEach((name, idx) => {
        const rawVal = match[idx + 1];
        if (rawVal !== undefined) {
          extractedParams[name] = decodeURIComponent(rawVal);
        }
      });
      request.params = { ...request.params, ...extractedParams };
      return true;
    }

    return false;
  }

  public use(handler: RequestHandler, ...moreHandlers: RequestHandler[]): this;
  public use(path: string, handler: RequestHandler, ...moreHandlers: RequestHandler[]): this;
  public use(pathOrHandler: string | RequestHandler, ...rest: RequestHandler[]): this {
    if (typeof pathOrHandler === 'string') {
      this.addRoute('USE', pathOrHandler, rest, true);
    } else {
      this.addRoute('USE', '/', [pathOrHandler, ...rest], true);
    }
    return this;
  }

  public get(path: string, ...handlers: RequestHandler[]): this {
    return this.addRoute('GET', path, handlers, false);
  }

  public post(path: string, ...handlers: RequestHandler[]): this {
    return this.addRoute('POST', path, handlers, false);
  }

  public put(path: string, ...handlers: RequestHandler[]): this {
    return this.addRoute('PUT', path, handlers, false);
  }

  public patch(path: string, ...handlers: RequestHandler[]): this {
    return this.addRoute('PATCH', path, handlers, false);
  }

  public delete(path: string, ...handlers: RequestHandler[]): this {
    return this.addRoute('DELETE', path, handlers, false);
  }

  public options(path: string, ...handlers: RequestHandler[]): this {
    return this.addRoute('OPTIONS', path, handlers, false);
  }

  public head(path: string, ...handlers: RequestHandler[]): this {
    return this.addRoute('HEAD', path, handlers, false);
  }

  public all(path: string, ...handlers: RequestHandler[]): this {
    return this.addRoute('ALL', path, handlers, false);
  }

  public getRoutes(): readonly CompiledRoute[] {
    return this.routes;
  }

  public async handle(
    request: MinahasaRequest,
    response: MinahasaResponse,
    basePrefix = '',
  ): Promise<boolean> {
    const method = (request.method ?? 'GET').toUpperCase();
    const pathname = normalizePath(request.path);

    for (const route of this.routes) {
      if (route.method !== 'USE' && route.method !== 'ALL' && route.method !== method) {
        continue;
      }

      const fullPattern = basePrefix ? joinPaths(basePrefix, route.pattern) : route.pattern;
      const { regex, paramNames } = basePrefix
        ? compilePattern(fullPattern, route.method === 'USE')
        : route;

      const match = regex.exec(pathname);
      if (!match) continue;

      const extractedParams: Record<string, string> = {};
      paramNames.forEach((name, idx) => {
        const rawVal = match[idx + 1];
        if (rawVal !== undefined) {
          extractedParams[name] = decodeURIComponent(rawVal);
        }
      });
      request.params = { ...request.params, ...extractedParams };

      const proceedToNextRoute = await runHandlers(route.handlers, request, response);
      if (response.writableEnded || !proceedToNextRoute) {
        return true;
      }
    }

    return false;
  }

  private addRoute(
    method: HttpMethod | 'USE',
    path: string,
    handlers: RequestHandler[],
    isPrefixMatch: boolean,
  ): this {
    const pattern = normalizePath(path);
    const { regex, paramNames } = compilePattern(pattern, isPrefixMatch);
    this.routes.push({
      method,
      pattern,
      regex,
      paramNames,
      handlers,
    });
    return this;
  }
}

export { Router, joinPaths, normalizePath, runHandlers, type CompiledRoute };
