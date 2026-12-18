import { Agent } from 'node:http';
import { proxy } from '@minahasa.js/http-proxy';
import { VirtualHost } from '@minahasa.js/virtual-host';
import { helmet, cors, type MinahasaRequest, type OpenapiHttpOptions } from 'minahasa';
import { createContainer } from './core/container.js';
import { HTTPResponseError, NotFoundError } from './errors.js';
import { moduleRegistry } from './registry.js';
import { logger } from './utils/logger.js';
import dataSource from './core/db.js';
import { generateHtml } from 'porterman';
import { registerRouter } from 'porterman/minahasa';

const modules = createContainer(moduleRegistry, dataSource);

const openapi: OpenapiHttpOptions = {
  enabled: true,
  includeUndocumented: false,
  $self: 'oioi',
  info: {
    title: 'Minahasa API',
    version: '0.0.0',
    description: 'test <b>set</b>',
    summary: 'Summaryyy',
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
  host: 'localhost',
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
const localPrefixes = ['/docs', '/openapi.json', '/asyncapi.json', '/files', '/users'];
const proxyFrontend = (request: MinahasaRequest) =>
  !localPrefixes.some((prefix) => request.path === prefix || request.path.startsWith(prefix + '/'));
const localHelmet = helmet();
const frontendHelmet = helmet({ contentSecurityPolicy: false });

localhost.use(logger);
localhost.use((request, response, next) => {
  const handler = proxyFrontend(request) ? frontendHelmet : localHelmet;
  return handler(request, response, next);
});
localhost.use(cors());

localhost.use(
  registerRouter({
    html: await generateHtml({
      openapiSpecUrl: 'http://localhost:3000/openapi.json',
    }),
    path: '/docs',
    localRunner: {
      origin: 'http://localhost:3000',
    },
  }),
);

const frontendAgent = new Agent({
  keepAlive: true,
  maxSockets: 80,
  maxTotalSockets: 100,
  maxFreeSockets: 5,
});

localhost.use(
  '/',
  proxy('http://localhost:5173/', {
    agent: frontendAgent,
    filter: proxyFrontend,
    ws: true,
  }),
);

localhost.serveDir('/files', './files', { listing: true, mediaPlayback: true });

localhost.router.add(modules.user.router);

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
        url: 'https://chnwsrwm-3000.asse.devtunnels.ms/',
        name: 'API',
      },
    ],
  },
});

// tunnelVhost middleware
tunnelVhost.use(logger);
tunnelVhost.use(helmet());
tunnelVhost.use(cors());

tunnelVhost.use(
  registerRouter({
    html: await generateHtml({
      openapiSpecUrl: 'https://chnwsrwm-3000.asse.devtunnels.ms/openapi.json',
    }),
    path: '/docs',
  }),
);

tunnelVhost.router.add(modules.user.router);

tunnelVhost.serveDir('/files', './files', { listing: true, mediaPlayback: true });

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

export { frontendAgent, localhost, tunnelVhost, unknownVhost };
