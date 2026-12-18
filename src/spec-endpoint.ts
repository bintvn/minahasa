import { setRequestMatch } from './request-observation.js';
import { InternalRouteError } from './route-contract.js';
import type { MinahasaRequest, MinahasaResponse } from './types.js';
import { copyJSON } from './utils/json.js';
import { normalizePath } from './utils/path.js';
import type { VirtualHost } from './vhost.js';

export function literalSpecEndpoint(value: unknown, label: string): string {
  if (
    typeof value !== 'string' ||
    !/^\/(?!\/)/.test(value) ||
    /[:*?#{}\\\s]/.test(value) ||
    new URL(value, 'http://localhost').pathname !== value ||
    /%(?![a-f\d]{2})/i.test(value)
  )
    throw new Error(`${label} must be a literal absolute path starting with "/".`);
  return normalizePath(value);
}

export class SpecEndpoint<T extends object, R = T> {
  private cache: { version: string; result: R; json: string } | undefined;

  constructor(
    readonly name: string,
    readonly endpoint: string,
    private readonly project: (host: VirtualHost) => R,
    private readonly document: (result: R) => T,
  ) {}

  public resultFor(host: VirtualHost): R {
    return this.cached(host).result;
  }

  public generate(host: VirtualHost): T {
    return copyJSON(this.document(this.resultFor(host)));
  }

  public async handle(
    host: VirtualHost,
    request: MinahasaRequest,
    response: MinahasaResponse,
  ): Promise<void> {
    if (request.method !== 'GET' || normalizePath(request.path) !== this.endpoint) return;
    if (host.findEndpoint('GET', this.endpoint)) return;
    setRequestMatch(request, 'route', this.endpoint);
    let json: string;
    try {
      json = this.cached(host).json;
    } catch (cause) {
      throw new InternalRouteError(`Failed to generate ${this.name} document.`, { cause });
    }
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.end(json);
  }

  private label(host: VirtualHost): string {
    return `${this.name} endpoint GET ${this.endpoint} on host "${host.hosts.join(', ') || '(unnamed)'}"`;
  }

  public assertNoConflict(host: VirtualHost): void {
    const conflict = host.findEndpoint('GET', this.endpoint);
    if (conflict)
      throw new Error(`${this.label(host)} conflicts with ${conflict.method} ${conflict.pattern}.`);
  }

  private cached(host: VirtualHost) {
    const version = host.getRouteVersion();
    if (this.cache?.version === version) return this.cache;

    this.assertNoConflict(host);
    try {
      const result = this.project(host);
      const json = JSON.stringify(this.document(result));
      return (this.cache = { version, result, json });
    } catch (cause) {
      throw new Error(`${this.label(host)}: ${(cause as Error).message}`, { cause });
    }
  }
}
