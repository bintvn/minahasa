import { randomUUID } from 'node:crypto';
import { Application, type HostMetadata } from './application.js';
import type { NotFoundHandler, VHostOptions } from './types.js';

class VirtualHost extends Application {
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
  private readonly fallbackNotFoundHandler: () => NotFoundHandler | null;

  constructor(
    options: VHostOptions,
    getFallbackNotFoundHandler: () => NotFoundHandler | null = () => null,
  ) {
    super(options);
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
    this.fallbackNotFoundHandler = getFallbackNotFoundHandler;
    this._id = randomUUID();
    if (!(options.autoStart ?? true)) this.setRunning(false);
  }

  get id(): string {
    return this._id;
  }

  public setId(id: string) {
    this._id = id;
  }

  public start(): this {
    this.setRunning(true);
    return this;
  }

  public stop(): this {
    this.setRunning(false);
    return this;
  }

  protected override getHostMetadata(): HostMetadata {
    return this;
  }

  protected override getFallbackNotFoundHandler(): NotFoundHandler | null {
    return this.fallbackNotFoundHandler();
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
}

export { VirtualHost };
export { VirtualHostRouterManager } from './application.js';
