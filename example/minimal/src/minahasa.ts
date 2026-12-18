import minahasa, { defineApp } from 'minahasa';
import localhostRouter from './localhost.router.js';

const app = minahasa({
  openapi: {
    enabled: true,
    includeUndocumented: true,
  },
});

app.router.add(localhostRouter);

export default defineApp({ app });
