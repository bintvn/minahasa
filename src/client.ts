import { randomUUID } from 'node:crypto';
import { Server } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import readline from 'node:readline';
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
import { BOLD, CYAN, DIM, RED, RESET, WHITE } from './utils/colors.js';
import { getSelfVersion } from './utils/package-info.js';
import { VirtualHost } from './vhost.js';
import type {
  CloseOptions,
  CloseResult,
  MinahasaOptions,
  NotFoundHandler,
  RequestHandler,
  VHostOptions,
} from './types.js';

const minahasaDefaultOptions = {
  host: 'localhost',
  port: 3000,
  trustProxy: false,
  xPoweredBy: 'MinahasaJS',
  maxBodyBytes: 1024 * 1024,
  http: {},
} satisfies MinahasaOptions;

type MinahasaConfig = MinahasaOptions &
  Required<Pick<MinahasaOptions, keyof typeof minahasaDefaultOptions>>;

class VHostManager {
  private readonly vhosts: VirtualHost[] = [];
  private readonly defaultXPoweredBy: string | false;
  private readonly defaultHosts: string[];
  private readonly getFallbackNotFoundHandler: () => NotFoundHandler | null;

  constructor(
    defaultXPoweredBy: string | false = 'MinahasaJS',
    defaultHosts: string[] = ['localhost', '127.0.0.1'],
    getFallbackNotFoundHandler: () => NotFoundHandler | null = () => null,
  ) {
    this.defaultXPoweredBy = defaultXPoweredBy;
    this.defaultHosts = defaultHosts;
    this.getFallbackNotFoundHandler = getFallbackNotFoundHandler;
  }

  public create(options: VHostOptions): VirtualHost {
    const vhost = new VirtualHost(
      options,
      this.defaultXPoweredBy,
      this.defaultHosts,
      this.getFallbackNotFoundHandler,
    );

    this.vhosts.push(vhost);

    return vhost;
  }

  public get(hostname: string): VirtualHost | undefined {
    return this.resolve(hostname);
  }

  public delete(vhostOrHost: VirtualHost | string): boolean {
    const before = this.vhosts.length;

    for (let i = this.vhosts.length - 1; i >= 0; i--) {
      const current = this.vhosts[i];

      if (!current) continue;

      const matches =
        typeof vhostOrHost === 'string'
          ? current.hosts.includes(vhostOrHost.toLowerCase())
          : current === vhostOrHost;

      if (matches) this.vhosts.splice(i, 1);
    }

    return this.vhosts.length !== before;
  }

  public list(): readonly VirtualHost[] {
    return this.vhosts;
  }

  public resolve(hostname: string): VirtualHost | undefined {
    let wildcardMatch: VirtualHost | undefined;
    let catchAllMatch: VirtualHost | undefined;
    let defaultMatch: VirtualHost | undefined;

    for (const vhost of this.vhosts) {
      const matchType = vhost.matchesHost(hostname);

      if (matchType === 'exact') return vhost;
      if (matchType === 'wildcard' && !wildcardMatch) wildcardMatch = vhost;
      if (matchType === 'catchall' && !catchAllMatch) catchAllMatch = vhost;
      if (vhost.isDefault && !defaultMatch) defaultMatch = vhost;
    }

    return wildcardMatch ?? catchAllMatch ?? defaultMatch;
  }
}

class Minahasa {
  public readonly vhost: VHostManager;

  protected readonly config: MinahasaConfig;
  private server: Server | null = null;
  private pendingListen: Promise<Server> | null = null;
  private pendingClose: Promise<CloseResult> | null = null;
  private readonly sockets = new Set<Socket>();
  private draining = false;

  constructor(options: MinahasaOptions = {}) {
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

    validateBodyLimit(this.config.maxBodyBytes);

    const timeout = this.config.readinessTimeout;

    if (
      timeout !== undefined &&
      (!Number.isInteger(timeout) || timeout < 1 || timeout > 2 ** 31 - 1)
    )
      throw new RangeError('readinessTimeout must be an integer from 1 to 2147483647 milliseconds');

    const defaultHosts = [this.config.host, 'localhost', '127.0.0.1']
      .map((h) => h.trim().toLowerCase())
      .filter((h) => h && h !== '0.0.0.0' && h !== '::');

    this.vhost = new VHostManager(this.config.xPoweredBy, defaultHosts);
  }

