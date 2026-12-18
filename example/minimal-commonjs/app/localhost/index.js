const { VirtualHost } = require('@minahasa.js/virtual-host');
const localhostRouter = require('./router');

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

module.exports = localhost;
