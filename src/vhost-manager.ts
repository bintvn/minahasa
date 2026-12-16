import { randomInt } from 'node:crypto';
import type { NotFoundHandler, VHostOptions } from './types.js';
import { VirtualHost } from './vhost.js';
import { MinahasaError } from './errors.js';

export type VHostManagerOptions = {
  defaultXPoweredBy?: string | false;
  defaultHosts?: string[];
  getFallbackNotFoundHandler?: () => NotFoundHandler | null;
};

export class VHostManager {
  private readonly vhosts: VirtualHost[] = [];
  private readonly exactHosts = new Map<string, VirtualHost>();
  private readonly hostSubscriptions = new Map<VirtualHost, () => void>();
  private readonly getFallbackNotFoundHandler: () => NotFoundHandler | null;

  constructor(options: VHostManagerOptions = {}) {
    this.getFallbackNotFoundHandler = options.getFallbackNotFoundHandler ?? (() => null);
  }

  public add(vHost: VirtualHost) {
    vHost.setId(this.generateId());
    this.checkDuplicateId(vHost);
    this.vhosts.push(vHost);
    this.watchHosts(vHost);
  }

  public create(options: VHostOptions = {}): VirtualHost {
    const vhost = new VirtualHost(options, this.getFallbackNotFoundHandler);
    this.checkDuplicateId(vhost);
    this.vhosts.push(vhost);
    this.watchHosts(vhost);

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
          ? current.hosts.includes(vhostOrHost.toLowerCase()) || current.id === vhostOrHost
          : current === vhostOrHost;

      if (matches) this.vhosts.splice(i, 1);
    }

    if (this.vhosts.length !== before) {
      for (const [host, unsubscribe] of this.hostSubscriptions) {
        if (!this.vhosts.includes(host)) {
          unsubscribe();
          this.hostSubscriptions.delete(host);
        }
      }
      this.rebuildExactHosts();
    }
    return this.vhosts.length !== before;
  }

  public list(): readonly VirtualHost[] {
    return this.vhosts;
  }

  public clear(): void {
    this.vhosts.length = 0;
    for (const unsubscribe of this.hostSubscriptions.values()) unsubscribe();
    this.hostSubscriptions.clear();
    this.exactHosts.clear();
  }

  public resolve(hostname: string): VirtualHost | undefined {
    const exact = this.exactHosts.get(hostname.toLowerCase());
    if (exact) return exact;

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

  private watchHosts(host: VirtualHost): void {
    if (!this.hostSubscriptions.has(host)) {
      this.hostSubscriptions.set(
        host,
        host.onHostsChanged(() => this.rebuildExactHosts()),
      );
    }
    this.rebuildExactHosts();
  }

  private rebuildExactHosts(): void {
    this.exactHosts.clear();
    for (const host of this.vhosts) {
      for (const pattern of host.hosts) {
        if (!this.exactHosts.has(pattern)) this.exactHosts.set(pattern, host);
      }
    }
  }

  private checkDuplicateId(vhost: VirtualHost) {
    const found = this.vhosts.find((host) => host.id === vhost.id);

    if (found)
      throw new MinahasaError(
        `Duplicate virtual host ID. Host with ID ${found.id} is already exists!`,
      );

    return true;
  }

  private generateId(length = 6, maxAttempts = 100): string {
    const ALPHANUMERIC_CHARS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const vhostIds = this.vhosts.map((vhost) => vhost.id);

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      let id = '';
      for (let i = 0; i < length; i++) {
        id += ALPHANUMERIC_CHARS.charAt(randomInt(0, ALPHANUMERIC_CHARS.length));
      }

      if (!vhostIds.includes(id)) {
        return id;
      }
    }

    throw new Error(`Failed to generate unique vhost ID after ${maxAttempts} attempts`);
  }
}
