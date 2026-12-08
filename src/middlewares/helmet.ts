import type { RequestHandler } from '../types.js';

export type CspDirectives = Record<string, string[] | string | boolean>;

export type ContentSecurityPolicyOptions = {
  useDefaults?: boolean;
  directives?: CspDirectives;
  reportOnly?: boolean;
};

export type ReferrerPolicyToken =
  | 'no-referrer'
  | 'no-referrer-when-downgrade'
  | 'origin'
  | 'origin-when-cross-origin'
  | 'same-origin'
  | 'strict-origin'
  | 'strict-origin-when-cross-origin'
  | 'unsafe-url'
  | '';

export type HelmetOptions = {
  contentSecurityPolicy?: boolean | ContentSecurityPolicyOptions;
  crossOriginEmbedderPolicy?:
    boolean | { policy?: 'require-corp' | 'credentialless' | 'unsafe-none' };
  crossOriginOpenerPolicy?:
    boolean | { policy?: 'same-origin' | 'same-origin-allow-popups' | 'unsafe-none' };
  crossOriginResourcePolicy?: boolean | { policy?: 'same-origin' | 'same-site' | 'cross-origin' };
  originAgentCluster?: boolean;
  referrerPolicy?: boolean | { policy?: ReferrerPolicyToken | ReferrerPolicyToken[] };
  strictTransportSecurity?:
    boolean | { maxAge?: number; includeSubDomains?: boolean; preload?: boolean };
  xContentTypeOptions?: boolean;
  xDnsPrefetchControl?: boolean | { allow?: boolean };
  xDownloadOptions?: boolean;
  xFrameOptions?: boolean | { action?: 'DENY' | 'SAMEORIGIN' };
  xPermittedCrossDomainPolicies?:
    boolean | { permittedPolicies?: 'none' | 'master-only' | 'by-content-type' | 'all' };
  xPoweredBy?: boolean;
  xXssProtection?: boolean;
};

const DEFAULT_CSP_DIRECTIVES: Record<string, string[]> = {
  'default-src': ["'self'"],
  'base-uri': ["'self'"],
  'font-src': ["'self'", 'https:', 'data:'],
  'form-action': ["'self'"],
  'frame-ancestors': ["'self'"],
  'img-src': ["'self'", 'data:'],
  'object-src': ["'none'"],
  'script-src': ["'self'"],
  'script-src-attr': ["'none'"],
  'style-src': ["'self'", 'https:', "'unsafe-inline'"],
  'upgrade-insecure-requests': [],
};

