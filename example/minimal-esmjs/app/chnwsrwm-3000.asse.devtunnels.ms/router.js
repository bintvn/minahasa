import { Router } from 'minahasa';

const devTunnelRouter = new Router();

devTunnelRouter.get('/', {
  openapi: {
    description: 'description',
    summary: 'Summaryyyy',
    tags: ['index'],
  },
  handler: (request, response) => {
    response.status(200).json({
      success: true,
      host: request.host,
      message: 'Hello world!',
    });
  },
});

export { devTunnelRouter };
