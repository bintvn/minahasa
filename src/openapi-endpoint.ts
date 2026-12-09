import { InternalRouteError } from './route-contract.js';
import { Openapi } from './openapi.js';
import type { OpenapiHttpOptions, OpenapiOptions } from './openapi-types.js';
import type { MinahasaRequest, MinahasaResponse } from './types.js';
import { copyJSON } from './utils/json.js';
import { normalizePath } from './utils/path.js';
import type { VirtualHost } from './vhost.js';

export class OpenapiEndpoint {
  private readonly cache = new WeakMap<VirtualHost, { version: string; json: string }>();

  private constructor(
    private readonly endpoint: string,
    private readonly options: OpenapiOptions,
  ) {}

  public static from(
    options: boolean | OpenapiHttpOptions | undefined,
  ): OpenapiEndpoint | undefined {
    if (!options || (typeof options === 'object' && options.enabled === false)) return undefined;
    const {
      endpoint = '/openapi.json',
      enabled: _,
      ...document
    } = options === true ? {} : copyJSON(options);
    if (
      typeof endpoint !== 'string' ||
      !/^\/(?!\/)/.test(endpoint) ||
      /[:*?#{}\\\s]/.test(endpoint) ||
      new URL(endpoint, 'http://localhost').pathname !== endpoint ||
      /%(?![a-f\d]{2})/i.test(endpoint)
    ) {
      throw new Error('OpenAPI endpoint must be a literal absolute path starting with "/".');
    }
    return new OpenapiEndpoint(normalizePath(endpoint), document);
  }

  public prepare(host: VirtualHost): void {
    const conflict = host.findEndpoint('GET', this.endpoint);
    const name = host.hosts.join(', ') || '(unnamed)';
    if (conflict) {
      throw new Error(
        `OpenAPI endpoint GET ${this.endpoint} on host "${name}" conflicts with ${conflict}.`,
      );
    }
    try {
      this.documentFor(host);
    } catch (cause) {
      throw new Error(
        `OpenAPI endpoint GET ${this.endpoint} on host "${name}": ${(cause as Error).message}`,
        { cause },
      );
    }
  }

  public handle(host: VirtualHost, request: MinahasaRequest, response: MinahasaResponse): void {
    if (request.method !== 'GET' || normalizePath(request.path) !== this.endpoint) return;
    if (host.findEndpoint('GET', this.endpoint)) return;

    let json: string;

    try {
      json = this.documentFor(host);
    } catch (cause) {
      throw new InternalRouteError('Failed to generate OpenAPI document.', { cause });
    }

    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.end(json);
  }

  private documentFor(host: VirtualHost): string {
    const version = host.getRouteVersion();
    const previous = this.cache.get(host);
    if (previous?.version === version) return previous.json;
    const json = JSON.stringify(Openapi.generate(host.getRouteDescriptors(), this.options));
    this.cache.set(host, { version, json });
    return json;
  }
}
