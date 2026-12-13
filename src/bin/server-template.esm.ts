export const serverTemplate = `import Minahasa, { printBanner, VHostManager } from 'minahasa';
import vhosts from './minahasa.js';

const vHostManager = new VHostManager();

for (const vhost of Object.values(vhosts)) {
  vHostManager.add(vhost);
}

const config = {};
const app = new Minahasa(config, vHostManager);

app.on('ready', (port) => {
  printBanner(app.hosts, port);
});

await app.listen();
`;
