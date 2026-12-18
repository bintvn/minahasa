import type { OutgoingHttpHeaders } from 'node:http';
import type { Socket } from 'node:net';
import type { RealtimeAsyncapi } from '../asyncapi-types.js';
import type { OpenapiOperation } from '../openapi-types.js';
import type { MinahasaRequest, MinahasaResponse } from '../types.js';
import type { Application } from '../application.js';

export interface RealtimeMountDescription {
  readonly vhost: Application;
  readonly pattern: string;
  /** Whether the host requires an AsyncAPI description for this mount. */
  readonly asyncapiEnabled?: boolean;
}

export type RealtimeHttpMethod = 'GET' | 'POST' | 'OPTIONS';

export interface RealtimeDescriptor {
  readonly upgrade?: boolean;
  readonly httpMethods?: readonly RealtimeHttpMethod[];
  readonly pathPolicy?: 'static' | 'parameters';
  readonly openapi?: false | Partial<Record<RealtimeHttpMethod, false | OpenapiOperation>>;
  /** Transport defaults without an explicit consumer OpenAPI declaration. */
  readonly openapiUndocumented?: boolean;
  readonly asyncapi?: false | RealtimeAsyncapi;
}

export interface RealtimeMountRuntime extends RealtimeMountDescription {
  readonly signal: AbortSignal;
  onCleanup(cleanup: () => void | Promise<void>): void;
  reportError(error: Error): void;
}

export interface RealtimeHttpContext {
  readonly request: MinahasaRequest;
  readonly response: MinahasaResponse;
}

export interface RealtimeUpgradeContext extends RealtimeHttpContext {
  claim(): {
    socket: Socket;
    head: Buffer;
    headers: OutgoingHttpHeaders;
    /** Report 101 on acceptance, the rejection status if known, or null on abort. */
    complete(status: number | null): void;
  };
}

export type RealtimeCloseReason = 'shutdown' | 'startup-failed' | 'reload' | 'removed';

export interface RealtimeInstance<T> {
  readonly server: T;
  handleHttp?(context: RealtimeHttpContext): void | Promise<void>;
  handleUpgrade?(context: RealtimeUpgradeContext): void | Promise<void>;
  /** During drain, only allow HTTP traffic for sessions this mount already owns. */
  acceptsDuringDrain?(context: RealtimeHttpContext): boolean;
  drain?(): void | Promise<void>;
  close(
    reason: RealtimeCloseReason,
  ): void | { forced: boolean } | Promise<void | { forced: boolean }>;
}

export interface RealtimeAdapter<T> {
  readonly apiVersion: 1;
  readonly name: string;
  describe(context: RealtimeMountDescription): RealtimeDescriptor;
  create(context: RealtimeMountRuntime): RealtimeInstance<T> | Promise<RealtimeInstance<T>>;
}
