import { Router } from '../../../../dist/esm/router.js';
import { NotFoundError } from '../../errors.js';
import { getPostById, getPosts } from '../../sample-data.js';

const router = new Router();

router.get('/posts', (_request, response) => {
  response.json({ success: true, data: getPosts() });
});

router.get<{ params: { id: string } }>('/posts/:id', (request, response) => {
  const id = request.params.id;
  const data = getPostById(id);

  if (!data) throw new NotFoundError(`Post with ID ${id} is not found!`);

  response.json({ success: true, data });
});

export default router;