function toKebabCase(name: string): string {
  return name.replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`);
}

function buildCspHeader(options: ContentSecurityPolicyOptions): string {
  const useDefaults = options.useDefaults ?? true;
  const merged = new Map<string, string[]>();

  if (useDefaults) {
    for (const [key, values] of Object.entries(DEFAULT_CSP_DIRECTIVES)) {
      merged.set(key, [...values]);
    }
  }

  if (options.directives) {
    for (const [rawKey, rawValue] of Object.entries(options.directives)) {
      const directiveName = toKebabCase(rawKey);
      if (rawValue === false) {
        merged.delete(directiveName);
      } else if (rawValue === true) {
        merged.set(directiveName, []);
      } else if (typeof rawValue === 'string') {
        merged.set(directiveName, [rawValue]);
      } else {
        merged.set(directiveName, rawValue);
      }
    }
  }

  const parts: string[] = [];

  for (const [directive, values] of merged.entries()) {
    parts.push(values.length > 0 ? `${directive} ${values.join(' ')}` : directive);
  }

  return parts.join('; ');
}

export function helmet(options: HelmetOptions = {}): RequestHandler {
  const headersToSet: Array<[string, string]> = [];

  if (options.contentSecurityPolicy !== false) {
    const cspOpts =
      typeof options.contentSecurityPolicy === 'object' ? options.contentSecurityPolicy : {};
    const headerName = cspOpts.reportOnly
      ? 'Content-Security-Policy-Report-Only'
      : 'Content-Security-Policy';

    headersToSet.push([headerName, buildCspHeader(cspOpts)]);
  }

  if (options.crossOriginEmbedderPolicy) {
    const policy =
      typeof options.crossOriginEmbedderPolicy === 'object'
        ? (options.crossOriginEmbedderPolicy.policy ?? 'require-corp')
        : 'require-corp';

    headersToSet.push(['Cross-Origin-Embedder-Policy', policy]);
  }

  if (options.crossOriginOpenerPolicy !== false) {
    const policy =
      typeof options.crossOriginOpenerPolicy === 'object'
        ? (options.crossOriginOpenerPolicy.policy ?? 'same-origin')
        : 'same-origin';

    headersToSet.push(['Cross-Origin-Opener-Policy', policy]);
  }

  if (options.crossOriginResourcePolicy !== false) {
    const policy =
      typeof options.crossOriginResourcePolicy === 'object'
        ? (options.crossOriginResourcePolicy.policy ?? 'same-origin')
        : 'same-origin';

    headersToSet.push(['Cross-Origin-Resource-Policy', policy]);
  }

  if (options.originAgentCluster !== false) {
    headersToSet.push(['Origin-Agent-Cluster', '?1']);
  }

  if (options.referrerPolicy !== false) {
    const rawPolicy =
      typeof options.referrerPolicy === 'object'
        ? (options.referrerPolicy.policy ?? 'no-referrer')
        : 'no-referrer';
    const value = Array.isArray(rawPolicy) ? rawPolicy.join(', ') : rawPolicy;

    headersToSet.push(['Referrer-Policy', value]);
  }

  if (options.strictTransportSecurity !== false) {
    const stsOpts =
      typeof options.strictTransportSecurity === 'object' ? options.strictTransportSecurity : {};
    const maxAge = stsOpts.maxAge ?? 31536000;
    const includeSubDomains = stsOpts.includeSubDomains ?? true;
    const preload = stsOpts.preload ?? false;

    let value = `max-age=${Math.max(0, Math.floor(maxAge))}`;

    if (includeSubDomains) value += '; includeSubDomains';
    if (preload) value += '; preload';

    headersToSet.push(['Strict-Transport-Security', value]);
  }

  if (options.xContentTypeOptions !== false) {
    headersToSet.push(['X-Content-Type-Options', 'nosniff']);
  }

  if (options.xDnsPrefetchControl !== false) {
    const allow =
      typeof options.xDnsPrefetchControl === 'object'
        ? (options.xDnsPrefetchControl.allow ?? false)
        : false;

    headersToSet.push(['X-DNS-Prefetch-Control', allow ? 'on' : 'off']);
  }

  if (options.xDownloadOptions !== false) {
    headersToSet.push(['X-Download-Options', 'noopen']);
  }

  if (options.xFrameOptions !== false) {
    const action =
      typeof options.xFrameOptions === 'object'
        ? (options.xFrameOptions.action ?? 'SAMEORIGIN')
        : 'SAMEORIGIN';

    headersToSet.push(['X-Frame-Options', action]);
  }

  if (options.xPermittedCrossDomainPolicies !== false) {
    const policy =
      typeof options.xPermittedCrossDomainPolicies === 'object'
        ? (options.xPermittedCrossDomainPolicies.permittedPolicies ?? 'none')
        : 'none';

    headersToSet.push(['X-Permitted-Cross-Domain-Policies', policy]);
  }

  if (options.xXssProtection !== false) {
    headersToSet.push(['X-XSS-Protection', '0']);
  }

  const removePoweredBy = options.xPoweredBy === false;

  return async (_request, response, next) => {
    for (const [header, value] of headersToSet) {
      response.setHeader(header, value);
    }

    if (removePoweredBy) {
      response.removeHeader('X-Powered-By');
    }

    await next();
  };
}
