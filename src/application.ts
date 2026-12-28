import { validateRouteMethod } from './http-methods.js';
import { asyncapiEndpoint } from './asyncapi-endpoint.js';
import type { AsyncapiDocument, AsyncapiHttpOptions } from './asyncapi-types.js';
import { openapiEndpoint } from './openapi-endpoint.js';
import type { OpenapiDocument, OpenapiHttpOptions } from './openapi-types.js';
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
} from './types.js';
import { RouteNotFoundError } from './errors.js';
import { minahasaDefaultOptions } from './defaults.js';
import { joinPaths } from './utils/path.js';
import { RealtimeRegistry, type MountSource, type RealtimeCleanups } from './realtime/registry.js';
import type { RealtimeAdapter } from './realtime/types.js';
import {
  projectRealtimeOpenapi,
  type RealtimeDocumentMount,
  type RealtimeOpenapiProjection,
} from './realtime/documents.js';
import { getWebSocketHead, isWebSocketClaimed } from './websocket-upgrade.js';

export type ApplicationOptions = {
  /** Serve an OpenAPI document for this application. `true` serves `GET /openapi.json`. */
  openapi?: boolean | OpenapiHttpOptions;
  /** Serve an AsyncAPI document for this application. `true` serves `GET /asyncapi.json`. */
  asyncapi?: boolean | AsyncapiHttpOptions;
  /** Override the X-Powered-By header or remove it with `false`. */
  xPoweredBy?: string | false;
};

export type HostMetadata = {
  readonly id: string;
  readonly name: string;
  readonly configuredHostname: string | undefined;
  readonly hosts: readonly string[];
  readonly isDefault: boolean;
  ssl?: { readonly enabled: boolean; readonly redirectToHTTPS?: boolean } | undefined;
};

type MountedRouterEntry = {
  router: Router;
  prefix: string;
  enabled: boolean;
};

type PipelineLayer =
  { kind: 'direct'; router: Router } | { kind: 'mounted'; entry: MountedRouterEntry };

class ApplicationRouterManager {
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

// Shared by the ESM and CommonJS builds loaded in one CLI process.
const applicationKey = Symbol.for('minahasa.application.v1');

/** @internal */
export function isApplication(value: unknown): value is Application {
  return (
    typeof value === 'object' &&
    value !== null &&
    applicationKey in value &&
    value[applicationKey] === true &&
    'prepareSpecifications' in value &&
    typeof value.prepareSpecifications === 'function'
  );
}

class Application {
  /** @internal */
  get [applicationKey](): true {
    return true;
  }

  public readonly router: ApplicationRouterManager;

  private _running = true;
  private readonly xPoweredBy: string | false;
  private readonly openapi: ReturnType<typeof openapiEndpoint>;
  private readonly asyncapi: ReturnType<typeof asyncapiEndpoint>;
  private readonly layers: PipelineLayer[] = [];
  private readonly directories: DirectoryMount[] = [];
  private layerVersion = 0;
  private realtimeRegistry?: RealtimeRegistry;
  private readonly realtimeRegistries = new Set<RealtimeRegistry>();
  private readonly realtimeCleanups: RealtimeCleanups = new WeakMap();
  private realtimeSnapshot?: { version: string; registry: RealtimeRegistry };
  private realtimePreview?: RealtimeRegistry;
  private readonly realtimeSubscriptions = new Map<Router, () => void>();
  private errorHandler: ErrorHandler | null = null;
  private notFoundHandler: NotFoundHandler | null = null;

