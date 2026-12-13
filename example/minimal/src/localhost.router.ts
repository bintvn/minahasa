import { Router } from 'minahasa';

const localhostRouter = new Router();

localhostRouter.get('/', (request, response) => {
  response.status(200).json({
    success: true,
    host: request.host,
    message: 'Hello world!',
  });
});

export default localhostRouter;
