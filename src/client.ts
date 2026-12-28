import { randomUUID } from 'node:crypto';
import { Server as HTTPServer, ServerResponse, type IncomingMessage } from 'node:http';
import { Server as HTTPSServer } from 'node:https';
import { isIP, type Socket } from 'node:net';
import { Application, type ApplicationOptions } from './application.js';
import { SingleApplicationManager, type IApplicationManager } from './application-manager.js';
import { minahasaDefaultOptions } from './defaults.js';
import { FileNotFoundError } from './file-response.js';
import { validateRouteMethod } from './http-methods.js';
import {
  enhanceRequest,
  enhanceResponse,
  isRequestBodyError,
  setBodyLimit,
  validateBodyLimit,
} from './http.js';
import type { OpenapiDocument } from './openapi-types.js';
import type { AsyncapiDocument } from './asyncapi-types.js';
import { observeRequest, ObservedServer, ObservedHTTPSServer } from './request-observation.js';
import type { RouteRegistration } from './router.js';
import type {
  MethodSchemaRouteOptions,
  MethodSchemalessRouteOptions,
  RouteSchema,
  SchemalessRouteOptions,
  SchemaRouteOptions,
} from './route-types.js';
import type {
  CloseOptions,
  CloseResult,
  ErrorHandler,
  HttpMethod,
  HttpOptions,
  HttpRedirectStatusCode,
  HttpRouteMethod,
  HttpTimeoutOptions,
  MinahasaConfig,
  NotFoundHandler,
  RequestHandler,
  RequestShape,
  ServeDirOptions,
  SSLDisabled,
  SSLEnabled,
  TrustProxy,
} from './types.js';
import {
  isWebSocketClaimed,
  isWebSocketUpgrade,
  offerWebSocket,
  setWebSocketHead,
} from './websocket-upgrade.js';
import type { RealtimeRegistry } from './realtime/registry.js';
import type { RealtimeAdapter, RealtimeCloseReason } from './realtime/types.js';
import { MinahasaError } from './errors.js';

interface MinahasaEventArgs {
  ready: [port: number];
  shutdown: [signal?: NodeJS.Signals];
  error: [error: Error];
}

type MinahasaEventName = keyof MinahasaEventArgs;

type MinahasaEventListener<K extends MinahasaEventName> = (
  ...args: MinahasaEventArgs[K]
) => Promise<void> | void;

type ListenerStore = {
  [K in MinahasaEventName]: Set<MinahasaEventListener<K>>;
};

type OnceWrapperStore = {
  [K in MinahasaEventName]: WeakMap<MinahasaEventListener<K>, MinahasaEventListener<K>>;
};

type HostList = {
  id: string;
  name: string;
  hosts: string[];
  status: 'running' | 'stopped';
}[];

type StandaloneOptions = MinahasaConfig & ApplicationOptions;
type ManagedOptions = MinahasaConfig & { openapi?: never; asyncapi?: never };

const optionKeys = Object.keys({
  port: true,
  host: true,
  ssl: true,
  cluster: true,
  onPrimaryStartup: true,
  onPrimaryShutdown: true,
  onWorkerStartup: true,
  onWorkerShutdown: true,
  trustProxy: true,
  maxBodyBytes: true,
  http: true,
  onRequestEnd: true,
  readinessCheck: true,
  readinessTimeout: true,
  xPoweredBy: true,
  openapi: true,
  asyncapi: true,
} satisfies Record<keyof StandaloneOptions, true>);

interface RouteRegistrar<Result> {
  (path: string, ...handlers: RequestHandler[]): Result;
  <Shape extends RequestShape<Shape> = {}>(
    path: string,
    ...handlers: RequestHandler<Shape>[]
  ): Result;
  <const S extends RouteSchema, Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemaRouteOptions<S, Shape>,
  ): Result;
  <Shape extends RequestShape<Shape> = {}>(
    path: string,
    options: SchemalessRouteOptions<Shape>,
  ): Result;
}

class Minahasa {
  private applicationManager: IApplicationManager;
  protected readonly config: Omit<MinahasaConfig, 'http' | 'ssl'> &
    Required<{
      host: string;
      port: number;
      trustProxy: boolean | TrustProxy;
      maxBodyBytes: number;
      http: HttpOptions | undefined;
      ssl: SSLEnabled | SSLDisabled;
    }>;
  private server: HTTPServer | HTTPSServer | null = null;
  private redirectServer: HTTPServer | null = null;
  private pendingListen: Promise<HTTPServer | HTTPSServer> | null = null;
  private pendingClose: Promise<CloseResult> | null = null;
  private shutdownPromise: Promise<void> | null = null;
  private shuttingDown = false;
  private readonly sockets = new Set<Socket>();
  private readonly webSockets = new Set<Socket>();
  private readonly realtimeRegistries = new Map<Application, RealtimeRegistry>();
  private readonly realtimeTasks = new Map<RealtimeRegistry, Promise<boolean>>();
  private unsubscribeRealtimeManager?: () => void;
  private realtimeStartup?: AbortController;
  private readonly activeHandlers = new Map<Application, Set<Promise<void>>>();
  private draining = false;
  private reloading = false;
  public readonly listeningPort: number = minahasaDefaultOptions.port;
  public readonly listeningHost: string = minahasaDefaultOptions.host;
  public readonly httpRedirectPort: number | null;
  private readonly redirectStatusCode: HttpRedirectStatusCode;
  private _signalHandler: ((signal: NodeJS.Signals) => void) | undefined;
  private _listeners: ListenerStore = {
    ready: new Set(),
    shutdown: new Set(),
    error: new Set(),
  };
  private _onceWrappers: OnceWrapperStore = {
    ready: new WeakMap(),
    shutdown: new WeakMap(),
    error: new WeakMap(),
  };
  public readonly isSecure: boolean;
  private readonly redirectToHTTPS: boolean;

