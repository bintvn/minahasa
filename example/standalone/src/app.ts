import { Minahasa, envLoader } from 'minahasa';
import vhostManager from './vhost-manager.js';

envLoader();

const app = new Minahasa(
  {
    host: process.env['LISTEN_HOST'],
    port: process.env['LISTEN_PORT'] ? parseInt(process.env['LISTEN_PORT'], 10) : undefined,
  },
  vhostManager,
);

(async () => {
  try {
    app.on('ready', (port) => {
      console.log('Minahasa.js Standalone Example is Ready on Port', port);
    });

    app.on('shutdown', () => {
      // Put your graceful shutdown script here
    });

    await app.listen();
  } catch (error) {
    console.error(error);
  }
})();
