import http from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import readline from 'node:readline';
import { enhanceRequest, enhanceResponse } from './http.js';
import { Router } from './router.js';
import { BOLD, CYAN, DIM, RED, RESET, WHITE } from './utils/colors.js';
import { getSelfVersion } from './utils/package-info.js';
import { VirtualHost } from './vhost.js';
import type {
  ErrorHandler,
  MinahasaOptions,
  NotFoundHandler,
  RequestHandler,
  VHostOptions,
} from './types.js';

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
  private _initialized: boolean = false;
  private server: Server | null = null;
  private defaultVHost: VirtualHost | null = null;
  private readonly globalRouter: Router = new Router();
  private globalErrorHandler: ErrorHandler | null = null;
  private globalNotFoundHandler: NotFoundHandler | null = null;

  constructor(options: MinahasaOptions = {}) {
    this.config = {
      host: options.host ?? '0.0.0.0',
      port: options.port ?? 3000,
      trustProxy: options.trustProxy ?? false,
      xPoweredBy: options.xPoweredBy ?? 'MinahasaJS',
    };

    const defaultHosts = [this.config.host, 'localhost', '127.0.0.1']
      .map((h) => h.trim().toLowerCase())
      .filter((h) => h && h !== '0.0.0.0' && h !== '::');

    this.vhost = new VHostManager(
      this.config.xPoweredBy,
      defaultHosts,
      () => this.globalNotFoundHandler,
    );
  }

  get router() {
    return this.getOrCreateDefaultVHost().router;
  }

  public use(handler: RequestHandler, ...moreHandlers: RequestHandler[]): this;
  public use(path: string, handler: RequestHandler, ...moreHandlers: RequestHandler[]): this;
  public use(pathOrHandler: string | RequestHandler, ...rest: RequestHandler[]): this {
    if (typeof pathOrHandler === 'string') {
      const [firstHandler, ...moreHandlers] = rest;
      if (firstHandler) {
        this.globalRouter.use(pathOrHandler, firstHandler, ...moreHandlers);
      }
    } else {
      this.globalRouter.use(pathOrHandler, ...rest);
    }
    return this;
  }

  public onError(handler: ErrorHandler): this {
    this.globalErrorHandler = handler;
    return this;
  }

  public onNotFound(handler: NotFoundHandler): this {
    this.globalNotFoundHandler = handler;
    return this;
  }

  public get(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateDefaultVHost().get(path, ...handlers);
    return this;
  }

  public post(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateDefaultVHost().post(path, ...handlers);
    return this;
  }

  public put(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateDefaultVHost().put(path, ...handlers);
    return this;
  }

  public patch(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateDefaultVHost().patch(path, ...handlers);
    return this;
  }

  public delete(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateDefaultVHost().delete(path, ...handlers);
    return this;
  }

  public options(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateDefaultVHost().options(path, ...handlers);
    return this;
  }

  public head(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateDefaultVHost().head(path, ...handlers);
    return this;
  }

  public all(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateDefaultVHost().all(path, ...handlers);
    return this;
  }

  private getOrCreateDefaultVHost(): VirtualHost {
    if (!this.defaultVHost) {
      const existingDefault = this.vhost.list().find((v) => v.isDefault);
      this.defaultVHost =
        existingDefault ??
        this.vhost.create({
          default: true,
        });
    }

    return this.defaultVHost;
  }

  get initialized(): boolean {
    return this._initialized;
  }

  public async initialize(): Promise<void> {
    if (this._initialized) return;

    if (process.stdout.isTTY) {
      readline.cursorTo(process.stdout, 0, 0);
      readline.clearScreenDown(process.stdout);
    }

    this.printBanner(this.config.host, this.config.port);
    this._initialized = true;
  }

  public async listen(callback?: () => void): Promise<Server> {
    await this.initialize();

    if (this.server) {
      return this.server;
    }

    const server = http.createServer((req, res) => {
      void this.dispatchRequest(req, res);
    });

    this.server = server;

    return new Promise((resolve) => {
      server.listen(this.config.port, this.config.host, () => {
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
    request.isDefaultHost = matchedVHost?.isDefault ?? false;

    try {
      const handledGlobally = await this.globalRouter.handle(request, response);
      if (handledGlobally || response.writableEnded) {
        return;
      }

      if (!matchedVHost) {
        if (this.globalNotFoundHandler) {
          await this.globalNotFoundHandler(request, response, async () => {});
          if (response.writableEnded) return;
        }

        response.status(404).json({
          error: 'Virtual Host Not Found',
          host: request.host || '(empty)',
        });

        return;
      }

      await matchedVHost.handle(request, response);
    } catch (error) {
      if (response.writableEnded) return;

      if (this.globalErrorHandler) {
        await this.globalErrorHandler(error, request, response, async () => {});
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

export { Minahasa, VHostManager, type MinahasaOptions };
export default Minahasa;
