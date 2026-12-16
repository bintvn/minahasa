import { randomUUID } from 'node:crypto';
import { validateRouteMethod } from './http-methods.js';
import type { ProxyOptions } from './middlewares/proxy.js';
import { OpenapiEndpoint } from './openapi-endpoint.js';
import type { OpenapiDocument } from './openapi-types.js';
import { setRequestMatch } from './request-observation.js';
import { InternalRouteError } from './route-contract.js';
import { Router } from './router.js';
import type { EndpointMatch, RouteRegistration } from './router.js';
import { createDirectoryMount, serveDirectory, type DirectoryMount } from './serve-dir.js';
import type {
  MethodSchemaRouteOptions,
  MethodSchemalessRouteOptions,
  RouteDescriptor,
  RouteSchema,
  SchemalessRouteOptions,
  SchemaRouteOptions,
} from './route-types.js';
import type {
  ErrorHandler,
  HttpMethod,
  HttpRouteMethod,
  MinahasaRequest,
  MinahasaResponse,
  NotFoundHandler,
  RequestHandler,
  RequestShape,
  ServeDirOptions,
  VHostOptions,
} from './types.js';
import { RouteNotFoundError } from './errors.js';
import { minahasaDefaultOptions } from './client.js';

type MountedRouterEntry = {
  router: Router;
  prefix: string;
  enabled: boolean;
};

type PipelineLayer =
  { kind: 'direct'; router: Router } | { kind: 'mounted'; entry: MountedRouterEntry };

class VirtualHostRouterManager {
  private readonly onAdd: (router: Router, prefix: string) => void;
  private readonly onDelete: (router: Router) => boolean;
  private readonly onSetEnabled: (router: Router, enabled: boolean) => boolean;

  constructor(callbacks: {
    onAdd: (router: Router, prefix: string) => void;
    onDelete: (router: Router) => boolean;
    onSetEnabled: (router: Router, enabled: boolean) => boolean;
  }) {
    this.onAdd = callbacks.onAdd;
    this.onDelete = callbacks.onDelete;
    this.onSetEnabled = callbacks.onSetEnabled;
  }

  public add(router: Router, prefix = ''): this {
    this.onAdd(router, prefix);
    return this;
  }

  public delete(router: Router): boolean {
    return this.onDelete(router);
  }

  public disable(router: Router): boolean {
    return this.onSetEnabled(router, false);
  }

  public enable(router: Router): boolean {
    return this.onSetEnabled(router, true);
  }
}

class VirtualHost {
  private _id: string;
  public readonly hosts: string[];
  private readonly hostChangeListeners = new Set<() => void>();

  /** @internal */
  public onHostsChanged(listener: () => void): () => void {
    this.hostChangeListeners.add(listener);
    return () => this.hostChangeListeners.delete(listener);
  }
  /** @internal */
  public readonly configuredHostname: string | undefined;
  public readonly isDefault: boolean;
  public readonly router: VirtualHostRouterManager;

  private _running: boolean;
  private readonly xPoweredBy: string | false;
  private readonly openapi: OpenapiEndpoint | undefined;
  private readonly layers: PipelineLayer[] = [];
  private readonly directories: DirectoryMount[] = [];
  private layerVersion = 0;
  private errorHandler: ErrorHandler | null = null;
  private notFoundHandler: NotFoundHandler | null = null;
  private readonly getFallbackNotFoundHandler: () => NotFoundHandler | null;