  constructor(options: ApplicationOptions = {}) {
    this.xPoweredBy =
      options.xPoweredBy !== undefined ? options.xPoweredBy : minahasaDefaultOptions.xPoweredBy;
    this.openapi = openapiEndpoint(options.openapi);
    this.asyncapi = asyncapiEndpoint(options.asyncapi);

    this.router = new ApplicationRouterManager({
      onAdd: (router, prefix) => {
        this.layers.push({ kind: 'mounted', entry: { router, prefix, enabled: true } });
        this.changeLayers(() => {
          this.layers.pop();
        });
      },
      onDelete: (target) => {
        const deleted = this.layers.flatMap((layer, index) =>
          layer.kind === 'mounted' && layer.entry.router === target ? [{ layer, index }] : [],
        );
        if (!deleted.length) return false;
        for (const { index } of [...deleted].reverse()) this.layers.splice(index, 1);
        this.changeLayers(() => {
          for (const { layer, index } of deleted) this.layers.splice(index, 0, layer);
        });
        return true;
      },
      onSetEnabled: (target, enabled) => {
        const entries = this.layers.flatMap((layer) =>
          layer.kind === 'mounted' && layer.entry.router === target ? [layer.entry] : [],
        );
        const changed = entries.filter((entry) => entry.enabled !== enabled);
        if (changed.length) {
          for (const entry of changed) entry.enabled = enabled;
          this.changeLayers(() => {
            for (const entry of changed) entry.enabled = !enabled;
          });
        }
        return entries.length > 0;
      },
    });
  }

  get isRunning(): boolean {
    return this._running;
  }

  protected setRunning(running: boolean): void {
    if (this._running === running) return;
    this._running = running;
    this.layerVersion++;
    try {
      if (running && this.realtimeRegistry) this.prepareSpecifications();
    } catch (error) {
      this._running = false;
      this.layerVersion++;
      throw error;
    }
    this.realtimeRegistry?.refresh();
  }

  protected getHostMetadata(): HostMetadata | undefined {
    return undefined;
  }

  public get hostMetadata(): HostMetadata | undefined {
    return this.getHostMetadata();
  }

  protected getFallbackNotFoundHandler(): NotFoundHandler | null {
    return null;
  }

  /** @internal */
  public get asyncapiTitle(): string {
    return this.getHostMetadata()?.configuredHostname ?? 'Minahasa API';
  }

