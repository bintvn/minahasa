import { setBodyLimit, validateBodyLimit } from './http.js';
import { validateRouteMethod } from './http-methods.js';
import { setRequestMatch } from './request-observation.js';
import { contractHandler } from './route-contract.js';
import { repeatedQueryNames } from './parameter-schema.js';
import { snapshotSchema } from './route-schema.js';
import type {
  MethodSchemaRouteOptions,
  MethodSchemalessRouteOptions,
  RegisteredRouteOptions,
  RouteDescriptor,
  RouteSchema,
  SchemalessRouteOptions,
  SchemaRouteOptions,
} from './route-types.js';
import { copyJSON } from './utils/json.js';
import { joinPaths, normalizePath } from './utils/path.js';
import type {
  DisabledHandler,
  HttpMethod,
  HttpRouteMethod,
  MinahasaRequest,
  MinahasaResponse,
  NextFunction,
  RequestHandler,
  RequestShape,
} from './types.js';

type RouteRegistration = [RegisteredRouteOptions] | RequestHandler[];

type CompiledRoute = RouteDescriptor & {
  regex: RegExp;
  paramNames: string[];
  handlers: RequestHandler[];
  maxBodyBytes?: number;
  contract?: {
    schema: RouteSchema;
    handler: RegisteredRouteOptions['handler'];
    queryArrays: readonly string[];
  };
};

