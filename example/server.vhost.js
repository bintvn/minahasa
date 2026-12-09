import Minahasa, { cors, helmet, Router } from 'minahasa';
import { logger } from './utils/logger.js';
import { getPostById, getPosts } from './sample-data.js';
import { handleOnError, NotFoundError } from './errors.js';

const server = new Minahasa({
  host: 'localhost',
  port: 3000,
  // trust nginx/cloudflare proxy
  trustProxy: true,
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

const router = new Router();

router.get('/posts', (request, response) => {
  response.json({ success: true, data: getPosts() });
});

router.get('/posts/:id', (request, response) => {
  const id = request.params.id;
  const data = getPostById(id);

  if (!data) throw new NotFoundError(`Post with ID ${id} is not found!`);

  response.json({ success: true, data });
});

defaultVhost.router.add(router);

defaultVhost.onError(handleOnError);

defaultVhost.onNotFound((request, response) => {
  response.json({
    success: false,
    error: 'Route not found!',
    code: 'ROUTE_NOT_FOUND',
    path: request.path,
  });
});

// Dynamically delete router
// defaultVhost.router.delete(router);

// Listen when router is disabled
router.onDisabled((request, response) => {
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

const newVhostRouter = new Router();

newVhostRouter.get('/posts', (request, response) => {
  response.json({ success: true, host: request.host, data: posts });
});

newVhost.router.add(newVhostRouter);

// Create vhost for catching unknown host
const unknownVhost = server.vhost.create({
  host: '*',
});

// Catch unknown host
unknownVhost.all('*', (request, response) => {
  response.status(404).json({
    error: 'Host not found!',
    code: 'HOST_NOT_FOUND',
    host: request.host,
  });
});

await server.listen();
