import { VirtualHost } from '@minahasa.js/virtual-host';
import { devTunnelRouter } from './router.js';

const devTunnelHost = new VirtualHost({
  host: 'chnwsrwm-3000.asse.devtunnels.ms',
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

devTunnelHost.router.add(devTunnelRouter);

export { devTunnelHost };