  constructor();
  constructor(options: StandaloneOptions);
  constructor(manager: IApplicationManager);
  constructor(options: ManagedOptions, manager: IApplicationManager);
  constructor(
    optionsOrManager: StandaloneOptions | IApplicationManager = {},
    manager?: IApplicationManager,
  ) {
    if (
      typeof optionsOrManager !== 'object' ||
      optionsOrManager === null ||
      Array.isArray(optionsOrManager)
    )
      throw new TypeError('Expected server options or an application manager.');

    let options: StandaloneOptions;
    if (this.isApplicationManager(optionsOrManager)) {
      if (arguments.length > 1)
        throw new TypeError('Pass server options before the application manager.');
      options = {};
      manager = optionsOrManager;
    } else {
      options = optionsOrManager;
      if (
        arguments.length > 1 &&
        (!manager || typeof manager !== 'object' || !this.isApplicationManager(manager))
      )
        throw new TypeError('Expected an application manager as the second argument.');
      if (manager && ('openapi' in options || 'asyncapi' in options))
        throw new TypeError(
          'Configure OpenAPI and AsyncAPI on the applications managed by the manager.',
        );
    }

    this.config = {
      host: options.host ?? minahasaDefaultOptions.host,
      port: options.port ?? minahasaDefaultOptions.port,
      trustProxy: options.trustProxy ?? minahasaDefaultOptions.trustProxy,
      xPoweredBy: options.xPoweredBy ?? minahasaDefaultOptions.xPoweredBy,
      maxBodyBytes: options.maxBodyBytes ?? minahasaDefaultOptions.maxBodyBytes,
      http: { ...options.http },
      ssl: options.ssl ? { ...options.ssl } : minahasaDefaultOptions.ssl,
      ...(options.onRequestEnd === undefined ? {} : { onRequestEnd: options.onRequestEnd }),
      ...(options.readinessCheck === undefined ? {} : { readinessCheck: options.readinessCheck }),
      ...(options.readinessTimeout === undefined
        ? {}
        : { readinessTimeout: options.readinessTimeout }),
    };

    this.redirectToHTTPS =
      this.config.ssl.enabled && this.config.ssl.redirectToHTTPS ? true : false;

    const hasCert = this.config.ssl && this.config.ssl.enabled && Boolean(this.config.ssl.cert);
    const hasKey = this.config.ssl && this.config.ssl.enabled && Boolean(this.config.ssl.key);

    if (hasCert !== hasKey)
      throw new MinahasaError('Both "cert" and "key" must be provided to enable HTTPS.');

    const statusCode =
      this.config.ssl && this.config.ssl.enabled && this.config.ssl.redirectStatusCode !== undefined
        ? this.config.ssl.redirectStatusCode
        : 307;
    if (statusCode !== 301 && statusCode !== 302 && statusCode !== 307 && statusCode !== 308) {
      throw new RangeError('redirectStatusCode must be one of 301, 302, 307, or 308.');
    }
    this.redirectStatusCode = statusCode;

    this.isSecure = hasCert && hasKey;
    this.listeningHost = this.config.host;

    if (this.isSecure) {
      this.httpRedirectPort = this.config.port;
      this.listeningPort =
        this.config.ssl && this.config.ssl.enabled
          ? this.resolveHttpsPort(this.config.port, this.config.ssl.port)
          : this.config.port;
    } else {
      this.httpRedirectPort = null;
      this.listeningPort = this.config.port;
    }

    validateBodyLimit(this.config.maxBodyBytes);

    const timeout = this.config.readinessTimeout;

    if (
      timeout !== undefined &&
      (!Number.isInteger(timeout) || timeout < 1 || timeout > 2 ** 31 - 1)
    )
      throw new RangeError('readinessTimeout must be an integer from 1 to 2147483647 milliseconds');

    this.applicationManager = manager ?? new SingleApplicationManager(new Application(options));
  }

  get listening(): boolean {
    return this.server?.listening ?? false;
  }

  private get boundPort(): number {
    const address = this.server?.address();
    return typeof address === 'object' && address !== null ? address.port : this.listeningPort;
  }

  public get boundHost(): string {
    const address = this.server?.address();
    return typeof address === 'object' && address !== null ? address.address : this.listeningHost;
  }

  public get boundRedirectPort(): number | null {
    if (!this.isSecure) return null;
    const address = this.redirectServer?.address();
    return typeof address === 'object' && address !== null ? address.port : this.httpRedirectPort;
  }

  get hosts(): HostList {
    const port = this.boundPort;
    const httpPort = this.boundRedirectPort;

    return this.applicationManager.list().flatMap((application) => {
      const host = application.hostMetadata;
      if (!host || host.hosts.includes('*')) return [];
      const secure = this.isApplicationSecure(application);
      const formatUrl = (protocol: 'http' | 'https', alias: string, p: number) => {
        const formattedHost = isIP(alias) === 6 ? `[${alias}]` : alias;
        const isDefaultPort =
          (protocol === 'http' && p === 80) || (protocol === 'https' && p === 443);
        const suffix = host.isDefault && !isDefaultPort ? `:${p}` : '';
        return `${protocol}://${formattedHost}${suffix}`;
      };

      const urls = host.hosts.flatMap((alias) => {
        if (!secure) return [formatUrl('http', alias, httpPort ?? port)];
        if (!this.shouldRedirectToHttps(application) && httpPort !== null) {
          return [formatUrl('http', alias, httpPort), formatUrl('https', alias, port)];
        }
        return [formatUrl('https', alias, port)];
      });

      return [
        {
          id: host.id,
          name: host.name,
          hosts: urls,
          status: application.isRunning ? 'running' : 'stopped',
        },
      ];
    });
  }

