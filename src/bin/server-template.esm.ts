import { minahasaDefaultOptions } from '../client.js';

export function serverTemplate(format: 'esm' | 'cjs'): string {
  const imports =
    format === 'esm'
      ? `import Minahasa, { defineApp, printBanner, VHostManager, envLoader, portChecker } from 'minahasa';
import entry from './minahasa.js';
import configEntry from './minahasa.config.js';`
      : `const { Minahasa, defineApp, printBanner, VHostManager, envLoader, portChecker } = require('minahasa');
const entry = require('./minahasa.js');
const configEntry = require('./minahasa.config.js');`;
  const start = format === 'esm' ? 'export default startup;' : 'module.exports = startup;';

  return `${imports}

const exported = entry.__esModule === true && entry.default ? entry.default : entry;
const hostsPrototype = exported.vhosts && Object.getPrototypeOf(exported.vhosts);
const definition = defineApp(hostsPrototype === Object.prototype || hostsPrototype === null
  ? exported
  : { vhosts: exported });
const config = configEntry?.__esModule === true ? configEntry.default : configEntry;
if (typeof config !== 'object' || config === null || Array.isArray(config))
  throw new TypeError('Expected a configuration object as the default export.');
const portOverride = process.env.MINAHASA_LISTEN_PORT;
const requestedPort = portOverride !== undefined && /^[0-9]+$/.test(portOverride)
  ? Number(portOverride)
  : portOverride ?? config.port ?? ${minahasaDefaultOptions.port};
const listenHost = process.env.MINAHASA_LISTEN_HOST ?? config.host ?? '${minahasaDefaultOptions.host}';

const startup = (async () => {
  let app;

  try {
    const listenPort = await portChecker(requestedPort, listenHost);

    printBanner(undefined, listenPort, 'loading', true, undefined);

    const { loadedFiles } = envLoader({
      nodeEnv: 'production',
    });

    printBanner(undefined, listenPort, 'loading', true, loadedFiles);

    await definition.onStartup?.();

    const vHostManager = new VHostManager();
  
    for (const vhost of Object.values(definition.vhosts)) {
      vHostManager.add(vhost);
    }

    printBanner(undefined, listenPort, 'loading', true, loadedFiles);

    app = new Minahasa(
      {
        ...config,
        host: listenHost,
        port: listenPort,
      },
      vHostManager,
    );

    app.on('ready', (port) => printBanner(app.hosts, port, 'ready', true, loadedFiles));

    app.on('shutdown', (signal) => definition.onShutdown?.(signal));

    await app.listen();

    return app;
  } catch (error) {
    try {
      if (app) await app.shutdown();
      else await definition.onShutdown?.();
    } catch (cleanupError) {
      console.error('Error cleaning up rejected application:', cleanupError);
    }
    throw error;
  }
})();

${start}
`;
}
