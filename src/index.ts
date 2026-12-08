import { Minahasa, VHostManager } from './client.js';
import { cors } from './middlewares/cors.js';
import { helmet } from './middlewares/helmet.js';
import { Router } from './router.js';
import { VirtualHost, VirtualHostRouterManager } from './vhost.js';

export { Minahasa, Router, VHostManager, VirtualHost, VirtualHostRouterManager, cors, helmet };

export type { CorsOptions, CustomOrigin, StaticOrigin } from './middlewares/cors.js';

export type {
  ContentSecurityPolicyOptions,
  CspDirectives,
  HelmetOptions,
  ReferrerPolicyToken,
} from './middlewares/helmet.js';

export type {
  DisabledHandler,
  ErrorHandler,
  HttpMethod,
  MinahasaOptions,
  MinahasaRequest,
  MinahasaResponse,
  NextFunction,
  NotFoundHandler,
  RequestHandler,
  VHostOptions,
} from './types.js';

export default Minahasa;