  get listening(): boolean {
    return this.server?.listening ?? false;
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
    if (this.draining || !server?.listening) return false;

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

      return ready === true && !this.draining && this.server === server && server.listening;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /** @internal */
  public generateOpenapiDocuments(): { host: VirtualHost; document: OpenapiDocument }[] {
    return this.vhost.list().flatMap((host) => {
      if (!host.isRunning) return [];

      const document = host.generateOpenapiDocument();

      return document === undefined ? [] : [{ host, document }];
    });
  }

  public async listen(listenOptions?: { printBanner: boolean }): Promise<Server> {
    if (this.pendingClose) await this.pendingClose;
    if (this.pendingListen) return this.pendingListen;
    if (this.server) return this.server;

    this.draining = false;

    for (const host of this.vhost.list()) {
      if (host.isRunning) host.prepareOpenapi();
    }

    const { connectionsCheckingInterval, headersTimeout, requestTimeout } = this.config.http;
    const defaultCheckInterval = 30_000;
    const timeoutCheckInterval = Math.min(
      defaultCheckInterval,
      headersTimeout || defaultCheckInterval,
      requestTimeout || defaultCheckInterval,
    );
    const HttpServer = this.config.onRequestEnd ? ObservedServer : Server;
    const server = new HttpServer(
      {
        ...this.config.http,
        connectionsCheckingInterval: connectionsCheckingInterval ?? timeoutCheckInterval,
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
    server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.once('close', () => this.sockets.delete(socket));
    });
    server.once('close', () => {
      if (this.server === server) this.server = null;
    });

    this.pendingListen = new Promise<Server>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.config.port, this.config.host, () => {
        server.off('error', reject);
        resolve(server);
      });
    });

    try {
      this.server = await this.pendingListen;
    } finally {
      this.pendingListen = null;
    }

    if (listenOptions?.printBanner ?? true) {
      const address = server.address();
      const port = address && typeof address !== 'string' ? address.port : this.config.port;

      this.printBanner(this.config.host, port);
    }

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
    let forced = false;

    try {
      await new Promise<void>((resolve, reject) => {
        activeServer.close((err) => {
          if (err) reject(err);
          else resolve();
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

  private async dispatchRequest(rawReq: IncomingMessage, rawRes: ServerResponse): Promise<void> {
    const id = randomUUID();
    const response = enhanceResponse(rawRes);
    response.setHeader('X-Request-Id', id);
    const hook = this.config.onRequestEnd;
    const observation = hook && observeRequest(rawReq, rawRes, id, hook);

    if (this.config.xPoweredBy) {
      response.setHeader('X-Powered-By', this.config.xPoweredBy);
    }

    try {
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

      const matchedVHost = this.vhost.resolve(request.host);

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

      await matchedVHost.handle(request, response);
    } catch (error) {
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

  private printBanner(host = '0.0.0.0', port: number): void {
    if (process.stdout.isTTY) {
      readline.cursorTo(process.stdout, 0, 0);
      readline.clearScreenDown(process.stdout);
    }

    const isTTY = Boolean(process.stdout.isTTY);
    const red = isTTY ? RED : '';
    const bold = isTTY ? BOLD : '';
    const dim = isTTY ? DIM : '';
    const white = isTTY ? WHITE : '';
    const cyan = isTTY ? CYAN : '';
    const reset = isTTY ? RESET : '';
    const version = getSelfVersion();
    const urlHost = host.includes(':') ? `[${host}]` : host;
    const lines = [
      `${red}    █    ${reset}   ${bold}${white}MinahasaJS${reset} ${dim}v${version}${reset}`,
      `${red}   ███   ${reset}   ${dim}Zero-dependency HTTP Server${reset}`,
      `${red}▄▄█████▄▄${reset}`,
      `${red}▀▀█████▀▀${reset}   ${cyan}➜${reset}  Local:   ${bold}http://${urlHost}:${port}${reset}`,
      `${red}   ███   ${reset}   ${cyan}➜${reset}  Runtime: Node.js ${process.version}`,
      `${red}    █    ${reset}`,
    ];

    console.log(`\n${lines.join('\n')}\n`);
  }
}

export { minahasaDefaultOptions, Minahasa, VHostManager, type MinahasaOptions };
export default Minahasa;
