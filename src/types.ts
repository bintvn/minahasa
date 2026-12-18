import type { IncomingMessage, ServerOptions, ServerResponse } from 'node:http';
import type { Readable } from 'node:stream';
import type { OpenapiHttpOptions } from './openapi-types.js';
import type { AsyncapiHttpOptions } from './asyncapi-types.js';

/** Additional methods must be supported by the Node HTTP parser. CONNECT uses a separate transport. */
export type HttpRouteMethod =
  | 'GET'
  | 'POST'
  | 'PUT'
  | 'PATCH'
  | 'DELETE'
  | 'OPTIONS'
  | 'HEAD'
  | 'QUERY'
  | 'TRACE'
  | (string & {});
export type HttpMethod = HttpRouteMethod | 'ALL';

type HttpDigit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type HttpStatus = `${1 | 2 | 3 | 4 | 5}${HttpDigit}${HttpDigit}`;
export type JSONResponseStatus = Exclude<
  HttpStatus,
  `1${HttpDigit}${HttpDigit}` | '204' | '205' | '304'
>;

export type MinahasaConfig = {
  port?: number;
  host?: string;
  /** CLI cluster configuration. Omit or use false for a single process. */
  cluster?: false | { workers: number | 'auto' };
  /** Start once in the CLI primary, or before worker startup in single-process mode. */
  onPrimaryStartup?: () => void | Promise<void>;
  /** Release primary resources after workers stop, including after partial startup. */
  onPrimaryShutdown?: (signal?: NodeJS.Signals) => void | Promise<void>;
  /** Start once per serving process, before loading its application entry point. */
  onWorkerStartup?: () => void | Promise<void>;
  /** Release serving-process resources after application shutdown. */
  onWorkerShutdown?: (signal?: NodeJS.Signals) => void | Promise<void>;
  /** Select trusted proxy addresses and hops, or trust forwarding from all peers. Defaults to false. */
  trustProxy?: boolean | TrustProxy;
  /** Default body size limit for body helpers and middleware. Defaults to 1 MiB. */
  maxBodyBytes?: number;
  http?: Partial<HttpTimeoutOptions>;
  /** Observe each finished or aborted HTTP response. */
  onRequestEnd?: RequestEndHook;
  /** Return true when the dependencies needed to receive traffic are ready. */
  readinessCheck?: ReadinessCheck;
  /** Maximum time in milliseconds to wait for a readiness check. */
  readinessTimeout?: number;
  /**
   * Set X-Powered-By on response headers
   * @type {string | boolean}
   * @default Minahasa.js
   */
  xPoweredBy?: string | false;
};

/** HTTP timeouts and timeout check interval, in milliseconds. */
export type HttpTimeoutOptions = Pick<
  ServerOptions,
  'headersTimeout' | 'requestTimeout' | 'keepAliveTimeout' | 'connectionsCheckingInterval'
>;

export type RequestEndEvent = {
  readonly requestId: string;
  readonly method: string;
  /** The registered route pattern, including its mount prefix when present. */
  readonly route: string | null;
  readonly match: 'route' | 'middleware' | 'unmatched' | 'router-disabled' | 'virtual-host-stopped';
  /** The configured virtual host, or `(default)` for an unnamed default host. */
  readonly virtualHost: string | null;
  /** The status sent to the client, or null if the connection closed before headers. */
  readonly statusCode: number | null;
  readonly durationMs: number;
  readonly reason: 'finished' | 'aborted';
};

export type RequestEndHook = (event: RequestEndEvent) => void | Promise<void>;

export type ReadinessCheck = (signal: AbortSignal) => boolean | Promise<boolean>;

/** Return true to trust the address at this hop. The socket peer is hop zero. */
export type TrustProxy = (address: string, hop: number) => boolean;

export type CloseOptions = {
  /** Time in milliseconds to drain connections before forcing them closed. */
  timeout?: number;
};

export type CloseResult = {
  forced: boolean;
};

export type VHostOptions = {
  /**
   * Array of domain/alias (support '*.example.com' or '*')
   */
  host?: string | string[];
  /**
   * Fallback to default vhost
   * @type {boolean}
   * @default false
   */
  default?: boolean;
  /** Serve an OpenAPI document for this vhost. `true` serves `GET /openapi.json`. */
  openapi?: boolean | OpenapiHttpOptions;
  asyncapi?: boolean | AsyncapiHttpOptions;
  /**
   * Auto start vHost
   * @type {boolean}
   * @default true
   */
  autoStart?: boolean;
  /**
   * Override header X-Powered-By
   * @type {string | boolean}
   * @default Minahasa.js
   */
  xPoweredBy?: string | false;
};

type RequestPart<Shape, Key extends PropertyKey, Default> = Key extends keyof Shape
  ? Shape[Key]
  : Default;

type WireFields<Fields, Value> = Fields extends readonly unknown[] | ((...args: never[]) => unknown)
  ? never
  : Fields extends object
    ? { [Key in keyof Fields]: Value }
    : never;

/** Restrict raw fields while allowing named interfaces without an index signature. */
export type RequestShape<Shape> = {
  params?: WireFields<NonNullable<RequestPart<Shape, 'params', {}>>, string>;
  query?: WireFields<NonNullable<RequestPart<Shape, 'query', {}>>, string | string[]>;
  body?: unknown;
};

export interface MinahasaRequest<Shape extends RequestShape<Shape> = {}> extends IncomingMessage {
  readonly id: string;
  ip: string;
  host: string;
  isDefaultHost: boolean;
  path: string;
  params: RequestPart<Shape, 'params', Record<string, string>>;
  query: RequestPart<Shape, 'query', Record<string, string | string[]>>;
  text: () => Promise<string>;
  json: <T = RequestPart<Shape, 'body', unknown>>() => Promise<T>;
  formData: () => Promise<FormData>;
  file: (field: string) => Promise<File | undefined>;
  files: (field: string) => Promise<File[]>;
}

export type FileResponseSource = string | Uint8Array | Blob | Readable;

export type FileResponseOptions = {
  root?: string;
  filename?: string;
  contentType?: string;
  contentLength?: number;
};

export type ServeDirOptions = {
  /** Index filenames in lookup order. Defaults to `index.html`. */
  index?: string | readonly string[];
  /** Show a directory listing when no index exists. Defaults to `true`. */
  listing?: boolean;
  /** Open audio and video in a full-screen preview. Set to `false` to download them. Defaults to `true`. */
  mediaPlayback?: boolean;
  /** Serve the mount's index for missing HTML navigation paths. Defaults to `false`. */
  spa?: boolean;
  /** Absolute URL prefixes reserved for other handlers. */
  exclude?: readonly string[];
};

export interface MinahasaResponse extends ServerResponse {
  status: (code: number) => MinahasaResponse;
  json: (data: unknown) => void;
  send: (body: string | Buffer | Record<string, unknown>) => void;
  sendFile: (source: FileResponseSource, options?: FileResponseOptions) => Promise<void>;
  download: (source: FileResponseSource, options?: FileResponseOptions) => Promise<void>;
}

export type NextFunction = (error?: unknown) => void;

export type RequestHandler<Shape extends RequestShape<Shape> = {}> = (
  request: MinahasaRequest<Shape>,
  response: MinahasaResponse,
  next: NextFunction,
) => unknown;

export type ErrorHandler = (
  error: unknown,
  request: MinahasaRequest,
  response: MinahasaResponse,
  next: NextFunction,
) => unknown;

export type NotFoundHandler = RequestHandler;
export type DisabledHandler = RequestHandler;
