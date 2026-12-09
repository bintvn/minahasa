import Minahasa, { cors, helmet } from 'minahasa';
import { NotFoundError } from './errors.js';
import { logger } from './utils/logger.js';
import { handleOnError, handleOnRouteNotFound } from './middlewares.js';
import postRouter from './modules/post/post.router.js';
import userRouter from './modules/user/user.router.js';

const server = new Minahasa({
  host: 'localhost',
  port: 3000,
  // trust nginx/cloudflare proxy
  trustProxy: true,
  openapi: {
    includeUndocumented: false,
    info: { title: 'Minahasa Users API', version: '1.0.0' },
    components: {
      responses: {
        NotFound: NotFoundError.openapiResponse,
      },
    },
  },
});

// Global middleware
// server.use(logger);
// server.use(helmet());
// server.use(cors());

const defaultVhost = server.vhost.create({
  default: true,
});

// defaultVhost middleware
defaultVhost.use(logger);
defaultVhost.use(helmet());
defaultVhost.use(cors());

defaultVhost.get('/', (request, response) => {
  response.json({ success: true, default: true, host: request.host });
});

defaultVhost.router.add(postRouter);
defaultVhost.router.add(userRouter);

defaultVhost.onError(handleOnError);
defaultVhost.onNotFound(handleOnRouteNotFound);

// Dynamically delete router
// defaultVhost.router.delete(router);

// Listen when router is disabled
postRouter.onDisabled((_request, response) => {
  response.status(503).json({ success: false, error: 'Route is disabled', code: 'ROUTE_DISABLED' });
});

userRouter.onDisabled((_request, response) => {
  response.status(503).json({ success: false, error: 'Route is disabled', code: 'ROUTE_DISABLED' });
});

// Dynamically disable/enable router
// defaultVhost.router.disable(router);
// defaultVhost.router.enable(router);

// Creating new Virtual Host
// host: {example.your-port-forwarding-url.com}
const newVhost = server.vhost.create({
  host: 'chnwsrwm-3000.asse.devtunnels.ms',
});

// newVhost middleware
newVhost.use(logger);
newVhost.use(helmet());
newVhost.use(cors());

newVhost.get('/', (request, response) => {
  response.json({
    success: true,
    host: request.host,
  });
});

newVhost.router.add(postRouter);

// Create vhost for catching unknown host
const unknownVhost = server.vhost.create({
  host: '*',
});

// Handle unknown hosts before the OpenAPI endpoint.
unknownVhost.use((request, response) => {
  response.status(404).json({
    error: 'Host not found!',
    code: 'HOST_NOT_FOUND',
    host: request.host,
  });
});

await server.listen();
