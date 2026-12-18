import { randomInt } from 'node:crypto';
import type { IApplicationManager } from './application-manager.js';
import type { NotFoundHandler, VHostOptions } from './types.js';
import { VirtualHost } from './vhost.js';
import { MinahasaError } from './errors.js';

export type VHostManagerOptions = {
  defaultXPoweredBy?: string | false;
  defaultHosts?: string[];
  getFallbackNotFoundHandler?: () => NotFoundHandler | null;
};

export class VHostManager implements IApplicationManager<VirtualHost> {
  private readonly vhosts: VirtualHost[] = [];
  private readonly exactHosts = new Map<string, VirtualHost>();
  private readonly wildcardHosts = new Map<string, { host: VirtualHost; order: number }>();
  private readonly membershipListeners = new Set<(host: VirtualHost, added: boolean) => void>();
  private readonly hostSubscriptions = new Map<VirtualHost, () => void>();
  private readonly getFallbackNotFoundHandler: () => NotFoundHandler | null;

  private catchAllHost: VirtualHost | undefined;
  private defaultHost: VirtualHost | undefined;
  private indexDirty = false;
  private readonly invalidateIndex = () => {
    this.indexDirty = true;
  };

  constructor(options: VHostManagerOptions = {}) {
    this.getFallbackNotFoundHandler = options.getFallbackNotFoundHandler ?? (() => null);
  }

  /** @internal */
  public onMembershipChange(listener: (host: VirtualHost, added: boolean) => void): () => void {
    this.membershipListeners.add(listener);
    return () => this.membershipListeners.delete(listener);
  }

  /** @internal */
  public validate(): void {
    let defaultHost: VirtualHost | undefined;
    for (const host of this.vhosts) {
      if (!host.isDefault) continue;
      if (defaultHost)
        throw new MinahasaError(
          `Duplicate default host. ${defaultHost.configuredHostname} is already registered as default host.`,
        );
      defaultHost = host;
    }
    if (!defaultHost) throw new MinahasaError('No default virtual host detected.');
  }

  public add(vHost: VirtualHost) {
    vHost.setId(this.generateId());
    this.checkDuplicateId(vHost);
    this.register(vHost);
  }

  public create(options: VHostOptions = {}): VirtualHost {
    const vhost = new VirtualHost(options, this.getFallbackNotFoundHandler);
    this.checkDuplicateId(vhost);
    this.register(vhost);

    return vhost;
  }

  public get(hostname: string): VirtualHost | undefined {
    return this.resolve(hostname);
  }

  public delete(vhostOrHost: VirtualHost | string): boolean {
    const removed = new Set<VirtualHost>();
    const hostname = typeof vhostOrHost === 'string' ? vhostOrHost.toLowerCase() : undefined;

    for (let i = this.vhosts.length - 1; i >= 0; i--) {
      const current = this.vhosts[i];
      if (!current) continue;

      const matches =
        hostname !== undefined
          ? current.hosts.includes(hostname) || current.id === vhostOrHost
          : current === vhostOrHost;
      if (!matches) continue;
      this.vhosts.splice(i, 1);
      removed.add(current);
      this.hostSubscriptions.get(current)?.();
      this.hostSubscriptions.delete(current);
    }
    if (!removed.size) return false;
    this.rebuildIndex();
    for (const host of removed) {
      for (const listener of this.membershipListeners) listener(host, false);
    }
    return true;
  }

  public list(): readonly VirtualHost[] {
    return this.vhosts;
  }

  public clear(): void {
    const removed = new Set(this.vhosts);
    this.vhosts.length = 0;
    for (const unsubscribe of this.hostSubscriptions.values()) unsubscribe();
    this.hostSubscriptions.clear();
    this.rebuildIndex();
    for (const host of removed) {
      for (const listener of this.membershipListeners) listener(host, false);
    }
  }

  public resolve(hostname: string): VirtualHost | undefined {
    if (this.indexDirty) this.rebuildIndex();
    const target = hostname.toLowerCase();
    const exact = this.exactHosts.get(target);
    if (exact) return exact;

    if (this.wildcardHosts.size) {
      let match: { host: VirtualHost; order: number } | undefined;
      // Earlier registrations win even when a later wildcard has a longer suffix.
      for (let dot = target.indexOf('.', 1); dot !== -1; dot = target.indexOf('.', dot + 1)) {
        const candidate = this.wildcardHosts.get(target.slice(dot));
        if (candidate && (!match || candidate.order < match.order)) match = candidate;
      }
      if (match) return match.host;
    }

    return this.catchAllHost ?? this.defaultHost;
  }

  private register(host: VirtualHost): void {
    if (!this.hostSubscriptions.has(host)) {
      for (const listener of this.membershipListeners) listener(host, true);
    }
    const order = this.vhosts.length;
    this.vhosts.push(host);
    if (!this.hostSubscriptions.has(host)) {
      this.hostSubscriptions.set(host, host.onHostsChanged(this.invalidateIndex));
    }
    if (!this.indexDirty) this.indexHost(host, order);
  }

  private rebuildIndex(): void {
    this.exactHosts.clear();
    this.wildcardHosts.clear();
    this.catchAllHost = undefined;
    this.defaultHost = undefined;
    this.vhosts.forEach((host, order) => this.indexHost(host, order));
    this.indexDirty = false;
  }

  private indexHost(host: VirtualHost, order: number): void {
    if (host.isDefault) this.defaultHost ??= host;
    for (const pattern of host.hosts) {
      if (typeof pattern !== 'string' || this.exactHosts.has(pattern)) continue;
      this.exactHosts.set(pattern, host);
      if (pattern === '*') {
        this.catchAllHost = host;
      } else if (pattern.startsWith('*.')) {
        this.wildcardHosts.set(pattern.slice(1), { host, order });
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