  constructor(
    options: VHostOptions,
    getFallbackNotFoundHandler: () => NotFoundHandler | null = () => null,
  ) {
    const rawHosts =
      options.host === undefined ? [] : Array.isArray(options.host) ? options.host : [options.host];
    this.isDefault = options.default ?? false;

    const fallbackHosts = this.isDefault ? ['localhost', '127.0.0.1'] : [];
    const hostnames = [...fallbackHosts, ...rawHosts].map((host) => host.trim().toLowerCase());

    this.configuredHostname = hostnames.slice(fallbackHosts.length).find(Boolean);
    this.hosts = new Proxy(Array.from(new Set(hostnames.filter(Boolean))), {
      set: (hosts, key, value) => {
        const result = Reflect.set(hosts, key, value);
        for (const listener of this.hostChangeListeners) listener();
        return result;
      },
      deleteProperty: (hosts, key) => {
        const result = Reflect.deleteProperty(hosts, key);
        for (const listener of this.hostChangeListeners) listener();
        return result;
      },
    });
    this.xPoweredBy =
      options.xPoweredBy !== undefined ? options.xPoweredBy : minahasaDefaultOptions.xPoweredBy;
    this._running = options.autoStart ?? true;
    this.openapi = OpenapiEndpoint.from(options.openapi);
    this.getFallbackNotFoundHandler = getFallbackNotFoundHandler;
    this._id = randomUUID();

    this.router = new VirtualHostRouterManager({
      onAdd: (router, prefix) => {
        this.layers.push({
          kind: 'mounted',
          entry: { router, prefix, enabled: true },
        });
        this.layerVersion++;
      },
      onDelete: (target) => {
        const before = this.layers.length;

        for (let i = this.layers.length - 1; i >= 0; i--) {
          const layer = this.layers[i];

          if (layer?.kind === 'mounted' && layer.entry.router === target) this.layers.splice(i, 1);
        }

        if (this.layers.length === before) return false;

        this.layerVersion++;

        return true;
      },
      onSetEnabled: (target, enabled) => {
        let updated = false;

        for (const layer of this.layers) {
          if (layer.kind === 'mounted' && layer.entry.router === target) {
            if (layer.entry.enabled !== enabled) {
              layer.entry.enabled = enabled;
              this.layerVersion++;
            }

            updated = true;
          }
        }

        return updated;
      },
    });
  }

  get id(): string {
    return this._id;
  }

  public setId(id: string) {
    this._id = id;
  }

  get isRunning(): boolean {
    return this._running;
  }

  public start(): this {
    this._running = true;
    return this;
  }

  public stop(): this {
    this._running = false;
    return this;
  }

  public onError(handler: ErrorHandler): this {
    this.errorHandler = handler;
    return this;
  }

