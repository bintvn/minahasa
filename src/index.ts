import {
  Minahasa,
  type MinahasaEventName,
  type MinahasaEventListener,
  type HostList,
} from './client.js';
import { createApplication, type Application, type ApplicationOptions } from './application.js';
import { cors } from './middlewares/cors.js';
import { helmet } from './middlewares/helmet.js';
import { Router } from './router.js';
import { printBanner } from './utils/print-banner.util.js';

export {
  Minahasa,
  type MinahasaEventName,
  type MinahasaEventListener,
  type HostList,
  Router,
  cors,
  helmet,
  printBanner,
};

export { Application, type ApplicationOptions, type HostMetadata } from './application.js';
export {
  applicationProviderKey,
  SingleApplicationManager,
  type ApplicationProvider,
  type HostedApplication,
  type IApplicationManager,
} from './application-manager.js';
export type { CorsOptions, CustomOrigin, StaticOrigin } from './middlewares/cors.js';
export { getDefaultBodyLimit, getRequestOrigin, validateBodyLimit } from './http.js';
export { getMatchedPrefix } from './request-mount.js';
export { responseAllowsBody } from './route-schema.js';
export { getWebSocketHead, isWebSocketUpgrade } from './websocket-upgrade.js';
export { Schema } from './schema.js';
export { defineApp, type AppDefinition } from './app-definition.js';
export { defineConfig } from './config.js';
export { minahasaDefaultOptions } from './defaults.js';
export { MinahasaError } from './errors.js';
export { Openapi } from './openapi.js';
export { Asyncapi } from './asyncapi.js';
export type * from './asyncapi-types.js';
export { defineRoute } from './route-types.js';
export type * from './schema.js';
export type * from './realtime/types.js';
export type {
  MethodSchemaRouteOptions,
  MethodSchemalessRouteOptions,
  RequestSchemaLocation,
  ResponseMediaType,
  RouteDescriptor,
  RouteHandler,
  RouteOptions,
  RouteResponseContentSchema,
  RouteSchema,
  SchemalessRouteOptions,
  SchemaRouteOptions,
  ValidatedRequest,
  ValidatedResponse,
} from './route-types.js';
export type * from './openapi-types.js';

export type {
  ContentSecurityPolicyOptions,
  CspDirectives,
  HelmetOptions,
  ReferrerPolicyToken,
} from './middlewares/helmet.js';

export type {
  CloseOptions,
  CloseResult,
  DisabledHandler,
  ErrorHandler,
  FileResponseOptions,
  FileResponseSource,
  ServeDirOptions,
  HttpMethod,
  HttpRedirectStatusCode,
  HttpRouteMethod,
  HttpTimeoutOptions,
  MinahasaConfig,
  MinahasaRequest,
  MinahasaResponse,
  NextFunction,
  NotFoundHandler,
  ReadinessCheck,
  RequestEndEvent,
  RequestEndHook,
  RequestHandler,
  SSEEventOptions,
  SSEResponse,
  SSLDisabled,
  SSLEnabled,
  SSLOptions,
  TrustProxy,
} from './types.js';
export { portChecker } from './utils/port-checker.util.js';
export * from './utils/env-loader.js';

export default function minahasa(options?: ApplicationOptions): Application {
  if (new.target) {
    throw new TypeError('Use the named Minahasa export to construct a server.');
  }
  return createApplication(options);
}
