import { setBodyLimit, validateBodyLimit } from './http.js';
import { validateRouteMethod } from './http-methods.js';
import { setMatchedPrefix } from './request-mount.js';
import { setRequestMatch } from './request-observation.js';
import type { RealtimeRegistration, Selection } from './realtime/registry.js';
import type { RealtimeAdapter } from './realtime/types.js';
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
import { compilePattern, joinPaths, normalizePath } from './utils/path.js';
import type {
  DisabledHandler,
  HttpMethod,
  HttpRouteMethod,
  MinahasaRequest,
  MinahasaResponse,
  NextFunction,
  RequestHandler,
  RequestShape,
  ServeDirOptions,
} from './types.js';
import {
  createDirectoryMount,
  resolveDirectoryMounts,
  serveDirectory,
  type DirectoryMount,
} from './serve-dir.js';
import { getWebSocketHead } from './websocket-upgrade.js';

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
  private readonly realtimeRoutes: RealtimeRegistration[] = [];
  private readonly directories: DirectoryMount[] = [];
  private routeVersion = 0;
  private readonly routeChanges = new Set<() => () => void>();
  private disabledHandler: DisabledHandler | null = null;

  public onDisabled(handler: DisabledHandler): this {
    this.disabledHandler = handler;
    return this;
  }

  public getDisabledHandler(): DisabledHandler | null {
    return this.disabledHandler;
  }

  public matches(request: MinahasaRequest, basePrefix = '', selection?: Selection): boolean {
    const local =
      selection?.mount.router === this && selection.mount.prefix === basePrefix
        ? selection
        : undefined;
    const found = this.matchRoutes(
      request.method,
      request.path,
      basePrefix,
      true,
      local?.mount.registration.position,
      selection?.upgrade,
    ).next().value;
    if (!found) {
      if (!local) return false;
      request.params = {
        ...request.params,
        ...extractParams(local.match, local.mount.paramNames, true).values,
      };
      return true;
    }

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

  private *matchRoutes(
    method: string | undefined,
    path: string,
    prefix: string,
    disabled = false,
    limit = this.routes.length,
    middlewareOnly = false,
  ) {
    const requestMethod = (method ?? 'GET').toUpperCase();
    const pathname = normalizePath(path);

    for (let index = 0; index < limit; index++) {
      const route = this.routes[index]!;
      if (middlewareOnly && route.method !== 'USE') continue;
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

  public realtime<T>(path: string, adapter: RealtimeAdapter<T>): this {
    if (
      adapter?.apiVersion !== 1 ||
      typeof adapter.name !== 'string' ||
      !adapter.name ||
      typeof adapter.describe !== 'function' ||
      typeof adapter.create !== 'function'
    )
      throw new TypeError(
        'Expected a realtime adapter with apiVersion 1, name, describe and create.',
      );
    if (typeof path !== 'string' || !path.startsWith('/') || /[?#*]/.test(path))
      throw new TypeError(`Invalid realtime path: ${path}.`);
    this.realtimeRoutes.push({
      pattern: normalizePath(path),
      adapter,
      position: this.routes.length,
    });
    this.commitRouteChange(this.realtimeRoutes);
    return this;
  }

  public serveDir(prefix: string, root: string, options?: ServeDirOptions): this {
    const directory = createDirectoryMount(prefix, root, options);

    if (this.directories.some((mount) => mount.prefix === directory.prefix))
      throw new TypeError(`Static directory prefix ${directory.prefix} is already mounted.`);

    this.directories.push(directory);
    this.directories.sort((a, b) => b.prefix.length - a.prefix.length);

    return this;
  }

  /** @internal */
  public onRouteChange(prepare: () => () => void): () => void {
    this.routeChanges.add(prepare);
    return () => this.routeChanges.delete(prepare);
  }

  private commitRouteChange(routes: unknown[]): void {
    this.routeVersion++;
    let commit: Array<() => void>;
    try {
      commit = [...this.routeChanges].map((prepare) => prepare());
    } catch (error) {
      routes.pop();
      this.routeVersion++;
      throw error;
    }
    for (const apply of commit) apply();
  }

  /** @internal */
  public getRealtimeRoutes(): readonly RealtimeRegistration[] {
    return this.realtimeRoutes;
  }

  /** @internal */
  public getRouteVersion(): number {
    return this.routeVersion;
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
    selection?: Selection,
  ): Promise<boolean> {
    const local =
      selection?.mount.router === this && selection.mount.prefix === basePrefix
        ? selection
        : undefined;
    for (const { route, pattern, match, paramNames } of this.matchRoutes(
      request.method,
      request.path,
      basePrefix,
      false,
      local?.mount.registration.position,
      selection?.upgrade,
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
      const remainingPath = match.groups?.['remainingPath'] ?? '';
      const previousPrefix = setMatchedPrefix(
        request,
        match[0].slice(0, match[0].length - remainingPath.length),
      );
      try {
        if (!(await runHandlers(handlers, request, response)) || response.writableEnded)
          return true;
      } finally {
        setMatchedPrefix(request, previousPrefix);
      }
    }

    if (local) {
      const params = extractParams(local.match, local.mount.paramNames, true);
      if (params.malformed) {
        response.status(400).end();
      } else {
        request.params = { ...request.params, ...params.values };
        await local.dispatch(response);
      }
      return true;
    }

    if (
      this.directories.length &&
      !selection?.upgrade &&
      getWebSocketHead(request) === undefined &&
      (await serveDirectory(this.getDirectoryMounts(basePrefix), request, response))
    ) {
      return true;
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
    this.commitRouteChange(this.routes);

    return this;
  }

  private getDirectoryMounts(basePrefix: string): readonly DirectoryMount[] {
    if (!this.directories.length) return this.directories;

    return resolveDirectoryMounts(this.directories, basePrefix);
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