  public onNotFound(handler: NotFoundHandler): this {
    this.notFoundHandler = handler;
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

  public use(handler: RequestHandler, ...moreHandlers: RequestHandler[]): this;
  public use(path: string, handler: RequestHandler, ...moreHandlers: RequestHandler[]): this;
  public use(pathOrHandler: string | RequestHandler, ...rest: RequestHandler[]): this {
    const directRouter = this.getOrCreateTailDirectRouter();

    if (typeof pathOrHandler === 'string') {
      const [firstHandler, ...moreHandlers] = rest;

      if (firstHandler) directRouter.use(pathOrHandler, firstHandler, ...moreHandlers);
    } else {
      directRouter.use(pathOrHandler, ...rest);
    }

    return this;
  }

  public proxy(path: string, target: string | URL, options?: ProxyOptions): this {
    this.getOrCreateTailDirectRouter().proxy(path, target, options);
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

  public matchesHost(hostname: string): 'exact' | 'wildcard' | 'catchall' | null {
    const target = hostname.toLowerCase();
    let best: 'exact' | 'wildcard' | 'catchall' | null = null;

    for (const pattern of this.hosts) {
      if (pattern === target) return 'exact';

      if (pattern === '*') {
        best ??= 'catchall';
      } else if (pattern.startsWith('*.')) {
        const suffix = pattern.slice(1);

        if (target.endsWith(suffix) && target.length > suffix.length) best = 'wildcard';
      }
    }

    return best;
  }

  /** @internal */
  public registerEndpoint(method: HttpMethod, path: string, registration: RouteRegistration): this {
    this.getOrCreateTailDirectRouter().registerEndpoint(method, path, registration);

    return this;
  }

  public getRouteDescriptors(): RouteDescriptor[] {
    return this.collectRouteDescriptors(false);
  }

  /** @internal */
  public getOpenapiRouteDescriptors(): RouteDescriptor[] {
    return this.collectRouteDescriptors(true);
  }

  private collectRouteDescriptors(includeDisabled: boolean): RouteDescriptor[] {
    return this.layers.flatMap((layer) => {
      if (layer.kind === 'direct') return layer.router.getRouteDescriptors();

      const { enabled, router, prefix } = layer.entry;

      if (enabled) return router.getRouteDescriptors(prefix);
      if (!includeDisabled) return [];

      // A disabled mount still handles matching requests with its disabled response.
      return router
        .getRoutes()
        .map(({ method, pattern }) => ({ method, pattern, prefix, openapi: false }));
    });
  }

  /** @internal */
  public getRouteVersion(): string {
    return [
      this.layerVersion,
      ...this.layers.map(
        (layer) => (layer.kind === 'direct' ? layer.router : layer.entry.router).getRoutes().length,
      ),
    ].join(':');
  }

  /** @internal */
  public findEndpoint(method: string, path: string): EndpointMatch | undefined {
    for (const layer of this.layers) {
      const route =
        layer.kind === 'direct'
          ? layer.router.findEndpoint(method, path)
          : layer.entry.router.findEndpoint(method, path, layer.entry.prefix, !layer.entry.enabled);

      if (route) return route;
    }

    return undefined;
  }

  /** @internal */
  public prepareOpenapi(): void {
    this.openapi?.prepare(this);
  }

  /** @internal */
  public generateOpenapiDocument(): OpenapiDocument | undefined {
    return this.openapi?.generate(this);
  }

  public async handle(
    request: MinahasaRequest,
    response: MinahasaResponse,
    beforeNotFound?: RequestHandler,
  ): Promise<void> {
    request.isDefaultHost = this.isDefault;

    if (this.xPoweredBy) {
      response.setHeader('X-Powered-By', this.xPoweredBy);
    } else {
      response.removeHeader('X-Powered-By');
    }

    if (!this._running) {
      setRequestMatch(request, 'virtual-host-stopped');

      response.status(503).json({
        error: `Virtual host "${request.host}" is currently stopped.`,
        code: 'SERVICE_UNAVAILABLE',
      });

      return;
    }

    try {
      for (const layer of this.layers) {
        if (layer.kind === 'direct') {
          const handled = await layer.router.handle(request, response);

          if (handled || response.writableEnded) return;
        } else if (layer.entry.enabled) {
          const handled = await layer.entry.router.handle(request, response, layer.entry.prefix);

          if (handled || response.writableEnded) return;
        } else if (layer.entry.router.matches(request, layer.entry.prefix)) {
          setRequestMatch(request, 'router-disabled');
          const disabledHandler = layer.entry.router.getDisabledHandler();

          if (disabledHandler) {
            await disabledHandler(request, response, async () => {});

            if (response.writableEnded) return;
          }

          response.status(503).json({
            code: 'SERVICE_UNAVAILABLE',
            error: 'Route is currently disabled.',
          });

          return;
        }
      }

      if (beforeNotFound) {
        await beforeNotFound(request, response, () => {});

        if (response.writableEnded) return;
      }

      await this.openapi?.handle(this, request, response);

      if (response.writableEnded) return;
      if (this.directories.length && (await serveDirectory(this.directories, request, response))) {
        return;
      }

      const handler = this.notFoundHandler ?? this.getFallbackNotFoundHandler();

      if (handler) {
        await handler(request, response, async () => {});

        if (response.writableEnded) return;
      }

      throw new RouteNotFoundError(undefined, request.path, request.host);
    } catch (error) {
      if (response.writableEnded && !(error instanceof InternalRouteError)) return;

      if (error instanceof RouteNotFoundError) {
        response.status(error.status).json({
          error: error.message,
          code: error.code,
          path: request.path,
          host: request.host,
        });

        return;
      }

      if (this.errorHandler) {
        await this.errorHandler(error, request, response, async (nextError?: unknown) => {
          if (nextError !== undefined) throw nextError;
        });

        if (response.writableEnded) return;
      }

      console.error(error);

      throw error;
    }
  }

  private getOrCreateTailDirectRouter(): Router {
    const lastLayer = this.layers[this.layers.length - 1];

    if (lastLayer && lastLayer.kind === 'direct') return lastLayer.router;

    const router = new Router();
    this.layers.push({ kind: 'direct', router });
    this.layerVersion++;

    return router;
  }
}

export { VirtualHost, VirtualHostRouterManager };