  /** @internal */
  public describeTarget(useAliases = false): string {
    const host = this.getHostMetadata();
    if (!host) return 'application';
    const label = useAliases
      ? host.hosts.join(', ') || '(unnamed)'
      : (host.configuredHostname ?? '(default)');
    return `host "${label}"`;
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

  /** @internal */
  public registerEndpoint(method: HttpMethod, path: string, registration: RouteRegistration): this {
    this.getOrCreateTailDirectRouter().registerEndpoint(method, path, registration);

    return this;
  }

  public realtime<T>(path: string, definition: RealtimeAdapter<T>): this {
    this.getOrCreateTailDirectRouter().realtime(path, definition);
    return this;
  }

  public getRealtime<T>(definition: RealtimeAdapter<T>, fullPattern?: string): T | undefined {
    return this.realtimeRegistry?.lookup(definition, fullPattern);
  }

  /** @internal */
  public prepareRealtime(): RealtimeRegistry {
    if (this.realtimeRegistry?.hasMounts)
      throw new Error('Realtime mounts already belong to a running application.');
    // HTTP-only listeners keep independent lifecycle state on a shared virtual host.
    const registry = this.realtimeRegistry
      ? this.buildRealtimeSnapshot()
      : this.getRealtimeSnapshot();
    this.realtimeRegistries.add(registry);
    this.realtimeRegistry ??= registry;
    this.updateRealtimeSubscriptions();
    return registry;
  }

  /** Wait for the current set of realtime activations and cleanups to settle. */
  public async whenRealtimeReady(): Promise<void> {
    await this.realtimeRegistry?.whenReady();
  }

  private getRealtimeSnapshot(): RealtimeRegistry {
    if (this.realtimePreview) return this.realtimePreview;
    if (this.realtimeRegistry) return this.realtimeRegistry;
    const version = this.getRouteVersion();
    if (this.realtimeSnapshot?.version === version) return this.realtimeSnapshot.registry;

    const registry = this.buildRealtimeSnapshot();
    this.realtimeSnapshot = { version, registry };
    return registry;
  }

  private buildRealtimeSnapshot(): RealtimeRegistry {
    if (this.openapi && this.asyncapi && this.openapi.endpoint === this.asyncapi.endpoint)
      throw new Error(
        `AsyncAPI endpoint GET ${this.asyncapi.endpoint} on ${this.describeTarget(true)} conflicts with the OpenAPI endpoint.`,
      );

    const sources: MountSource[] = [];
    for (const layer of this.layers) {
      const { router, prefix } =
        layer.kind === 'direct' ? { router: layer.router, prefix: '' } : layer.entry;
      for (const registration of router.getRealtimeRoutes()) {
        sources.push({
          layer,
          router,
          prefix,
          registration,
          pattern: joinPaths(prefix, registration.pattern),
          present: () => this.layers.includes(layer),
          enabled: () => layer.kind === 'direct' || layer.entry.enabled,
        });
      }
    }
    const http = sources.length
      ? this.layers.flatMap((layer) => {
          const { router, prefix } =
            layer.kind === 'direct' ? { router: layer.router, prefix: '' } : layer.entry;
          return router
            .getRoutes()
            .filter((route) => route.method !== 'USE')
            .map((route) => ({
              method: route.method,
              pattern: joinPaths(prefix, route.pattern),
            }));
        })
      : [];
    const registry = new RealtimeRegistry(this, this.realtimeCleanups, sources, http, {
      openapi: !!this.openapi,
      asyncapi: !!this.asyncapi,
    });
    for (const spec of [this.openapi, this.asyncapi]) {
      if (!spec) continue;
      const conflict = registry.findSpecConflict(spec.endpoint);
      if (conflict)
        throw new Error(
          `Realtime conflict on ${this.describeTarget()}: ${conflict} conflicts with ${spec.name} endpoint GET ${spec.endpoint}.`,
        );
    }
    return registry;
  }

  private readonly prepareRealtimeChange = () => {
    const registry = this.realtimeRegistry!;
    const candidate = this.buildRealtimeSnapshot();
    if (candidate.hasMounts && this.realtimeRegistries.size > 1) {
      const message = this.getHostMetadata()
        ? 'Realtime mounts require a virtual host owned by a single application.'
        : 'Realtime mounts require an application owned by a single server.';
      throw new Error(message);
    }
    if (this.isRunning && (candidate.hasMounts || registry.hasMounts)) {
      this.realtimePreview = candidate;
      try {
        this.prepareSpecifications();
      } finally {
        delete this.realtimePreview;
        // Projections use descriptor object identity. The live registry retains unchanged mounts.
        this.layerVersion++;
      }
    } else if (this.isRunning) {
      this.asyncapi?.assertNoConflict(this);
    }
    return () => registry.update(candidate);
  };

  private changeLayers(rollback: () => void): void {
    this.layerVersion++;
    if (!this.realtimeRegistry) return;
    try {
      this.prepareRealtimeChange()();
    } catch (error) {
      rollback();
      this.layerVersion++;
      throw error;
    }
    this.updateRealtimeSubscriptions();
  }

  private updateRealtimeSubscriptions(): void {
    const routers = new Set(
      this.layers.map((layer) => (layer.kind === 'direct' ? layer.router : layer.entry.router)),
    );
    for (const [router, unsubscribe] of this.realtimeSubscriptions) {
      if (routers.has(router)) continue;
      unsubscribe();
      this.realtimeSubscriptions.delete(router);
    }
    for (const router of routers) {
      if (!this.realtimeSubscriptions.has(router))
        this.realtimeSubscriptions.set(router, router.onRouteChange(this.prepareRealtimeChange));
    }
  }

  /** @internal */
  public invalidateRealtimeDocuments(): void {
    this.layerVersion++;
  }

  /** @internal */
  public releaseRealtime(registry: RealtimeRegistry): void {
    if (!this.realtimeRegistries.delete(registry)) return;
    if (this.realtimeRegistry === registry) {
      const remaining = this.realtimeRegistries.values().next().value;
      if (remaining) this.realtimeRegistry = remaining;
      else delete this.realtimeRegistry;
    }
    if (!this.realtimeRegistry) {
      for (const unsubscribe of this.realtimeSubscriptions.values()) unsubscribe();
      this.realtimeSubscriptions.clear();
    }
    this.layerVersion++;
  }

  /** @internal */
  public getRealtimeDocumentMounts(): RealtimeDocumentMount[] {
    return this.getRealtimeSnapshot().documents();
  }

  /** @internal */
  public getRealtimeOpenapiProjections(includeUndocumented: boolean): RealtimeOpenapiProjection[] {
    const mounts = this.getRealtimeDocumentMounts();
    if (!mounts.length) return [];
    const asyncapi = this.asyncapi?.resultFor(this);
    return mounts
      .flatMap((mount) =>
        projectRealtimeOpenapi(
          mount,
          includeUndocumented,
          this.asyncapi?.endpoint,
          asyncapi?.channelIds.get(mount),
        ),
      )
      .sort((a, b) => Number(a.upgradeOnly) - Number(b.upgradeOnly));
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
      ...this.layers.map((layer) =>
        (layer.kind === 'direct' ? layer.router : layer.entry.router).getRouteVersion(),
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
  public prepareSpecifications(): void {
    this.getRealtimeSnapshot();
    this.asyncapi?.resultFor(this);
    this.openapi?.resultFor(this);
  }

  /** @internal */
  public hasRealtimeRoutes(): boolean {
    return this.getRealtimeSnapshot().hasMounts;
  }

  public hasSpecification(format: 'openapi' | 'asyncapi'): boolean {
    return this[format] !== undefined;
  }

  /** @internal */
  public generateOpenapiDocument(): OpenapiDocument | undefined {
    return this.openapi?.generate(this);
  }

  public generateAsyncapiDocument(): AsyncapiDocument | undefined {
    return this.isRunning ? this.asyncapi?.generate(this) : undefined;
  }

  public async handle(
    request: MinahasaRequest,
    response: MinahasaResponse,
    beforeNotFound?: RequestHandler,
  ): Promise<void> {
    const host = this.getHostMetadata();
    request.isDefaultHost = host?.isDefault ?? false;

    if (this.xPoweredBy) {
      response.setHeader('X-Powered-By', this.xPoweredBy);
    } else {
      response.removeHeader('X-Powered-By');
    }

    if (!this._running) {
      setRequestMatch(request, 'virtual-host-stopped');

      response.status(503).json({
        error: host
          ? `Virtual host "${request.host}" is currently stopped.`
          : 'The application is currently stopped.',
        code: 'SERVICE_UNAVAILABLE',
      });

      return;
    }

    try {
      const selection = this.realtimeRegistry?.select(request);
      for (const layer of this.layers) {
        if (layer.kind === 'direct') {
          const handled = await layer.router.handle(request, response, '', selection);

          if (handled || response.writableEnded) return;
        } else if (layer.entry.enabled) {
          const handled = await layer.entry.router.handle(
            request,
            response,
            layer.entry.prefix,
            selection,
          );

          if (handled || response.writableEnded) return;
        } else if (layer.entry.router.matches(request, layer.entry.prefix, selection)) {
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

      if (!response.writableEnded && getWebSocketHead(request) === undefined)
        await this.asyncapi?.handle(this, request, response);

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
      if (isWebSocketClaimed(request)) throw error;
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
    if (this.realtimeRegistry) this.updateRealtimeSubscriptions();

    return router;
  }
}

export function createApplication(options?: ApplicationOptions): Application {
  return new Application(options);
}

export { Application };
