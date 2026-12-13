import { VirtualHost } from 'minahasa';
import localhostRouter from './localhost.router.js';

const localhost = new VirtualHost({
  host: 'localhost',
  default: true,
  openapi: {
    enabled: true,
    includeUndocumented: true,
  },
});

localhost.router.add(localhostRouter);

export default localhost;
