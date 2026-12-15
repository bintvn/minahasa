import path, { resolve } from 'node:path';
import type { Command } from 'commander';
import { MinahasaError } from '../../errors.js';
import { createAppLoader } from '../utils/import-virtual-host.js';
import { VHostManager } from '../../vhost-manager.js';
import Minahasa, { type MinahasaConfig, minahasaDefaultOptions } from '../../client.js';
import { watchVirtualHosts, type VirtualHostWatcher } from '../utils/watch-virtual-host.js';
import { printBanner } from '../utils/print-banner.util.js';
import { existsSync } from 'node:fs';
import { importFunction } from '../utils/import-user-config.js';
import { styleText } from 'node:util';
import { parsePort } from '../utils/cli.utils.js';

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

      const vHostManager = new VHostManager();
      const app = new Minahasa(
        {
          ...userConfig,
          host,
          port,
        },
        vHostManager,
      );

      const loadApp = createAppLoader(entryPoint);
      const initial = await loadApp();
      if (!initial) {
        const resolvedEntryPoint = path.resolve(entryPoint);
        throw new MinahasaError(
          `Entry file not exporting virtual hosts. File: ${resolvedEntryPoint}`,
        );
      }

      let current = initial;
      const stopWatching = new AbortController();
      let watcher: VirtualHostWatcher | undefined;
      app.enableShutdownSignals(() => stopWatching.abort());
      app.on('shutdown', async (signal) => {
        try {
          await watcher?.close();
        } finally {
          await current.onShutdown?.(signal);
        }
      });

      try {
        for (const vhost of Object.values(current.vhosts)) vHostManager.add(vhost);

        watcher = watchVirtualHosts(entryPoint, {
          signal: stopWatching.signal,
          onReload: async (changedFiles) => {
            const next = await loadApp();
            if (!next)
              throw new MinahasaError('Reloaded entry file does not export virtual hosts.');

            if (stopWatching.signal.aborted) {
              await next.onShutdown?.();
              return;
            }

            try {
              const manager = new VHostManager();
              for (const vhost of Object.values(next.vhosts)) manager.add(vhost);
              app.replaceVirtualHosts(manager);
            } catch (error) {
              try {
                await next.onShutdown?.();
              } catch (cleanupError) {
                console.error('Error cleaning up rejected application:', cleanupError);
              }
              throw error;
            }

            const previous = current;
            current = next;
            console.log(
              `Reloaded ${Object.keys(next.vhosts).length} VirtualHost(s):`,
              changedFiles,
            );
            if (previous.onShutdown) {
              await app.waitForHandlers(Object.values(previous.vhosts));
              await previous.onShutdown();
            }
          },
          onError: (error) => {
            console.error('Failed to reload VirtualHost:', error.message);
          },
        });

        app.on('ready', (port) => printBanner(app.hosts, port));
        await app.listen();
      } catch (error) {
        stopWatching.abort();
        await app.shutdown();
        throw error;
      }
    });
}
