import { METHODS } from 'node:http';

const methods = new Set(METHODS);

export function isRouteMethod(method: unknown): method is string {
  return typeof method === 'string' && method !== 'CONNECT' && methods.has(method);
}

export function validateRouteMethod(method: unknown): void {
  if (!isRouteMethod(method))
    throw new TypeError(`Unsupported HTTP route method "${String(method)}".`);
}
