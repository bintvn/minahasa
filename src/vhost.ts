import { Router } from './router.js';
import type {
  ErrorHandler,
  MinahasaRequest,
  MinahasaResponse,
  NotFoundHandler,
  RequestHandler,
  VHostOptions,
} from './types.js';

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
  public readonly hosts: string[];
  public readonly isDefault: boolean;
  public readonly xPoweredBy: string | false;
  public readonly router: VirtualHostRouterManager;

  private _running: boolean;
  private readonly layers: PipelineLayer[] = [];
  private errorHandler: ErrorHandler | null = null;
  private notFoundHandler: NotFoundHandler | null = null;
  private readonly getFallbackNotFoundHandler: () => NotFoundHandler | null;

  constructor(
    options: VHostOptions,
    defaultXPoweredBy: string | false = 'MinahasaJS',
    defaultHosts: string[] = ['localhost', '127.0.0.1'],
    getFallbackNotFoundHandler: () => NotFoundHandler | null = () => null,
  ) {
    const rawHosts =
      options.host === undefined ? [] : Array.isArray(options.host) ? options.host : [options.host];

    this.isDefault = options.default ?? false;

    const combinedHosts = this.isDefault ? [...defaultHosts, ...rawHosts] : rawHosts;
    this.hosts = Array.from(
      new Set(combinedHosts.map((h) => h.trim().toLowerCase()).filter(Boolean)),
    );
    this.xPoweredBy = options.xPoweredBy !== undefined ? options.xPoweredBy : defaultXPoweredBy;
    this._running = options.autoStart ?? true;
    this.getFallbackNotFoundHandler = getFallbackNotFoundHandler;

    this.router = new VirtualHostRouterManager({
      onAdd: (router, prefix) => {
        this.layers.push({
          kind: 'mounted',
          entry: { router, prefix, enabled: true },
        });
      },
      onDelete: (target) => {
        const before = this.layers.length;
        for (let i = this.layers.length - 1; i >= 0; i--) {
          const layer = this.layers[i];
          if (layer?.kind === 'mounted' && layer.entry.router === target) {
            this.layers.splice(i, 1);
          }
        }
        return this.layers.length !== before;
      },
      onSetEnabled: (target, enabled) => {
        let updated = false;
        for (const layer of this.layers) {
          if (layer.kind === 'mounted' && layer.entry.router === target) {
            layer.entry.enabled = enabled;
            updated = true;
          }
        }
        return updated;
      },
    });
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

  public use(handler: RequestHandler, ...moreHandlers: RequestHandler[]): this;
  public use(path: string, handler: RequestHandler, ...moreHandlers: RequestHandler[]): this;
  public use(pathOrHandler: string | RequestHandler, ...rest: RequestHandler[]): this {
    const directRouter = this.getOrCreateTailDirectRouter();
    if (typeof pathOrHandler === 'string') {
      const [firstHandler, ...moreHandlers] = rest;
      if (firstHandler) {
        directRouter.use(pathOrHandler, firstHandler, ...moreHandlers);
      }
    } else {
      directRouter.use(pathOrHandler, ...rest);
    }
    return this;
  }

  public get(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateTailDirectRouter().get(path, ...handlers);
    return this;
  }

  public post(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateTailDirectRouter().post(path, ...handlers);
    return this;
  }

  public put(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateTailDirectRouter().put(path, ...handlers);
    return this;
  }

  public patch(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateTailDirectRouter().patch(path, ...handlers);
    return this;
  }

  public delete(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateTailDirectRouter().delete(path, ...handlers);
    return this;
  }

  public options(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateTailDirectRouter().options(path, ...handlers);
    return this;
  }

  public head(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateTailDirectRouter().head(path, ...handlers);
    return this;
  }

  public all(path: string, ...handlers: RequestHandler[]): this {
    this.getOrCreateTailDirectRouter().all(path, ...handlers);
    return this;
  }

  public matchesHost(hostname: string): 'exact' | 'wildcard' | 'catchall' | null {
    const target = hostname.toLowerCase();
    let best: 'exact' | 'wildcard' | 'catchall' | null = null;

    for (const pattern of this.hosts) {
      if (pattern === target) {
        return 'exact';
      }
      if (pattern === '*') {
        best ??= 'catchall';
      } else if (pattern.startsWith('*.')) {
        const suffix = pattern.slice(1);
        if (target.endsWith(suffix) && target.length > suffix.length) {
          best = 'wildcard';
        }
      }
    }

    return best;
  }

  public async handle(request: MinahasaRequest, response: MinahasaResponse): Promise<void> {
    request.isDefaultHost = this.isDefault;

    if (this.xPoweredBy) {
      response.setHeader('X-Powered-By', this.xPoweredBy);
    } else {
      response.removeHeader('X-Powered-By');
    }

    if (!this._running) {
      response.status(503).json({
        error: 'Service Unavailable',
        message: `Virtual host "${request.host}" is currently stopped.`,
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
          const disabledHandler = layer.entry.router.getDisabledHandler();
          if (disabledHandler) {
            await disabledHandler(request, response, async () => {});
            if (response.writableEnded) return;
          }

          response.status(503).json({
            error: 'Service Unavailable',
            message: 'Router is currently disabled.',
          });
          return;
        }
      }

      if (!response.writableEnded) {
        const handler = this.notFoundHandler ?? this.getFallbackNotFoundHandler();

        if (handler) {
          await handler(request, response, async () => {});
          if (response.writableEnded) return;
        }

        response.status(404).json({
          error: 'Not Found',
          path: request.path,
          host: request.host,
        });
      }
    } catch (error) {
      if (response.writableEnded) return;

      if (this.errorHandler) {
        await this.errorHandler(error, request, response, async (nextError?: unknown) => {
          if (nextError !== undefined) {
            throw nextError;
          }
        });
        if (response.writableEnded) return;
      }

      throw error;
    }
  }

  private getOrCreateTailDirectRouter(): Router {
    const lastLayer = this.layers[this.layers.length - 1];
    if (lastLayer && lastLayer.kind === 'direct') {
      return lastLayer.router;
    }
    const router = new Router();
    this.layers.push({ kind: 'direct', router });
    return router;
  }
}

export { VirtualHost, VirtualHostRouterManager };
