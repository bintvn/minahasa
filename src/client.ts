import http from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import readline from 'node:readline';
import { enhanceRequest, enhanceResponse, PayloadTooLargeError } from './http.js';
import type { OpenapiDocument } from './openapi-types.js';
import { InternalRouteError } from './route-contract.js';
import { BOLD, CYAN, DIM, RED, RESET, WHITE } from './utils/colors.js';
import { getSelfVersion } from './utils/package-info.js';
import { VirtualHost } from './vhost.js';
import type {
  CloseOptions,
  CloseResult,
  MinahasaOptions,
  NotFoundHandler,
  VHostOptions,
} from './types.js';

const minahasaDefaultOptions: Required<MinahasaOptions> = {
  host: 'localhost',
  port: 3000,
  trustProxy: false,
  xPoweredBy: 'MinahasaJS',
};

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

      if (matches) {
        this.vhosts.splice(i, 1);
      }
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
      if (matchType === 'exact') {
        return vhost;
      }
      if (matchType === 'wildcard' && !wildcardMatch) {
        wildcardMatch = vhost;
      }
      if (matchType === 'catchall' && !catchAllMatch) {
        catchAllMatch = vhost;
      }
      if (vhost.isDefault && !defaultMatch) {
        defaultMatch = vhost;
      }
    }

    return wildcardMatch ?? catchAllMatch ?? defaultMatch;
  }
}

class Minahasa {
  public readonly vhost: VHostManager;

  protected readonly config: Required<MinahasaOptions>;
  private server: Server | null = null;
  private pendingListen: Promise<Server> | null = null;
  private pendingClose: Promise<CloseResult> | null = null;
  private readonly sockets = new Set<Socket>();

  constructor(options: MinahasaOptions = {}) {
    this.config = {
      host: options.host ?? minahasaDefaultOptions.host,
      port: options.port ?? minahasaDefaultOptions.port,
      trustProxy: options.trustProxy ?? minahasaDefaultOptions.trustProxy,
      xPoweredBy: options.xPoweredBy ?? minahasaDefaultOptions.xPoweredBy,
    };

    const defaultHosts = [this.config.host, 'localhost', '127.0.0.1']
      .map((h) => h.trim().toLowerCase())
      .filter((h) => h && h !== '0.0.0.0' && h !== '::');

    this.vhost = new VHostManager(this.config.xPoweredBy, defaultHosts);
  }

  get listening(): boolean {
    return this.server?.listening ?? false;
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

    for (const host of this.vhost.list()) {
      if (host.isRunning) host.prepareOpenapi();
    }

    const server = http.createServer((req, res) => {
      // Reap active keep-alive sockets as they become idle during drain.
      const closeIdleAfterDrain = () => {
        if (this.pendingClose && res.writableFinished) server.closeIdleConnections();
      };
      res.once('finish', closeIdleAfterDrain);
      req.once('end', closeIdleAfterDrain);
      void this.dispatchRequest(req, res);
    });
    server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.once('close', () => this.sockets.delete(socket));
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
    ) {
      throw new RangeError('Close timeout must be an integer between 0 and 2147483647 ms.');
    }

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
    const response = enhanceResponse(rawRes);

    if (this.config.xPoweredBy) {
      response.setHeader('X-Powered-By', this.config.xPoweredBy);
    }

    try {
      const request = enhanceRequest(rawReq, this.config.trustProxy);
      const matchedVHost = this.vhost.resolve(request.host);
      if (!matchedVHost) {
        response.status(404).json({
          error: 'Virtual Host Not Found',
          host: request.host || '(empty)',
        });

        return;
      }

      await matchedVHost.handle(request, response);
    } catch (error) {
      if (response.writableEnded || response.destroyed) return;
      if (response.headersSent) {
        response.destroy();
        return;
      }

      if (error instanceof PayloadTooLargeError) {
        response.status(413).json({ error: error.message, location: 'body', issues: [] });
        return;
      }
      if (error instanceof InternalRouteError) {
        response.removeHeader('Content-Length');
        response.setHeader('Content-Type', 'application/json; charset=utf-8');
        response.status(500).json({ error: 'Internal Server Error' });
        return;
      }

      const message = error instanceof Error ? error.message : 'Internal Server Error';
      response.status(500).json({
        error: 'Internal Server Error',
        message,
      });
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