  private get routingApplication(): Application {
    if (!(this.applicationManager instanceof SingleApplicationManager))
      throw new MinahasaError(
        'Configure routes on the target application or virtual host when using an application manager.',
      );

    return this.applicationManager.application;
  }

  get router(): Application['router'] {
    return this.routingApplication.router;
  }

  public onError(handler: ErrorHandler): this {
    this.routingApplication.onError(handler);
    return this;
  }

  public onNotFound(handler: NotFoundHandler): this {
    this.routingApplication.onNotFound(handler);
    return this;
  }

  public serveDir(prefix: string, root: string, options?: ServeDirOptions): this {
    this.routingApplication.serveDir(prefix, root, options);
    return this;
  }

  public use(handler: RequestHandler, ...moreHandlers: RequestHandler[]): this;
  public use(path: string, handler: RequestHandler, ...moreHandlers: RequestHandler[]): this;
  public use(pathOrHandler: string | RequestHandler, ...handlers: RequestHandler[]): this {
    const application = this.routingApplication;
    if (typeof pathOrHandler === 'string') {
      const [handler, ...moreHandlers] = handlers;
      if (handler) application.use(pathOrHandler, handler, ...moreHandlers);
    } else {
      application.use(pathOrHandler, ...handlers);
    }
    return this;
  }

  public readonly get = this.routeRegistrar('GET');
  public readonly post = this.routeRegistrar('POST');
  public readonly put = this.routeRegistrar('PUT');
  public readonly patch = this.routeRegistrar('PATCH');
  public readonly delete = this.routeRegistrar('DELETE');
  public readonly options = this.routeRegistrar('OPTIONS');
  public readonly head = this.routeRegistrar('HEAD');
  public readonly query = this.routeRegistrar('QUERY');
  public readonly trace = this.routeRegistrar('TRACE');
  public readonly all = this.routeRegistrar('ALL');

  private routeRegistrar(method: HttpMethod): RouteRegistrar<this> {
    return (path: string, ...registration: RouteRegistration) => {
      this.routingApplication.registerEndpoint(method, path, registration);
      return this;
    };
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
    const application = this.routingApplication;
    validateRouteMethod(method);
    application.registerEndpoint(method, path, registration);
    return this;
  }

  public realtime<T>(path: string, definition: RealtimeAdapter<T>): this {
    this.routingApplication.realtime(path, definition);
    return this;
  }

  public getRealtime<T>(definition: RealtimeAdapter<T>, fullPattern?: string): T | undefined {
    return this.routingApplication.getRealtime(definition, fullPattern);
  }

  public whenRealtimeReady(): Promise<void> {
    return this.routingApplication.whenRealtimeReady();
  }

  public on<K extends MinahasaEventName>(event: K, listener: MinahasaEventListener<K>): () => void {
    this._listeners[event].add(listener);

    if (event === 'shutdown') this.enableShutdownSignals();

    return () => this.off(event, listener);
  }

  public once<K extends MinahasaEventName>(
    event: K,
    listener: MinahasaEventListener<K>,
  ): () => void {
    const existing = this._onceWrappers[event].get(listener);

    if (existing !== undefined && this._listeners[event].has(existing)) {
      return () => this.off(event, listener);
    }

    const wrapper: MinahasaEventListener<K> = async (...args) => {
      this.off(event, listener);
      await listener(...args);
    };

    this._onceWrappers[event].set(listener, wrapper);

    return this.on(event, wrapper);
  }

  public off<K extends MinahasaEventName>(event: K, listener: MinahasaEventListener<K>): void {
    const wrapper = this._onceWrappers[event].get(listener);

    if (wrapper !== undefined) {
      this._listeners[event].delete(wrapper);
      this._onceWrappers[event].delete(listener);
    } else {
      this._listeners[event].delete(listener);
    }

    if (event === 'shutdown' && this._listeners.shutdown.size === 0) this._detachShutdownSignals();
  }

  public removeAllListeners<K extends MinahasaEventName>(event?: K): void {
    if (event !== undefined) {
      this._listeners[event].clear();

      if (event === 'shutdown') this._detachShutdownSignals();

      return;
    }

    for (const listeners of Object.values(this._listeners)) {
      listeners.clear();
    }

    this._detachShutdownSignals();
  }

  protected async emit<K extends MinahasaEventName>(
    event: K,
    ...args: MinahasaEventArgs[K]
  ): Promise<void> {
    for (const listener of this._listeners[event]) {
      try {
        await listener(...args);
      } catch (err) {
        if (event === 'shutdown') {
          console.error('Error in shutdown listener:', err);

          continue;
        }

        throw err;
      }
    }
  }

  public enableShutdownSignals(beforeShutdown?: () => void): void {
    if (this._signalHandler !== undefined) return;

    this._signalHandler = (signal: NodeJS.Signals) => {
      void this._handleShutdown(signal, beforeShutdown);
    };

    process.once('SIGINT', this._signalHandler);
    process.once('SIGTERM', this._signalHandler);
  }

  private _detachShutdownSignals(): void {
    if (this._signalHandler === undefined) return;

    process.off('SIGINT', this._signalHandler);
    process.off('SIGTERM', this._signalHandler);

    this._signalHandler = undefined;
  }

  private async _handleShutdown(
    signal: NodeJS.Signals,
    beforeShutdown?: () => void,
  ): Promise<void> {
    if (this.shutdownPromise) return;

    console.log(`\nReceived ${signal}.`);
    console.log('Starting graceful shutdown...');

    try {
      try {
        beforeShutdown?.();
      } finally {
        await this.shutdown(signal);
      }
      console.log('Starting graceful shutdown... Done');
    } catch (error) {
      console.error('Graceful shutdown failed:', error);
      process.exitCode = 1;
    }
  }

