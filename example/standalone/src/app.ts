import { Minahasa } from 'minahasa';
import { registerRouter } from 'porterman/minahasa';
import { generateHtml } from 'porterman';
import createRouter from './router.ts';
import { users } from './user.data.ts';
import type { Config } from './config.ts';
import pkg from '../package.json' with { type: 'json' };
import { styleText } from 'node:util';

const createApp = async (config: Config) => {
  const openapiEndpoint = '/openapi.json';
  const app = new Minahasa({
    host: config.listenHost,
    port: config.listenPort,
    ssl: config.ssl && {
      enabled: true,
      port: 4003,
      cert: config.ssl.cert,
      key: config.ssl.key,
      ca: config.ssl.ca,
    },
    openapi: {
      enabled: true,
      endpoint: openapiEndpoint,
      includeUndocumented: false,
      info: {
        version: pkg.version,
      },
    },
  });
  const html = await generateHtml({
    openapiSpecUrl: openapiEndpoint,
  });

  app.use(
    registerRouter({
      html,
      path: '/docs',
    }),
  );

  app.get('/', (request, response) => {
    response.status(200).json({
      success: true,
      host: request.host,
      message: 'Welcome to Minahasa.js Standalone Example',
    });
  });

  app.router.add(createRouter(users), '/users');

  app.onNotFound((request, response) => {
    return response.status(404).json({
      success: false,
      code: 'ROUTE_NOT_FOUND',
      error: `Router path ${request.path} is not found`,
      details: {
        path: request.path,
        method: request.method,
      },
    });
  });

  app.onError((error, _request, response) => {
    if (error instanceof Error) {
      const status: number = error.message.includes('not found') ? 404 : 400;

      return response.status(status).json({
        success: false,
        message: error.message,
      });
    }

    console.error(error);

    return response.status(500).json({
      success: false,
      message: 'Internal server error. Please check console',
    });
  });

  app.on('ready', (port) => {
    const listenUrl = styleText(
      'yellow',
      `${app.isSecure ? 'https' : 'http'}://${config.listenHost}:${port}`,
    );
    console.log(`Minahasa.js Standalone Example is Ready on ${listenUrl}`);
  });

  app.on('shutdown', () => {
    // Put your graceful shutdown script here
  });

  return app;
};

export default createApp;
