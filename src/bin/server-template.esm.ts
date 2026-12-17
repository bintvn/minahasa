import type { MinahasaConfig } from '../types.js';
import { minahasaDefaultOptions } from '../client.js';

function stringLiteral(value: string): string {
  const escaped = value.replace(/['\\\u0000-\u001f\u2028\u2029\ud800-\udfff]/g, (character) => {
    return `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`;
  });
  return `'${escaped}'`;
}

function propertyLiteral(key: string): string {
  if (key === '__proto__') return `[${stringLiteral(key)}]`;
  return /^[a-zA-Z_$][\w$]*$/.test(key) ? key : stringLiteral(key);
}

function configLiteral(value: unknown, property: string, ancestors: Set<object>): string {
  if (value === null) return 'null';

  switch (typeof value) {
    case 'string':
      return stringLiteral(value);
    case 'number':
      return Object.is(value, -0) ? '-0' : String(value);
    case 'boolean':
    case 'undefined':
      return String(value);
    case 'function':
      throw new TypeError(`Cannot embed callback at ${property}.`);
    case 'object': {
      const prototype: unknown = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null)
        throw new TypeError(`Expected a plain object at ${property}.`);
      if (ancestors.has(value)) throw new TypeError(`Found a circular reference at ${property}.`);

      ancestors.add(value);
      const properties = prototype === null ? ['__proto__: null'] : [];
      for (const [key, entry] of Object.entries(value)) {
        const literal = configLiteral(entry, `${property}.${key}`, ancestors);
        properties.push(`${propertyLiteral(key)}: ${literal}`);
      }
      ancestors.delete(value);

      return properties.length ? `{ ${properties.join(', ')} }` : '{}';
    }
    default:
      throw new TypeError(`Cannot embed a ${typeof value} at ${property}.`);
  }
}

export function serverTemplate(config: MinahasaConfig, format: 'esm' | 'cjs'): string {
  const imports =
    format === 'esm'
      ? `import Minahasa, { defineApp, printBanner, VHostManager, envLoader, portChecker } from 'minahasa';
import entry from './minahasa.js';`
      : `const { Minahasa, defineApp, printBanner, VHostManager, envLoader, portChecker } = require('minahasa');
const entry = require('./minahasa.js');`;
  const start = format === 'esm' ? 'export default startup;' : 'module.exports = startup;';

  return `${imports}

const exported = entry.__esModule === true && entry.default ? entry.default : entry;
const hostsPrototype = exported.vhosts && Object.getPrototypeOf(exported.vhosts);
const definition = defineApp(hostsPrototype === Object.prototype || hostsPrototype === null
  ? exported
  : { vhosts: exported });
const config = ${configLiteral(config, 'config', new Set())};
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