  public shutdown(signal?: NodeJS.Signals): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise;
    this.shuttingDown = true;
    this.shutdownPromise = (async () => {
      await this.close();
      await this.waitForHandlers();
      await this.emit('shutdown', signal);
    })().finally(() => {
      this.shuttingDown = false;
    });
    return this.shutdownPromise;
  }

  public async waitForHandlers(applications = [...this.activeHandlers.keys()]): Promise<void> {
    await Promise.allSettled(
      applications.flatMap((application) => [...(this.activeHandlers.get(application) ?? [])]),
    );
  }

  public beginDrain(): void {
    this.draining = true;
    for (const registry of this.realtimeRegistries.values()) registry.beginDrain();
  }

  public readonly readinessHandler: RequestHandler = async (_request, response) => {
    const ready = await this.isReady();

    if (response.destroyed) return;

    response.setHeader('Cache-Control', 'no-store');
    response.status(ready ? 200 : 503).json({ ready });
  };

  private async isReady(): Promise<boolean> {
    const server = this.server;
    if (this.draining || this.reloading || !server?.listening) return false;

    const { readinessCheck, readinessTimeout } = this.config;
    if (!readinessCheck) return true;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      const check = readinessCheck(controller.signal);
      const ready =
        readinessTimeout === undefined
          ? await check
          : await Promise.race([
              check,
              new Promise<false>((resolve) => {
                timer = setTimeout(() => {
                  resolve(false);
                  controller.abort(new DOMException('Readiness check timed out', 'TimeoutError'));
                }, readinessTimeout);
              }),
            ]);

      return (
        ready === true &&
        !this.draining &&
        !this.reloading &&
        this.server === server &&
        server.listening
      );
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  public generateOpenapiDocuments(): { host: Application; document: OpenapiDocument }[] {
    return this.applicationManager.list().flatMap((host) => {
      if (!host.isRunning) return [];

      const document = host.generateOpenapiDocument();

      return document === undefined ? [] : [{ host, document }];
    });
  }

  public generateAsyncapiDocuments(): { host: Application; document: AsyncapiDocument }[] {
    return this.applicationManager.list().flatMap((host) => {
      const document = host.generateAsyncapiDocument();
      return document === undefined ? [] : [{ host, document }];
    });
  }

  public prepareVirtualHosts(manager: IApplicationManager): void {
    manager.validate?.();

    if (!this.isSecure) {
      const sslHost = manager.list().find((app) => app.hostMetadata?.ssl?.enabled === true);
      if (sslHost) {
        throw new MinahasaError(
          'Enable "ssl" in server config before enabling SSL on a virtual host.',
        );
      }
    }

    for (const application of manager.list()) {
      if (application.isRunning) application.prepareSpecifications();
    }
  }

  /** @internal */
  public replaceVirtualHosts(manager: IApplicationManager): IApplicationManager {
    if (this.draining || this.reloading || this.pendingListen)
      throw new MinahasaError('Application is changing state.');
    this.prepareVirtualHosts(manager);
    const previous = this.applicationManager;
    if (!this.server) this.applicationManager = manager;
    else if (![...previous.list(), ...manager.list()].some((host) => host.hasRealtimeRoutes())) {
      this.unsubscribeRealtimeManager?.();
      for (const host of this.realtimeRegistries.keys()) this.retireRealtime(host, 'reload');
      this.applicationManager = manager;
      void this.startRealtime(manager).catch(this.reportRealtimeError);
    } else {
      this.setReloading(true);
      void this.pauseRealtime()
        .then(() => this.activateVirtualHosts(manager))
        .catch(async (error) => {
          this.reportRealtimeError(error);
          if (!this.draining) await this.activateVirtualHosts(previous);
        })
        .then(() => this.setReloading(false))
        .catch(this.reportRealtimeError);
    }
    return previous;
  }

  public async activateVirtualHosts(manager: IApplicationManager): Promise<void> {
    if (this.draining) throw new MinahasaError('Application is shutting down.');
    this.prepareVirtualHosts(manager);
    await this.startRealtime(manager);
    if (this.draining) throw new MinahasaError('Application is shutting down.');
    this.applicationManager = manager;
  }

  public async pauseRealtime(): Promise<void> {
    await this.closeRealtime('reload');
  }

  public setReloading(reloading: boolean): void {
    this.reloading = reloading;
    if (reloading) this.disconnectWebSockets();
  }

  public async listen(): Promise<HTTPServer | HTTPSServer> {
    if (this.pendingClose) await this.pendingClose;
    if (this.shuttingDown) throw new MinahasaError('Cannot listen while shutdown is in progress.');
    if (this.pendingListen) return this.pendingListen;
    if (this.server) return this.server;

    this.draining = false;
    this.shutdownPromise = null;
    if (this._listeners.shutdown.size > 0) this.enableShutdownSignals();
    this.prepareVirtualHosts(this.applicationManager);
    this.pendingListen = Promise.resolve()
      .then(() => {
        if (this.draining) throw new MinahasaError('Application is shutting down.');
        return this.startServer();
      })
      .catch(async (error) => {
        if (this.draining) throw error;
        try {
          await this.closeRealtime('startup-failed');
        } catch (cleanupError) {
          throw new AggregateError([error, cleanupError], 'Realtime startup and cleanup failed.');
        }
        throw error;
      });
    try {
      this.server = await this.pendingListen;
    } finally {
      this.pendingListen = null;
    }
    await this.emit('ready', this.boundPort);
    return this.server;
  }

  private readonly reportRealtimeError = (error: Error): void => {
    if (!this._listeners.error.size) console.error(error);
    else void this.emit('error', error).catch(console.error);
  };

  private retireRealtime(application: Application, reason: RealtimeCloseReason): void {
    const registry = this.realtimeRegistries.get(application);
    if (!registry) return;
    this.realtimeRegistries.delete(application);
    const task = registry.close(reason);
    application.releaseRealtime(registry);
    this.realtimeTasks.set(registry, task);
    void task.then(() => this.realtimeTasks.delete(registry));
  }

  private async closeRealtime(reason: RealtimeCloseReason): Promise<boolean> {
    this.realtimeStartup?.abort(new MinahasaError('Realtime startup was cancelled.'));
    this.unsubscribeRealtimeManager?.();
    delete this.unsubscribeRealtimeManager;
    for (const host of this.realtimeRegistries.keys()) this.retireRealtime(host, reason);
    return (await Promise.all(this.realtimeTasks.values())).some(Boolean);
  }

  private async startRealtime(manager: IApplicationManager): Promise<void> {
    const controller = new AbortController();

    this.realtimeStartup = controller;

    let abort!: () => void;

    const cancelled = new Promise<never>((_resolve, reject) => {
      abort = () => reject(controller.signal.reason);
      controller.signal.addEventListener('abort', abort, { once: true });
    });

    void cancelled.catch(() => {});

    try {
      for (const application of new Set(manager.list()))
        this.realtimeRegistries.set(application, application.prepareRealtime());

      const unsubscribe = manager.onMembershipChange?.((application, added) => {
        if (!added) {
          this.retireRealtime(application, 'removed');

          return;
        }

        if (this.realtimeRegistries.has(application)) return;

        application.prepareSpecifications();
        const registry = application.prepareRealtime();
        this.realtimeRegistries.set(application, registry);

        if (this.draining) registry.beginDrain();

        void registry.activate(this.reportRealtimeError).catch(this.reportRealtimeError);
      });

      if (unsubscribe) this.unsubscribeRealtimeManager = unsubscribe;
      else delete this.unsubscribeRealtimeManager;

      await Promise.race([
        Promise.all(
          [...this.realtimeRegistries.values()].map((registry) =>
            registry.activate(this.reportRealtimeError),
          ),
        ),
        cancelled,
      ]);

      await Promise.race([
        Promise.all(
          [...this.realtimeRegistries.values()].map((registry) => registry.whenReady(true)),
        ),
        cancelled,
      ]);

      controller.signal.throwIfAborted();
    } catch (error) {
      if (!controller.signal.aborted) await this.closeRealtime('startup-failed');

      throw error;
    } finally {
      controller.signal.removeEventListener('abort', abort);

      if (this.realtimeStartup === controller) delete this.realtimeStartup;
    }
  }

  private parseRequestHost(req: IncomingMessage): { hostname: string; urlHost: string } | null {
    const rawHost = req.headers.host;
    if (typeof rawHost !== 'string' || rawHost.length === 0) return null;
    if (this.hasControlChars(rawHost) || /[\s/?#@\\,]/.test(rawHost)) return null;

    let parsedHost: URL;
    try {
      parsedHost = new URL(`http://${rawHost}`);
    } catch {
      return null;
    }

    if (
      parsedHost.hostname.length === 0 ||
      parsedHost.username ||
      parsedHost.password ||
      parsedHost.pathname !== '/' ||
      parsedHost.search ||
      parsedHost.hash
    ) {
      return null;
    }

    const urlHost = parsedHost.hostname.toLowerCase();
    const rawHostname =
      urlHost.startsWith('[') && urlHost.endsWith(']') ? urlHost.slice(1, -1) : urlHost;
    const hostname = rawHostname.replace(/\.$/, '');
    if (hostname.length === 0) return null;

    return { hostname, urlHost };
  }

  private buildHttpsRedirectUrl(
    urlHost: string,
    rawUrl: string | undefined,
    targetPort: number,
  ): string | null {
    const url = rawUrl ?? '/';
    if (
      !url.startsWith('/') ||
      url.startsWith('//') ||
      url.startsWith('/\\') ||
      this.hasControlChars(url)
    ) {
      return null;
    }

    const portSuffix = targetPort === 443 ? '' : `:${targetPort}`;
    return `https://${urlHost}${portSuffix}${url}`;
  }

  private async startRedirectServer(
    httpsServer: HTTPServer | HTTPSServer,
    httpPort: number,
    host: string,
    statusCode: HttpRedirectStatusCode,
    httpOptions: Partial<HttpTimeoutOptions>,
  ): Promise<HTTPServer> {
    const address = httpsServer.address();
    const targetPort =
      typeof address === 'object' && address !== null ? address.port : this.listeningPort;

    const useObserver = this.config.onRequestEnd !== undefined;
    const serverOptions = {
      ...httpOptions,
      shouldUpgradeCallback: (request: IncomingMessage) =>
        redirectServer.listenerCount('upgrade') > 1 || isWebSocketUpgrade(request),
    };
    const requestListener = (req: IncomingMessage, res: ServerResponse) => {
      const closeIdleAfterDrain = () => {
        if (this.pendingClose && res.writableFinished) redirectServer.closeIdleConnections();
      };

      res.once('finish', closeIdleAfterDrain);
      req.once('end', closeIdleAfterDrain);

      const parsed = this.parseRequestHost(req);

      if (!parsed) {
        res.writeHead(400, {
          'Content-Type': 'application/json; charset=utf-8',
          Connection: 'close',
        });
        res.end(JSON.stringify({ error: 'Invalid Host header' }));
        return;
      }

      const application = this.applicationManager.resolve(parsed.hostname);

      if (application && this.shouldRedirectToHttps(application)) {
        const location = this.buildHttpsRedirectUrl(parsed.urlHost, req.url, targetPort);
        if (!location) {
          res.writeHead(400, {
            'Content-Type': 'application/json; charset=utf-8',
            Connection: 'close',
          });
          res.end(JSON.stringify({ error: 'Invalid redirect target' }));
          return;
        }

        const rawContentLength = req.headers['content-length'];
        const hasBody =
          req.headers['transfer-encoding'] !== undefined ||
          (rawContentLength !== undefined && rawContentLength.trim() !== '0');
        const headers: Record<string, string> = {
          Location: location,
          'Content-Length': '0',
          ...(statusCode === 307 || statusCode === 302 ? { 'Cache-Control': 'no-store' } : {}),
          ...(this.pendingClose || hasBody ? { Connection: 'close' } : {}),
        };

        res.writeHead(statusCode, headers);
        res.end();
        return;
      }

      void this.dispatchRequest(req, res, false, false);
    };

    const redirectServer: HTTPServer = new (useObserver ? ObservedServer : HTTPServer)(
      serverOptions,
      requestListener,
    );

    redirectServer.on('upgrade', (req, socket, head) => {
      const parsed = this.parseRequestHost(req);

      if (!parsed) {
        socket.on('error', () => socket.destroy());
        socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');

        return;
      }

      const application = this.applicationManager.resolve(parsed.hostname);

      if (application && this.shouldRedirectToHttps(application)) {
        socket.on('error', () => socket.destroy());
        const httpsLocation = this.buildHttpsRedirectUrl(parsed.urlHost, req.url, targetPort);

        if (!httpsLocation) {
          socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');

          return;
        }

        const wsLocation = httpsLocation.replace(/^https:/, 'wss:');
        const cacheControl =
          statusCode === 307 || statusCode === 302 ? 'Cache-Control: no-store\r\n' : '';

        socket.end(
          `HTTP/1.1 ${statusCode} ${this.getRedirectReason(statusCode)}\r\nLocation: ${wsLocation}\r\n${cacheControl}Connection: close\r\nContent-Length: 0\r\n\r\n`,
        );

        return;
      }

      if (redirectServer.listenerCount('upgrade') === 1) {
        void this.dispatchWebSocket(req, head, false);
      }
    });

    redirectServer.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.once('close', () => this.sockets.delete(socket));
    });

    redirectServer.once('close', () => {
      if (this.redirectServer === redirectServer) this.redirectServer = null;
    });

    return new Promise<HTTPServer>((resolve, reject) => {
      redirectServer.once('error', reject);
      redirectServer.listen(httpPort, host, () => {
        redirectServer.off('error', reject);
        redirectServer.on('error', (err) => {
          if (this._listeners.error.size > 0) {
            void this.emit('error', err).catch((listenerErr) => {
              console.error('Error in error listener:', listenerErr);
            });
          } else {
            throw err;
          }
        });
        resolve(redirectServer);
      });
    });
  }

  private async startServer(): Promise<HTTPServer | HTTPSServer> {
    await this.startRealtime(this.applicationManager);

    if (this.draining) throw new MinahasaError('Application is shutting down.');

    const defaultCheckInterval = 30_000;
    const timeoutCheckInterval = Math.min(
      defaultCheckInterval,
      this.config.http?.headersTimeout || defaultCheckInterval,
      this.config.http?.requestTimeout || defaultCheckInterval,
    );
    const resolvedCheckInterval =
      this.config.http?.connectionsCheckingInterval ?? timeoutCheckInterval;
    const redirectServerOptions: Partial<HttpTimeoutOptions> = {
      ...this.config.http,
      connectionsCheckingInterval: resolvedCheckInterval,
    };
    const serverOptions = {
      ...this.config.http,
      connectionsCheckingInterval: resolvedCheckInterval,
      shouldUpgradeCallback: (request: IncomingMessage) =>
        server.listenerCount('upgrade') > 1 || isWebSocketUpgrade(request),
    };
    const requestListener = (req: IncomingMessage, res: ServerResponse) => {
      const closeIdleAfterDrain = () => {
        if (this.pendingClose && res.writableFinished) server.closeIdleConnections();
      };

      res.once('finish', closeIdleAfterDrain);
      req.once('end', closeIdleAfterDrain);

      void this.dispatchRequest(req, res);
    };
    const useObserver = this.config.onRequestEnd !== undefined;
    const server: HTTPServer | HTTPSServer = this.isSecure
      ? new (useObserver ? ObservedHTTPSServer : HTTPSServer)(
          {
            ...serverOptions,
            ...(this.config.ssl &&
              this.config.ssl.enabled &&
              this.config.ssl.cert && { cert: this.config.ssl.cert }),
            ...(this.config.ssl &&
              this.config.ssl.enabled &&
              this.config.ssl.key && { key: this.config.ssl.key }),
            ...(this.config.ssl &&
              this.config.ssl.enabled &&
              this.config.ssl.ca && { ca: this.config.ssl.ca }),
            SNICallback: (servername, cb) => {
              if (!servername) {
                cb(null);
                return;
              }

              try {
                const normalized = servername.trim().toLowerCase().replace(/\.$/, '');
                const application = normalized
                  ? this.applicationManager.resolve(normalized)
                  : undefined;

                if (application && !this.isApplicationSecure(application)) {
                  cb(new Error(`HTTPS is not enabled for host "${normalized}".`));
                  return;
                }

                const ctx = normalized
                  ? this.applicationManager.resolveSecureContext?.(normalized)
                  : undefined;
                if (ctx) cb(null, ctx);
                else cb(null);
              } catch (err) {
                cb(err instanceof Error ? err : new Error(String(err)));
              }
            },
          },
          requestListener,
        )
      : new (useObserver ? ObservedServer : HTTPServer)(serverOptions, requestListener);
    server.on('upgrade', (req, _socket, head) => {
      if (server.listenerCount('upgrade') === 1) void this.dispatchWebSocket(req, head);
    });

    server.on('newListener', (event) => {
      if (
        event === 'upgrade' &&
        [...this.realtimeRegistries.values()].some((registry) => registry.hasUpgrade)
      )
        process.emitWarning(
          'An external upgrade listener takes ownership of upgrades on this server, including realtime mounts.',
        );
    });

    server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.once('close', () => this.sockets.delete(socket));
    });

    server.once('close', () => {
      if (this.server !== server) return;
      this.server = null;
      if (!this.pendingClose) void this.close().catch(this.reportRealtimeError);
    });

    const boundMainServer = await new Promise<HTTPServer | HTTPSServer>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.listeningPort, this.listeningHost, () => {
        server.off('error', reject);
        server.on('error', (err) => {
          if (this._listeners.error.size > 0) {
            void this.emit('error', err).catch((listenerErr) => {
              console.error('Error in error listener:', listenerErr);
            });
          } else {
            throw err;
          }
        });
        resolve(server);
      });
    });

    if (this.isSecure && this.httpRedirectPort !== null) {
      try {
        this.redirectServer = await this.startRedirectServer(
          boundMainServer,
          this.httpRedirectPort,
          this.listeningHost,
          this.redirectStatusCode,
          redirectServerOptions,
        );
      } catch (err) {
        await new Promise<void>((resolve) => {
          boundMainServer.close(() => resolve());
          boundMainServer.closeAllConnections();
        });
        throw err;
      }
    }

    return boundMainServer;
  }

  public close(): Promise<void>;
  public close(options: CloseOptions): Promise<CloseResult>;
  public async close(options?: CloseOptions): Promise<CloseResult | void> {
    const timeout = options?.timeout;

    if (
      timeout !== undefined &&
      (!Number.isInteger(timeout) || timeout < 0 || timeout > 2_147_483_647)
    )
      throw new RangeError('Close timeout must be an integer between 0 and 2147483647 ms.');

    this.beginDrain();
    this._detachShutdownSignals();
    this.pendingClose ??= this.drain(timeout).finally(() => {
      this.pendingClose = null;
    });

    const result = await this.pendingClose;

    if (options !== undefined) return result;
  }

  private async drain(timeout: number | undefined): Promise<CloseResult> {
    let timer: NodeJS.Timeout | undefined;
    let forced = this.disconnectWebSockets();
    const cleanup = this.closeRealtime('shutdown');
    const closeServer = async () => {
      if (this.pendingListen) await this.pendingListen.catch(() => {});

      const tasks: Promise<void>[] = [];
      const activeServer = this.server;
      const activeRedirectServer = this.redirectServer;

      if (activeServer) {
        tasks.push(
          new Promise<void>((resolve, reject) => {
            activeServer.close((err) => {
              if (err) reject(err);
              else {
                console.log(`${this.isSecure ? 'HTTPS' : 'HTTP'} Server closed.`);
                resolve();
              }
            });
          }),
        );
      }

      if (activeRedirectServer) {
        tasks.push(
          new Promise<void>((resolve, reject) => {
            activeRedirectServer.close((err) => {
              if (err) reject(err);
              else {
                console.log('HTTP Server closed.');

                resolve();
              }
            });
          }),
        );
      }

      await Promise.all(tasks);
    };
    const closed = closeServer();
    let finished = false;
    try {
      const completed = Promise.all([cleanup, closed]).then(([realtimeForced]) => {
        finished = true;
        forced ||= realtimeForced;
      });
      if (timeout === undefined) await completed;
      else {
        await Promise.race([
          completed,
          new Promise<void>((resolve) => {
            timer = setTimeout(() => {
              for (const socket of this.sockets) {
                if (socket.destroyed) continue;
                forced = true;
                socket.destroy();
              }
              for (const registry of this.realtimeTasks.keys()) registry.forceClose();
              resolve();
            }, timeout);
          }),
        ]);
        if (!finished) {
          await closed;

          if (!finished) forced = true;
        }
      }
    } finally {
      clearTimeout(timer);
    }
    return { forced };
  }

  private disconnectWebSockets(): boolean {
    let disconnected = false;
    for (const socket of this.webSockets) {
      if (socket.destroyed) continue;
      socket.destroy();
      disconnected = true;
    }
    return disconnected;
  }

  private async dispatchWebSocket(
    request: IncomingMessage,
    head: Buffer,
    isTls = this.isSecure,
  ): Promise<void> {
    const socket = request.socket;
    const response = new ServerResponse(request);
    socket.pause();
    socket.setTimeout(0);
    socket.on('error', () => socket.destroy());
    this.webSockets.add(socket);
    socket.once('close', () => this.webSockets.delete(socket));
    response.shouldKeepAlive = false;
    response.assignSocket(socket);
    const onResponseError = () => socket.destroy();
    response.on('error', onResponseError);
    const onFinish = () => {
      response.detachSocket(socket);
      if (response.statusCode !== 101) socket.destroySoon();

      queueMicrotask(() => {
        response.destroyed = true;
        response.emit('close');
      });
    };
    response.once('finish', onFinish);
    offerWebSocket(request, () => {
      response.off('finish', onFinish);
      response.off('error', onResponseError);
      response.detachSocket(socket);
      this.webSockets.delete(socket);
    });

    if (
      request.method !== 'GET' ||
      request.httpVersion !== '1.1' ||
      Number(request.headers['content-length'] ?? 0) > 0 ||
      request.headers['transfer-encoding'] !== undefined
    ) {
      response.writeHead(400).end();
      return;
    }
    request.push(null);
    setWebSocketHead(request, head);
    try {
      await this.dispatchRequest(request, response, true, isTls);
      if (!isWebSocketClaimed(request) && !response.writableEnded && !response.destroyed)
        socket.destroy();
    } catch {
      socket.destroy();
    }
  }

  private async dispatchRequest(
    rawReq: IncomingMessage,
    rawRes: ServerResponse,
    upgrade = false,
    isTls = this.isSecure,
  ): Promise<void> {
    const id = randomUUID();
    const response = enhanceResponse(rawRes);
    response.setHeader('X-Request-Id', id);
    const hook = this.config.onRequestEnd;
    const observation = hook && observeRequest(rawReq, rawRes, id, hook);

    if (this.config.xPoweredBy) {
      response.setHeader('X-Powered-By', this.config.xPoweredBy);
    }

    try {
      if (this.reloading || (upgrade && this.draining)) {
        response.setHeader('Cache-Control', 'no-store');
        response.status(503).json({
          error: this.reloading ? 'Application is reloading' : 'Application is draining',
        });
        return;
      }

      const request = enhanceRequest(rawReq, id, this.config.trustProxy, this.config.maxBodyBytes);

      if (
        request.method === 'TRACE' &&
        (Number(request.headers['content-length'] ?? 0) > 0 ||
          request.headers['transfer-encoding'] !== undefined)
      ) {
        response.setHeader('Connection', 'close');
        response.status(400).json({ error: 'TRACE requests cannot contain a body.' });

        return;
      }

      const application = this.applicationManager.resolve(request.host);

      if (!application) {
        response.status(404).json({
          error: 'Virtual Host Not Found',
          host: request.host || '(empty)',
        });

        return;
      }

      const host = observation && application.hostMetadata;
      if (observation && host) {
        observation.virtualHost = host.configuredHostname ?? '(default)';
      }

      if (isTls && !this.isApplicationSecure(application)) {
        response.setHeader('Connection', 'close');
        response.status(421).json({
          error: 'HTTPS is not enabled for this virtual host.',
          host: request.host,
        });

        return;
      }

      setBodyLimit(
        request,
        () => application.findEndpoint(request.method ?? 'GET', request.path)?.maxBodyBytes,
      );

      const handler = application.handle(
        request,
        response,
        upgrade ? rejectUnmatchedUpgrade : undefined,
      );
      const handlers = this.activeHandlers.get(application) ?? new Set<Promise<void>>();
      this.activeHandlers.set(application, handlers);
      handlers.add(handler);
      try {
        await handler;
      } finally {
        handlers.delete(handler);
        if (handlers.size === 0) this.activeHandlers.delete(application);
      }
    } catch (error) {
      const isClientError = isRequestBodyError(error) || error instanceof FileNotFoundError;

      if (!isClientError && this._listeners.error.size > 0) {
        const normalizedError = error instanceof Error ? error : new Error(String(error));
        void this.emit('error', normalizedError).catch((listenerErr) => {
          console.error('Error in error listener:', listenerErr);
        });
      }

      if (isWebSocketClaimed(rawReq) || response.writableEnded || response.destroyed) return;
      if (response.headersSent) {
        response.destroy();

        return;
      }

      response.removeHeader('Content-Length');
      response.setHeader('Content-Type', 'application/json; charset=utf-8');

      if (isRequestBodyError(error)) {
        response
          .status(error.statusCode)
          .json({ error: error.message, location: 'body', issues: [] });

        return;
      }

      if (error instanceof FileNotFoundError) {
        response.status(404).json({ error: 'Not Found' });

        return;
      }

      response.status(500).json({ error: 'Internal Server Error' });
    }
  }

  private isApplicationManager(value: object): value is IApplicationManager {
    if (!(
      'resolve' in value ||
      'list' in value ||
      'onMembershipChange' in value ||
      'validate' in value
    ))
      return false;

    if (
      !('resolve' in value && typeof value.resolve === 'function') ||
      !('list' in value && typeof value.list === 'function') ||
      ('onMembershipChange' in value && typeof value.onMembershipChange !== 'function') ||
      ('validate' in value && typeof value.validate !== 'function')
    )
      throw new TypeError(
        'Invalid application manager. Expected resolve(), list(), and function hooks when provided.',
      );

    if (optionKeys.some((key) => key in value))
      throw new TypeError('Pass server options and the application manager as separate arguments.');

    return true;
  }

  private hasControlChars(value: string): boolean {
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);

      if (code <= 0x1f || code === 0x7f) return true;
    }

    return false;
  }

  private getRedirectReason(statusCode: HttpRedirectStatusCode): string {
    switch (statusCode) {
      case 301:
        return 'Moved Permanently';
      case 302:
        return 'Found';
      case 307:
        return 'Temporary Redirect';
      case 308:
        return 'Permanent Redirect';
    }
  }

  private resolveHttpsPort(httpPort: number, configuredHttpsPort?: number): number {
    if (configuredHttpsPort !== undefined) {
      if (
        !Number.isInteger(configuredHttpsPort) ||
        configuredHttpsPort < 0 ||
        configuredHttpsPort > 65_535
      ) {
        throw new RangeError('ssl.port must be an integer between 0 and 65535.');
      }
      if (configuredHttpsPort !== 0 && configuredHttpsPort === httpPort) {
        throw new MinahasaError('HTTPS port must be different from the HTTP redirect port.');
      }
      return configuredHttpsPort;
    }

    if (httpPort === 0) return 0;
    if (httpPort === 80) return 443;
    if (httpPort === 65_535) {
      throw new MinahasaError('Cannot derive HTTPS port from port 65535. Set ssl.port explicitly.');
    }

    return httpPort + 1;
  }

  private isApplicationSecure(application: Application): boolean {
    if (!this.isSecure) return false;
    const host = application.hostMetadata;
    if (!host) return true;
    if (host.ssl !== undefined) return host.ssl.enabled;
    return host.isDefault;
  }

  private shouldRedirectToHttps(application: Application): boolean {
    if (!this.isApplicationSecure(application)) return false;

    const host = application.hostMetadata;
    if (host?.ssl?.enabled && host.ssl.redirectToHTTPS !== undefined) {
      return host.ssl.redirectToHTTPS;
    }

    return this.redirectToHTTPS;
  }
}

const rejectUnmatchedUpgrade: RequestHandler = (_request, response) => {
  response.status(404).json({ error: 'WebSocket endpoint not found' });
};

export {
  Minahasa,
  type MinahasaConfig,
  type MinahasaEventName,
  type MinahasaEventListener,
  type HostList,
};

export default Minahasa;