type EndpointMatch = Pick<CompiledRoute, 'method' | 'pattern' | 'maxBodyBytes'>;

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
        return '.*';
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

    if (nextError !== undefined) throw nextError;
    if (response.writableEnded) return false;
    if (nextCalled) return dispatch();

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
    const found = this.matchRoutes(request.method, request.path, basePrefix, true).next().value;
    if (!found) return false;

    const params = extractParams(found.match, found.paramNames, Boolean(found.route.contract));
    request.params = { ...request.params, ...params.values };
    return true;
  }

  /** @internal */
  public findEndpoint(
    method: string,
    path: string,
    prefix = '',
    disabled = false,
  ): EndpointMatch | undefined {
    for (const { route, pattern } of this.matchRoutes(method, path, prefix, disabled)) {
      if (route.method !== 'USE' || disabled) {
        const maxBodyBytes = disabled ? undefined : route.maxBodyBytes;

        return {
          method: route.method,
          pattern,
          ...(maxBodyBytes === undefined ? {} : { maxBodyBytes }),
        };
      }
    }

    return undefined;
  }

  private *matchRoutes(method: string | undefined, path: string, prefix: string, disabled = false) {
    const requestMethod = (method ?? 'GET').toUpperCase();
    const pathname = normalizePath(path);

    for (const route of this.routes) {
      if (disabled && route.method === 'USE' && route.pattern === '/' && !prefix) continue;

      if (route.method !== 'USE' && route.method !== 'ALL' && route.method !== requestMethod)
        continue;

      const pattern = prefix ? joinPaths(prefix, route.pattern) : route.pattern;
      const { regex, paramNames } = prefix
        ? compilePattern(pattern, route.method === 'USE')
        : route;
      const match = regex.exec(pathname);

      if (match) yield { route, pattern, match, paramNames };
    }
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

  public get(path: string, ...handlers: RequestHandler[]): this;
  public get<Shape extends RequestShape<Shape> = {}>(
    path: string,
    ...handlers: RequestHandler<Shape>[]
  ): this;
  public get<const S extends RouteSchema, Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemaRouteOptions<S, Shape>,
  ): this;
  public get<Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemalessRouteOptions<Shape>,
  ): this;
  public get(path: string, ...registration: RouteRegistration): this {
    return this.registerEndpoint('GET', path, registration);
  }

  public post(path: string, ...handlers: RequestHandler[]): this;
  public post<Shape extends RequestShape<Shape> = {}>(
    path: string,
    ...handlers: RequestHandler<Shape>[]
  ): this;
  public post<const S extends RouteSchema, Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemaRouteOptions<S, Shape>,
  ): this;
  public post<Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemalessRouteOptions<Shape>,
  ): this;
  public post(path: string, ...registration: RouteRegistration): this {
    return this.registerEndpoint('POST', path, registration);
  }

  public put(path: string, ...handlers: RequestHandler[]): this;
  public put<Shape extends RequestShape<Shape> = {}>(
    path: string,
    ...handlers: RequestHandler<Shape>[]
  ): this;
  public put<const S extends RouteSchema, Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemaRouteOptions<S, Shape>,
  ): this;
  public put<Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemalessRouteOptions<Shape>,
  ): this;
  public put(path: string, ...registration: RouteRegistration): this {
    return this.registerEndpoint('PUT', path, registration);
  }

  public patch(path: string, ...handlers: RequestHandler[]): this;
  public patch<Shape extends RequestShape<Shape> = {}>(
    path: string,
    ...handlers: RequestHandler<Shape>[]
  ): this;
  public patch<const S extends RouteSchema, Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemaRouteOptions<S, Shape>,
  ): this;
  public patch<Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemalessRouteOptions<Shape>,
  ): this;
  public patch(path: string, ...registration: RouteRegistration): this {
    return this.registerEndpoint('PATCH', path, registration);
  }

  public delete(path: string, ...handlers: RequestHandler[]): this;
  public delete<Shape extends RequestShape<Shape> = {}>(
    path: string,
    ...handlers: RequestHandler<Shape>[]
  ): this;
  public delete<const S extends RouteSchema, Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemaRouteOptions<S, Shape>,
  ): this;
  public delete<Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemalessRouteOptions<Shape>,
  ): this;
  public delete(path: string, ...registration: RouteRegistration): this {
    return this.registerEndpoint('DELETE', path, registration);
  }

  public options(path: string, ...handlers: RequestHandler[]): this;
  public options<Shape extends RequestShape<Shape> = {}>(
    path: string,
    ...handlers: RequestHandler<Shape>[]
  ): this;
  public options<const S extends RouteSchema, Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemaRouteOptions<S, Shape>,
  ): this;
  public options<Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemalessRouteOptions<Shape>,
  ): this;
  public options(path: string, ...registration: RouteRegistration): this {
    return this.registerEndpoint('OPTIONS', path, registration);
  }

  public head(path: string, ...handlers: RequestHandler[]): this;
  public head<Shape extends RequestShape<Shape> = {}>(
    path: string,
    ...handlers: RequestHandler<Shape>[]
  ): this;
  public head<const S extends RouteSchema, Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemaRouteOptions<S, Shape, never>,
  ): this;
  public head<Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemalessRouteOptions<Shape>,
  ): this;
  public head(path: string, ...registration: RouteRegistration): this {
    return this.registerEndpoint('HEAD', path, registration);
  }

  public query(path: string, ...handlers: RequestHandler[]): this;
  public query<Shape extends RequestShape<Shape> = {}>(
    path: string,
    ...handlers: RequestHandler<Shape>[]
  ): this;
  public query<const S extends RouteSchema, Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemaRouteOptions<S, Shape>,
  ): this;
  public query<Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemalessRouteOptions<Shape>,
  ): this;
  public query(path: string, ...registration: RouteRegistration): this {
    return this.registerEndpoint('QUERY', path, registration);
  }

  public trace(path: string, ...handlers: RequestHandler[]): this;
  public trace<Shape extends RequestShape<Shape> = {}>(
    path: string,
    ...handlers: RequestHandler<Shape>[]
  ): this;
  public trace<const S extends RouteSchema, Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: MethodSchemaRouteOptions<'TRACE', S, Shape>,
  ): this;
  public trace<Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: MethodSchemalessRouteOptions<'TRACE', Shape>,
  ): this;
  public trace(path: string, ...registration: RouteRegistration): this {
    return this.registerEndpoint('TRACE', path, registration);
  }

  public route<const Method extends HttpRouteMethod>(
    method: Method,
    path: string,
    ...handlers: RequestHandler[]
  ): this;
  public route<const Method extends HttpRouteMethod, Shape extends RequestShape<Shape> = {}>(
    method: Method,
    path: string,
    ...handlers: RequestHandler<Shape>[]
  ): this;
  public route<
    const Method extends HttpRouteMethod,
    const S extends RouteSchema,
    Shape extends RequestShape<Shape> = {},
  >(
    method: Method,
    path: string,
    options: MethodSchemaRouteOptions<NoInfer<Method>, S, Shape>,
  ): this;
  public route<const Method extends HttpRouteMethod, Shape extends RequestShape<Shape> = {}>(
    method: Method,
    path: string,
    options: MethodSchemalessRouteOptions<NoInfer<Method>, Shape>,
  ): this;
  public route(method: HttpRouteMethod, path: string, ...registration: RouteRegistration): this {
    validateRouteMethod(method);
    return this.registerEndpoint(method, path, registration);
  }

  public all(path: string, ...handlers: RequestHandler[]): this;
  public all<Shape extends RequestShape<Shape> = {}>(
    path: string,
    ...handlers: RequestHandler<Shape>[]
  ): this;
  public all<const S extends RouteSchema, Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemaRouteOptions<S, Shape>,
  ): this;
  public all<Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemalessRouteOptions<Shape>,
  ): this;
  public all(path: string, ...registration: RouteRegistration): this {
    return this.registerEndpoint('ALL', path, registration);
  }

  public getRoutes(): readonly CompiledRoute[] {
    return this.routes;
  }

  public getRouteDescriptors(prefix?: string): RouteDescriptor[] {
    return this.routes.map(({ method, pattern, schema, openapi }) => ({
      method,
      pattern,
      ...(prefix === undefined ? {} : { prefix }),
      ...(schema === undefined ? {} : { schema: snapshotSchema(schema, method, pattern) }),
      ...(openapi === undefined ? {} : { openapi: copyJSON(openapi) }),
    }));
  }

  /** @internal */
  public registerEndpoint(method: HttpMethod, path: string, registration: RouteRegistration): this {
    if (method !== 'ALL') validateRouteMethod(method);

    const options = registration[0];

    if (
      method === 'TRACE' &&
      typeof options === 'object' &&
      typeof options.openapi === 'object' &&
      'requestBody' in options.openapi
    )
      throw new TypeError(`TRACE ${path} cannot declare a requestBody.`);

    if (typeof options !== 'object')
      return this.addRoute(method, path, registration as RequestHandler[], false);

    const schema =
      options.schema === undefined ? undefined : snapshotSchema(options.schema, method, path);
    const { openapi, maxBodyBytes, handler } = options;

    if (maxBodyBytes !== undefined) validateBodyLimit(maxBodyBytes);

    return this.addRoute(method, path, [...(options.middleware ?? [])], false, {
      ...(openapi === undefined ? {} : { openapi: copyJSON(openapi) }),
      ...(maxBodyBytes === undefined ? {} : { maxBodyBytes }),
      ...(schema && { schema }),
      contract: { schema: schema ?? {}, handler, queryArrays: repeatedQueryNames(schema?.query) },
    });
  }

  public async handle(
    request: MinahasaRequest,
    response: MinahasaResponse,
    basePrefix = '',
  ): Promise<boolean> {
    for (const { route, pattern, match, paramNames } of this.matchRoutes(
      request.method,
      request.path,
      basePrefix,
    )) {
      setRequestMatch(request, route.method === 'USE' ? 'middleware' : 'route', pattern);

      if (route.method !== 'USE') setBodyLimit(request, route.maxBodyBytes);

      const params = extractParams(
        match,
        paramNames,
        route.method === 'USE' || Boolean(route.contract),
      );

      request.params = { ...request.params, ...params.values };

      const handlers = route.contract
        ? [
            ...route.handlers,
            contractHandler(
              route.contract.schema,
              route.contract.handler,
              route.contract.queryArrays,
              params.values,
              params.malformed,
            ),
          ]
        : route.handlers;
      const proceedToNextRoute = await runHandlers(handlers, request, response);
      if (response.writableEnded || !proceedToNextRoute) {
        return true;
      }
    }

    setRequestMatch(request, 'unmatched');

    return false;
  }

  private addRoute(
    method: HttpMethod | 'USE',
    path: string,
    handlers: RequestHandler[],
    isPrefixMatch: boolean,
    metadata?: Pick<CompiledRoute, 'schema' | 'openapi' | 'contract' | 'maxBodyBytes'>,
  ): this {
    const pattern = normalizePath(path);
    const { regex, paramNames } = compilePattern(pattern, isPrefixMatch);

    this.routes.push({
      method,
      pattern,
      regex,
      paramNames,
      handlers,
      ...metadata,
    });

    return this;
  }
}

function extractParams(match: RegExpExecArray, names: string[], tolerateMalformed: boolean) {
  const values: Record<string, string> = Object.create(null);
  let malformed = false;

  names.forEach((name, index) => {
    const value = match[index + 1];

    if (value === undefined) return;

    try {
      values[name] = decodeURIComponent(value);
    } catch (error) {
      if (!tolerateMalformed) throw error;
      malformed = true;
    }
  });

  return { values, malformed };
}

export {
  Router,
  joinPaths,
  normalizePath,
  runHandlers,
  type CompiledRoute,
  type EndpointMatch,
  type RouteRegistration,
};
