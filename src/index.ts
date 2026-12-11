import { Minahasa, VHostManager } from './client.js';
import { cors } from './middlewares/cors.js';
import { helmet } from './middlewares/helmet.js';
import { Router } from './router.js';
import { VirtualHost, VirtualHostRouterManager } from './vhost.js';

export { Minahasa, Router, VHostManager, VirtualHost, VirtualHostRouterManager, cors, helmet };

export type { CorsOptions, CustomOrigin, StaticOrigin } from './middlewares/cors.js';
export { Schema } from './schema.js';
export { Openapi } from './openapi.js';
export { defineRoute } from './route-types.js';
export type * from './schema.js';
export type {
  MethodSchemaRouteOptions,
  MethodSchemalessRouteOptions,
  RequestSchemaLocation,
  RouteDescriptor,
  RouteHandler,
  RouteOptions,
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
  HttpMethod,
  HttpRouteMethod,
  HttpTimeoutOptions,
  MinahasaOptions,
  MinahasaRequest,
  MinahasaResponse,
  NextFunction,
  NotFoundHandler,
  ReadinessCheck,
  RequestEndEvent,
  RequestEndHook,
  RequestHandler,
  TrustProxy,
  VHostOptions,
} from './types.js';

export default Minahasa;
