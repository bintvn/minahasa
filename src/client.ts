import { randomUUID } from 'node:crypto';
import { Server, ServerResponse, type IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import { FileNotFoundError } from './file-response.js';
import {
  enhanceRequest,
  enhanceResponse,
  isRequestBodyError,
  setBodyLimit,
  validateBodyLimit,
} from './http.js';
import type { OpenapiDocument } from './openapi-types.js';
import { observeRequest, ObservedServer } from './request-observation.js';
import { VirtualHost } from './vhost.js';
import type {
  CloseOptions,
  CloseResult,
  HttpTimeoutOptions,
  MinahasaConfig,
  RequestHandler,
  TrustProxy,
} from './types.js';
import type { VHostManager } from './vhost-manager.js';
import { isWebSocketUpgrade, setWebSocketHead } from './websocket-upgrade.js';
import { MinahasaError } from './errors.js';

const minahasaDefaultOptions = {
  host: 'localhost',
  port: 3000,
  trustProxy: false,
  xPoweredBy: 'Minahasa.js',
  maxBodyBytes: 1024 * 1024,
  http: {},
} satisfies MinahasaConfig;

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

class Minahasa {
  private vhostManager: VHostManager;
  protected readonly config: MinahasaConfig &
    Required<{
      host: string;
      port: number;
      trustProxy: boolean | TrustProxy;
      maxBodyBytes: number;
      http?: Partial<HttpTimeoutOptions>;
    }>;
  private server: Server | null = null;
  private pendingListen: Promise<Server> | null = null;
  private pendingClose: Promise<CloseResult> | null = null;
  private shutdownPromise: Promise<void> | null = null;
  private shuttingDown = false;
  private readonly sockets = new Set<Socket>();
  private readonly webSockets = new Set<Socket>();
  private readonly activeHandlers = new Map<VirtualHost, Set<Promise<void>>>();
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

  constructor(options: MinahasaConfig, vHostManager: VHostManager) {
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

    this.listeningPort = this.config.port;
    this.listeningHost = this.config.host;

    validateBodyLimit(this.config.maxBodyBytes);

    const timeout = this.config.readinessTimeout;

    if (
      timeout !== undefined &&
      (!Number.isInteger(timeout) || timeout < 1 || timeout > 2 ** 31 - 1)
    )
      throw new RangeError('readinessTimeout must be an integer from 1 to 2147483647 milliseconds');

    this.vhostManager = vHostManager;
  }

  get listening(): boolean {
    return this.server?.listening ?? false;
  }

  private get boundPort(): number {
    const address = this.server?.address();
    return typeof address === 'object' && address !== null ? address.port : this.listeningPort;
  }

  get hosts(): HostList {
    const port = this.boundPort;
    return this.vhostManager
      .list()
      .filter((vhost) => !vhost.hosts.includes('*'))
      .map((vhost) => ({
        id: vhost.id,
        hosts: vhost.hosts.map((host) =>
          vhost.isDefault ? `http://${host}:${port}` : `http://${host}`,
        ),
        status: vhost.isRunning ? 'running' : 'stopped',
      }));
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

  /** @internal */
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

  /** @internal */
  public async waitForHandlers(hosts = [...this.activeHandlers.keys()]): Promise<void> {
    await Promise.allSettled(hosts.flatMap((host) => [...(this.activeHandlers.get(host) ?? [])]));
  }

  public beginDrain(): void {
    this.draining = true;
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

  /** @internal */
  public generateOpenapiDocuments(): { host: VirtualHost; document: OpenapiDocument }[] {
    return this.vhostManager.list().flatMap((host) => {
      if (!host.isRunning) return [];

      const document = host.generateOpenapiDocument();

      return document === undefined ? [] : [{ host, document }];
    });
  }

  /** @internal */
  public prepareVirtualHosts(manager: VHostManager): void {
    let defaultVhost: VirtualHost | undefined;

    for (const host of manager.list()) {
      if (host.isRunning) host.prepareOpenapi();
      if (defaultVhost && host.isDefault)
        throw new MinahasaError(
          `Duplicate default host. ${defaultVhost.configuredHostname} is already registered as default host.`,
        );
      if (host.isDefault) defaultVhost = host;
    }

    if (!defaultVhost) throw new MinahasaError(`No default virtual host detected.`);
  }

  /** @internal */
  public replaceVirtualHosts(manager: VHostManager): VHostManager {
    this.prepareVirtualHosts(manager);
    const previous = this.vhostManager;
    this.vhostManager = manager;
    return previous;
  }

  /** @internal */
  public setReloading(reloading: boolean): void {
    this.reloading = reloading;
    if (reloading) this.disconnectWebSockets();
  }

  public async listen(): Promise<Server> {
    if (this.pendingClose) await this.pendingClose;
    if (this.shuttingDown) throw new MinahasaError('Cannot listen while shutdown is in progress.');
    if (this.pendingListen) return this.pendingListen;
    if (this.server) return this.server;

    this.draining = false;
    this.shutdownPromise = null;
    if (this._listeners.shutdown.size > 0) this.enableShutdownSignals();
    this.prepareVirtualHosts(this.vhostManager);

    const { connectionsCheckingInterval, headersTimeout, requestTimeout } = this.config.http;
    const defaultCheckInterval = 30_000;
    const timeoutCheckInterval = Math.min(
      defaultCheckInterval,
      headersTimeout || defaultCheckInterval,
      requestTimeout || defaultCheckInterval,
    );
    const HttpServer = this.config.onRequestEnd ? ObservedServer : Server;
    const server: Server = new HttpServer(
      {
        ...this.config.http,
        connectionsCheckingInterval: connectionsCheckingInterval ?? timeoutCheckInterval,
        shouldUpgradeCallback: (request: IncomingMessage) =>
          server.listenerCount('upgrade') > 1 || isWebSocketUpgrade(request),
      },
      (req, res) => {
        const closeIdleAfterDrain = () => {
          if (this.pendingClose && res.writableFinished) server.closeIdleConnections();
        };

        res.once('finish', closeIdleAfterDrain);
        req.once('end', closeIdleAfterDrain);

        void this.dispatchRequest(req, res);
      },
    );
    server.on('upgrade', (req, _socket, head) => {
      // A caller that registers its own listener continues to own upgrades.
      if (server.listenerCount('upgrade') === 1) void this.dispatchWebSocket(req, head);
    });
    server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.once('close', () => this.sockets.delete(socket));
    });
    server.once('close', () => {
      if (this.server === server) this.server = null;
    });

    this.pendingListen = new Promise<Server>((resolve, reject) => {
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

    try {
      this.server = await this.pendingListen;
    } finally {
      this.pendingListen = null;
    }

    await this.emit('ready', this.boundPort);

    return server;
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
    if (this.pendingListen) {
      try {
        await this.pendingListen;
      } catch {
        return { forced: false };
      }
    }

    if (!this.server) return { forced: false };

    const activeServer = this.server;
    let timer: NodeJS.Timeout | undefined;
    let forced = this.disconnectWebSockets();

    try {
      await new Promise<void>((resolve, reject) => {
        activeServer.close((err) => {
          if (err) reject(err);
          else {
            console.log('HTTP Server closed.');

            resolve();
          }
        });

        if (timeout === undefined) return;

        timer = setTimeout(() => {
          for (const socket of this.sockets) {
            if (socket.destroyed) continue;
            forced = true;
            socket.destroy();
          }
        }, timeout);
      });
    } finally {
      clearTimeout(timer);
      this.server = null;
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
    response.on('error', () => socket.destroy());
    response.once('finish', () => {
      response.detachSocket(socket);
      if (response.statusCode !== 101) socket.destroySoon();
      // This response is detached from Node's normal HTTP server finish handler.
      queueMicrotask(() => {
        response.destroyed = true;
        response.emit('close');
      });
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
      if (!response.writableEnded && !response.destroyed) socket.destroy();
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

      const matchedVHost = this.vhostManager.resolve(request.host);

      if (!matchedVHost) {
        response.status(404).json({
          error: 'Virtual Host Not Found',
          host: request.host || '(empty)',
        });

        return;
      }

      if (observation) {
        observation.virtualHost = matchedVHost.configuredHostname ?? '(default)';
      }

      setBodyLimit(
        request,
        () => matchedVHost.findEndpoint(request.method ?? 'GET', request.path)?.maxBodyBytes,
      );

      const handler = matchedVHost.handle(
        request,
        response,
        upgrade ? rejectUnmatchedUpgrade : undefined,
      );
      const handlers = this.activeHandlers.get(matchedVHost) ?? new Set<Promise<void>>();
      this.activeHandlers.set(matchedVHost, handlers);
      handlers.add(handler);
      try {
        await handler;
      } finally {
        handlers.delete(handler);
        if (handlers.size === 0) this.activeHandlers.delete(matchedVHost);
      }
    } catch (error) {
      const isClientError = isRequestBodyError(error) || error instanceof FileNotFoundError;

      if (!isClientError && this._listeners.error.size > 0) {
        const normalizedError = error instanceof Error ? error : new Error(String(error));
        void this.emit('error', normalizedError).catch((listenerErr) => {
          console.error('Error in error listener:', listenerErr);
        });
      }

      if (response.writableEnded || response.destroyed) return;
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
  minahasaDefaultOptions,
  Minahasa,
  type MinahasaConfig,
  type MinahasaEventName,
  type MinahasaEventListener,
  type HostList,
};

export default Minahasa;
