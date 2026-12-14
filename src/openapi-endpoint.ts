import { Openapi } from './openapi.js';
import type { OpenapiDocument, OpenapiHttpOptions, OpenapiOptions } from './openapi-types.js';
import { setRequestMatch } from './request-observation.js';
import { InternalRouteError } from './route-contract.js';
import type { MinahasaRequest, MinahasaResponse } from './types.js';
import { copyJSON } from './utils/json.js';
import { normalizePath } from './utils/path.js';
import type { VirtualHost } from './vhost.js';

function validateLiteralEndpoint(value: unknown, label: string): string {
  if (
    typeof value !== 'string' ||
    !/^\/(?!\/)/.test(value) ||
    /[:*?#{}\\\s]/.test(value) ||
    new URL(value, 'http://localhost').pathname !== value ||
    /%(?![a-f\d]{2})/i.test(value)
  ) {
    throw new Error(`${label} must be a literal absolute path starting with "/".`);
  }

  return normalizePath(value);
}

export class OpenapiEndpoint {
  private cache: { version: string; json: string } | undefined;

  private constructor(
    private readonly endpoint: string,
    private readonly options: OpenapiOptions,
  ) {}

  public static from(
    options: boolean | OpenapiHttpOptions | undefined,
  ): OpenapiEndpoint | undefined {
    if (!options || (typeof options === 'object' && options.enabled === false)) return undefined;

    // Discard the former UI option for JavaScript consumers using older configurations.
    const {
      endpoint = '/openapi.json',
      docsEndpoint: _docsEndpoint,
      enabled: _enabled,
      ...document
    } = options === true ? {} : copyJSON<OpenapiHttpOptions & { docsEndpoint?: unknown }>(options);

    return new OpenapiEndpoint(validateLiteralEndpoint(endpoint, 'OpenAPI endpoint'), document);
  }

  public prepare(host: VirtualHost): void {
    const name = host.hosts.join(', ') || '(unnamed)';
    const specConflict = host.findEndpoint('GET', this.endpoint);

    if (specConflict) {
      throw new Error(
        `OpenAPI endpoint GET ${this.endpoint} on host "${name}" conflicts with ${specConflict.method} ${specConflict.pattern}.`,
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
      json = this.documentFor(host);
    } catch (cause) {
      throw new InternalRouteError('Failed to generate OpenAPI document.', { cause });
    }

    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.end(json);
  }

  public generate(host: VirtualHost): OpenapiDocument {
    return Openapi.generate(host.getOpenapiRouteDescriptors(), this.options);
  }

  private documentFor(host: VirtualHost): string {
    const version = host.getRouteVersion();
    const previous = this.cache;

    if (previous?.version === version) return previous.json;

    const json = JSON.stringify(this.generate(host));
    this.cache = { version, json };

    return json;
  }
}
