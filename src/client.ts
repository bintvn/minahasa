import { randomUUID } from 'node:crypto';
import { Server as HTTPServer, ServerResponse, type IncomingMessage } from 'node:http';
import { Server as HTTPSServer } from 'node:https';
import type { Socket } from 'node:net';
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
  HttpRouteMethod,
  HttpTimeoutOptions,
  MinahasaConfig,
  NotFoundHandler,
  RequestHandler,
  RequestShape,
  ServeDirOptions,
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
  hosts: string[];
  status: 'running' | 'stopped';
}[];

type StandaloneOptions = MinahasaConfig & ApplicationOptions;
type ManagedOptions = MinahasaConfig & { openapi?: never; asyncapi?: never };

const optionKeys = Object.keys({
  port: true,
  host: true,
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

function isApplicationManager(value: object): value is IApplicationManager {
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
  protected readonly config: MinahasaConfig &
    Required<{
      host: string;
      port: number;
      trustProxy: boolean | TrustProxy;
      maxBodyBytes: number;
      http?: Partial<HttpTimeoutOptions>;
    }>;
  private server: HTTPServer | HTTPSServer | null = null;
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
    if (isApplicationManager(optionsOrManager)) {
      if (arguments.length > 1)
        throw new TypeError('Pass server options before the application manager.');
      options = {};
      manager = optionsOrManager;
    } else {
      options = optionsOrManager;
      if (
        arguments.length > 1 &&
        (!manager || typeof manager !== 'object' || !isApplicationManager(manager))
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
      ...(options.onRequestEnd === undefined ? {} : { onRequestEnd: options.onRequestEnd }),
      ...(options.readinessCheck === undefined ? {} : { readinessCheck: options.readinessCheck }),
      ...(options.readinessTimeout === undefined
        ? {}
        : { readinessTimeout: options.readinessTimeout }),
    };

    const hasCert = this.config.http.cert !== undefined;
    const hasKey = this.config.http.key !== undefined;

    if (hasCert !== hasKey)
      throw new MinahasaError('Both "cert" and "key" must be provided to enable HTTPS.');

    this.isSecure = hasCert && hasKey;
    this.listeningPort = this.config.port;
    this.listeningHost = this.config.host;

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

  get hosts(): HostList {
    const port = this.boundPort;
    return this.applicationManager.list().flatMap((application) => {
      const host = application.hostMetadata;
      if (!host || host.hosts.includes('*')) return [];
      const protocol = this.isSecure ? 'https' : 'http';

      return [
        {
          id: host.id,
          hosts: host.hosts.map((alias) =>
            host.isDefault ? `${protocol}://${alias}:${port}` : `${protocol}://${alias}`,
          ),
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
      // Keep synchronous replacement for HTTP-only applications.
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
    // Preparation can throw before the activation race starts.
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

  private async startServer(): Promise<HTTPServer | HTTPSServer> {
    await this.startRealtime(this.applicationManager);
    if (this.draining) throw new MinahasaError('Application is shutting down.');

    const { cert, key, ca, ...httpOptions } = this.config.http;
    const { connectionsCheckingInterval, headersTimeout, requestTimeout } = httpOptions;
    const defaultCheckInterval = 30_000;
    const timeoutCheckInterval = Math.min(
      defaultCheckInterval,
      headersTimeout || defaultCheckInterval,
      requestTimeout || defaultCheckInterval,
    );
    const serverOptions = {
      ...httpOptions,
      connectionsCheckingInterval: connectionsCheckingInterval ?? timeoutCheckInterval,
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
            ...(cert === undefined ? {} : { cert }),
            ...(key === undefined ? {} : { key }),
            ...(ca === undefined ? {} : { ca }),
          },
          requestListener,
        )
      : new (useObserver ? ObservedServer : HTTPServer)(serverOptions, requestListener);
    server.on('upgrade', (req, _socket, head) => {
      // A caller that registers its own listener continues to own upgrades.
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
      // A direct Node server.close() must release the application resources too.
      if (!this.pendingClose) void this.close().catch(this.reportRealtimeError);
    });

    return new Promise<HTTPServer | HTTPSServer>((resolve, reject) => {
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
      const activeServer = this.server;
      if (!activeServer) return;
      await new Promise<void>((resolve, reject) => {
        activeServer.close((err) => {
          if (err) reject(err);
          else {
            console.log(`${this.isSecure ? 'HTTPS' : 'HTTP'} Server closed.`);

            resolve();
          }
        });
      });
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
          // Destroyed sockets still have to finish closing before the listener can be reused.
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

  private async dispatchWebSocket(request: IncomingMessage, head: Buffer): Promise<void> {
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
      // This response is detached from Node's normal HTTP server finish handler.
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
      await this.dispatchRequest(request, response, true);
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
