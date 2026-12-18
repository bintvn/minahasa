import { setRequestMatch } from './request-observation.js';
import { InternalRouteError } from './route-contract.js';
import type { MinahasaRequest, MinahasaResponse } from './types.js';
import { copyJSON } from './utils/json.js';
import { normalizePath } from './utils/path.js';
import type { Application } from './application.js';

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
    private readonly project: (application: Application) => R,
    private readonly document: (result: R) => T,
  ) {}

  public resultFor(application: Application): R {
    return this.cached(application).result;
  }

  public generate(application: Application): T {
    return copyJSON(this.document(this.resultFor(application)));
  }

  public async handle(
    application: Application,
    request: MinahasaRequest,
    response: MinahasaResponse,
  ): Promise<void> {
    if (request.method !== 'GET' || normalizePath(request.path) !== this.endpoint) return;
    if (application.findEndpoint('GET', this.endpoint)) return;
    setRequestMatch(request, 'route', this.endpoint);
    let json: string;
    try {
      json = this.cached(application).json;
    } catch (cause) {
      throw new InternalRouteError(`Failed to generate ${this.name} document.`, { cause });
    }
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.end(json);
  }

  private label(application: Application): string {
    return `${this.name} endpoint GET ${this.endpoint} on ${application.describeTarget(true)}`;
  }

  public assertNoConflict(application: Application): void {
    const conflict = application.findEndpoint('GET', this.endpoint);
    if (conflict)
      throw new Error(
        `${this.label(application)} conflicts with ${conflict.method} ${conflict.pattern}.`,
      );
  }

  private cached(application: Application) {
    const version = application.getRouteVersion();
    if (this.cache?.version === version) return this.cache;

    this.assertNoConflict(application);
    try {
      const result = this.project(application);
      const json = JSON.stringify(this.document(result));
      return (this.cache = { version, result, json });
    } catch (cause) {
      throw new Error(`${this.label(application)}: ${(cause as Error).message}`, { cause });
    }
  }
}
