import path, { resolve } from 'node:path';
import { InvalidArgumentError, type Command } from 'commander';
import { MinahasaError } from '../../errors.js';
import { createVirtualHostDetector } from '../utils/import-virtual-host.js';
import { VHostManager } from '../../vhost-manager.js';
import Minahasa, { type MinahasaConfig, minahasaDefaultOptions } from '../../client.js';
import { watchVirtualHosts } from '../utils/watch-virtual-host.js';
import { printBanner } from '../utils/print-banner.util.js';
import { existsSync } from 'node:fs';
import { importFunction } from '../utils/import-user-config.js';
import { styleText } from 'node:util';

function parsePort(value: string): number {
  const port = Number(value);

  if (!/^\d+$/.test(value) || port > 65535)
    throw new InvalidArgumentError('Port must be an integer from 0 to 65535.');

  return port;
}

export function registerDevCommand(program: Command): void {
  program
    .command('dev')
    .description('Run a development server and reload virtual hosts on file changes')
    .helpOption('--help', 'Show help')
    .option('-p, --port <number>', 'Set the development listener port', parsePort)
    .option('-h, --host <string>', 'Set the development listener host')
    .action(async (options) => {
      let entryPoint: string | undefined;
      const entryPointCandidate = ['./src/minahasa.ts', './app/minahasa.js'];

      for (const file of entryPointCandidate) {
        if (existsSync(file)) entryPoint = file;
      }

      if (!entryPoint)
        throw new MinahasaError(`Cannot find entry point file. ${entryPointCandidate.join(',')}`);

      const userConfigPath = entryPoint.includes('.ts')
        ? `./minahasa.config.ts`
        : `./minahasa.config.js`;
      const userConfig = await importFunction<MinahasaConfig>(resolve(userConfigPath));

      if (!userConfig)
        throw new MinahasaError(
          styleText('red', `Cannot load MinahasaConfig on ${resolve(userConfigPath)}`),
        );

      const port = options.port ?? userConfig.port ?? minahasaDefaultOptions.port;
      const host = options.host ?? userConfig.host ?? minahasaDefaultOptions.host;

      process.env['NODE_ENV'] = 'development';
      process.env['MINAHASA_DEV'] = 'true';
      process.env['MINAHASA_LISTEN_PORT'] = String(port);
      process.env['MINAHASA_LISTEN_HOST'] = String(host);

      const detectVirtualHosts = createVirtualHostDetector(entryPoint);
      const vhosts = await detectVirtualHosts();

      if (!vhosts) {
        const resolvedEntryPoint = path.resolve(entryPoint);

        throw new MinahasaError(
          `Entry file not exporting virtual hosts. File: ${resolvedEntryPoint}`,
        );
      }

      const vHostManager = new VHostManager();

      for (const vhost of Object.values(vhosts)) {
        vHostManager.add(vhost);
      }

      const app = new Minahasa(
        {
          port,
          host,
          trustProxy: true,
        },
        vHostManager,
      );

      const watcher = watchVirtualHosts(entryPoint, {
        onReload: (updatedVHosts, changedFiles) => {
          vHostManager.clear();

          for (const vhost of Object.values(updatedVHosts)) {
            vHostManager.add(vhost);
          }

          console.log(
            `Reloaded ${Object.keys(updatedVHosts).length} VirtualHost(s):`,
            changedFiles,
          );
        },
        onError: (error) => {
          console.error('Failed to reload VirtualHost:', error.message);
        },
      });

      app.on('shutdown', () => {
        console.log(`Shutting down watcher...`);
        watcher.close();
        console.log(`Shutting down watcher... Done`);
      });

      app.on('ready', (port) => {
        printBanner(app.hosts, port);
      });

      await app.listen();
    });
}
