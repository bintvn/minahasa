import { VirtualHost, helmet, cors, type OpenapiHttpOptions } from 'minahasa';
import { createContainer } from './core/container.js';
import { HTTPResponseError, NotFoundError } from './errors.js';
import { moduleRegistry } from './registry.js';
import { logger } from './utils/logger.js';

const openapi: OpenapiHttpOptions = {
  enabled: true,
  includeUndocumented: false,
  $self: 'oioi',
  info: {
    title: 'Minahasa API',
    version: '0.0.0',
    description: 'test <b>set</b>',
    summary: 'Summaryyy',
    termsOfService: 'Hole hole',
    contact: {
      name: 'Bintan',
      email: 'hell@bintvn.com',
      url: 'https://bintvn.com',
    },
    license: {
      name: 'MIT',
    },
  },
  components: {
    responses: {
      NotFound: NotFoundError.openapiResponse,
    },
  },
};

const localhost = new VirtualHost({
  default: true,
  openapi: {
    ...openapi,
    servers: [
      {
        url: 'http://localhost:3000',
        name: 'Official Website',
      },
    ],
  },
});

// localhost middleware
localhost.use(logger);
localhost.use(helmet());
localhost.use(cors());

localhost.get('/', (request, response) => {
  response.json({ success: true, default: true, host: request.host });
});

const container = createContainer(moduleRegistry);

localhost.router.add(container.user.router);

// Catch localhost error
localhost.onError((error: unknown, _request, response) => {
  if (error instanceof HTTPResponseError) {
    response.status(error.status).json(error.toJSON());

    return;
  }

  console.error(error);

  response
    .status(500)
    .json({ success: false, error: 'Error! Please check console!', code: 'INTERNAL_SERVER_ERROR' });
});

const tunnelVhost = new VirtualHost({
  host: 'chnwsrwm-3000.asse.devtunnels.ms',
  openapi: {
    ...openapi,
    servers: [
      {
        url: 'https://chnwsrwm-3000.asse.devtunnels.ms',
        name: 'Official Website',
      },
    ],
  },
});

// tunnelVhost middleware
tunnelVhost.use(logger);
tunnelVhost.use(helmet());
tunnelVhost.use(cors());

tunnelVhost.router.add(container.user.router);

// Catch tunnelVhost route not found
tunnelVhost.onNotFound((request, response) => {
  response.status(404).json({
    success: false,
    error: 'Route not found!',
    code: 'ROUTE_NOT_FOUND',
    path: request.path,
  });
});

// Catch tunnelVhost error
tunnelVhost.onError((error: unknown, _request, response) => {
  if (error instanceof HTTPResponseError) {
    response.status(error.status).json(error.toJSON());

    return;
  }

  console.error(error);

  response
    .status(500)
    .json({ success: false, error: 'Error! Please check console!', code: 'INTERNAL_SERVER_ERROR' });
});

// Create vhost for catching unknown host
const unknownVhost = new VirtualHost({
  host: '*',
});

// Return a custom 502 for unknown hosts.
unknownVhost.use((_request, response) => {
  response.status(502).end();
});

export { localhost, tunnelVhost, unknownVhost };
