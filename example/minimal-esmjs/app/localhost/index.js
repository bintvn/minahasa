import { VirtualHost } from '@minahasa.js/virtual-host';
import { localhostRouter } from './router.js';

const localhost = new VirtualHost({
  host: 'localhost',
  default: true,
  openapi: {
    enabled: true,
    includeUndocumented: true,
    tags: [
      {
        name: 'others',
        summary: 'Others',
        description: 'Others description',
        kind: 'nav',
      },
      {
        name: 'index',
        summary: 'Index',
        description: 'Index description',
        parent: 'others',
        kind: 'nav',
      },
    ],
  },
});

localhost.router.add(localhostRouter);

export { localhost };
