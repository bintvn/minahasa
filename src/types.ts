import type { IncomingMessage, ServerResponse } from 'node:http';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS' | 'HEAD' | 'ALL';

export type MinahasaOptions = {
  port?: number;
  host?: string;
  trustProxy?: boolean;
  /**
   * Set X-Powered-By on response headers
   * @type {string | boolean}
   * @default MinahasaJS
   */
  xPoweredBy?: string | false;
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
  /**
   * Auto start vHost
   * @type {boolean}
   * @default false
   */
  autoStart?: boolean;
  /**
   * Override header X-Powered-By khusus vhost ini (jika tidak diisi akan mengikuti MinahasaOptions.xPoweredBy)
   * @type {string | boolean}
   * @default MinahasaJS
   */
  xPoweredBy?: string | false;
};

export interface MinahasaRequest extends IncomingMessage {
  ip: string;
  host: string;
  isDefaultHost: boolean;
  path: string;
  params: Record<string, string>;
  query: Record<string, string | string[]>;
  text: () => Promise<string>;
  json: <T = unknown>() => Promise<T>;
}

export interface MinahasaResponse extends ServerResponse {
  status: (code: number) => MinahasaResponse;
  json: (data: unknown) => void;
  send: (body: string | Buffer | Record<string, unknown>) => void;
}

export type NextFunction = (error?: unknown) => void;

export type RequestHandler = (
  request: MinahasaRequest,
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
