import http from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import readline from 'node:readline';
import { enhanceRequest, enhanceResponse, PayloadTooLargeError } from './http.js';
import type { OpenapiDocument } from './openapi-types.js';
import { InternalRouteError } from './route-contract.js';
import { BOLD, CYAN, DIM, RED, RESET, WHITE } from './utils/colors.js';
import { getSelfVersion } from './utils/package-info.js';
import { VirtualHost } from './vhost.js';
import type { MinahasaOptions, NotFoundHandler, VHostOptions } from './types.js';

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
  private _listening: boolean = false;
  private server: Server | null = null;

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
    return this._listening;
  }

  /** @internal */
  public generateOpenapiDocuments(): { host: VirtualHost; document: OpenapiDocument }[] {
    return this.vhost.list().flatMap((host) => {
      if (!host.isRunning) return [];
      const document = host.generateOpenapiDocument();
      return document === undefined ? [] : [{ host, document }];
    });
  }

  public listen(): Promise<Server>;
  public listen(callback: () => void): Promise<Server>;
  public listen(port: number, callback?: () => void): Promise<Server>;
  public listen(host: string, callback?: () => void): Promise<Server>;
  public listen(host: string, port: number, callback?: () => void): Promise<Server>;
  public async listen(
    hostOrPortOrCallback?: string | number | (() => void),
    portOrCallback?: number | (() => void),
    callback?: () => void,
  ): Promise<Server> {
    let host = this.config.host;
    let port = this.config.port;
    let cb = callback;

    if (typeof hostOrPortOrCallback === 'function') {
      cb = hostOrPortOrCallback;
    } else if (typeof hostOrPortOrCallback === 'number') {
      port = hostOrPortOrCallback;
      if (typeof portOrCallback === 'function') {
        cb = portOrCallback;
      }
    } else if (typeof hostOrPortOrCallback === 'string') {
      host = hostOrPortOrCallback;
      if (typeof portOrCallback === 'number') {
        port = portOrCallback;
      } else if (typeof portOrCallback === 'function') {
        cb = portOrCallback;
      }
    }

    if (this.server) {
      return this.server;
    }

    if (this.server && this._listening) return this.server;

    if (process.stdout.isTTY) {
      readline.cursorTo(process.stdout, 0, 0);
      readline.clearScreenDown(process.stdout);
    }

    for (const host of this.vhost.list()) {
      if (host.isRunning) host.prepareOpenapi();
    }

    const server = http.createServer((req, res) => {
      void this.dispatchRequest(req, res);
    });

    this.server = server;

    return new Promise((resolve, reject) => {
      const onError = (error: Error) => {
        if (this.server === server) this.server = null;
        reject(error);
      };

      server.once('error', onError);

      server.listen(port, host, () => {
        server.off('error', onError);

        this.printBanner(host, port);
        this._listening = true;

        callback?.();
        resolve(server);
      });
    });
  }

  public async close(): Promise<void> {
    if (!this.server) return;
    const activeServer = this.server;
    this.server = null;

    await new Promise<void>((resolve, reject) => {
      activeServer.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  private async dispatchRequest(rawReq: IncomingMessage, rawRes: ServerResponse): Promise<void> {
    const request = enhanceRequest(rawReq, this.config.trustProxy);
    const response = enhanceResponse(rawRes);

    if (this.config.xPoweredBy) {
      response.setHeader('X-Powered-By', this.config.xPoweredBy);
    }

    const matchedVHost = this.vhost.resolve(request.host);

    try {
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
    const isTTY = Boolean(process.stdout.isTTY);
    const red = isTTY ? RED : '';
    const bold = isTTY ? BOLD : '';
    const dim = isTTY ? DIM : '';
    const white = isTTY ? WHITE : '';
    const cyan = isTTY ? CYAN : '';
    const reset = isTTY ? RESET : '';
    const version = getSelfVersion();
    const lines = [
      `${red}    █    ${reset}   ${bold}${white}Minahasa${reset} ${dim}v${version}${reset}`,
      `${red}   ███   ${reset}   ${dim}Zero-dependency HTTP Server${reset}`,
      `${red}▄▄█████▄▄${reset}`,
      `${red}▀▀█████▀▀${reset}   ${cyan}➜${reset}  Local:   ${bold}http://${host}:${port}${reset}`,
      `${red}   ███   ${reset}   ${cyan}➜${reset}  Runtime: Node.js ${process.version}`,
      `${red}    █    ${reset}`,
    ];

    console.log(`\n${lines.join('\n')}\n`);
  }
}

export { minahasaDefaultOptions, Minahasa, VHostManager, type MinahasaOptions };
export default Minahasa;
