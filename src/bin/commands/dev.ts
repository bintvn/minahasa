import path, { dirname, resolve } from 'node:path';
import type { Command } from 'commander';
import type { AppDefinition } from '../../app-definition.js';
import { MinahasaError } from '../../errors.js';
import { createAppLoader } from '../utils/import-virtual-host.js';
import { VHostManager } from '../../vhost-manager.js';
import Minahasa, { type MinahasaConfig, minahasaDefaultOptions } from '../../client.js';
import { watchVirtualHosts, type VirtualHostWatcher } from '../utils/watch-virtual-host.js';
import { printBanner } from '../utils/print-banner.util.js';
import { existsSync } from 'node:fs';
import { importFunction } from '../utils/import-user-config.js';
import { styleText } from 'node:util';
import { cli, parsePort } from '../utils/cli.utils.js';
import { envLoader } from '../../utils/env-loader.js';
import { portChecker } from '../utils/port-checker.util.js';

async function cleanUpRejectedApp(definition: AppDefinition): Promise<void> {
  try {
    await definition.onShutdown?.();
  } catch (error) {
    console.error('Error cleaning up rejected application:', error);
  }
}

export function registerDevCommand(program: Command): void {
  program
    .command('dev')
    .description('Run a development server and reload virtual hosts on file changes')
    .helpOption('--help', 'Show help')
    .option('-p, --port <number>', 'Set the development listener port', parsePort)
    .option('-h, --host <string>', 'Set the development listener host')
    .action(async (options) => {
      if (cli.isInteractive()) cli.clearScreen({ scrollback: true });

      process.env['NODE_ENV'] = 'development';
      process.env['MINAHASA_DEV'] = 'true';

      printBanner(undefined, options.port, 'loading', false, undefined);

      const { loadedFiles } = envLoader({
        nodeEnv: 'development',
      });

      printBanner(undefined, options.port, 'loading', true, loadedFiles);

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

      let port = options.port ?? userConfig.port ?? minahasaDefaultOptions.port;
      const host = options.host ?? userConfig.host ?? minahasaDefaultOptions.host;

      port = await portChecker(port, host);

      printBanner(undefined, port, 'loading', true, undefined);

      process.env['MINAHASA_LISTEN_PORT'] = String(port);
      process.env['MINAHASA_LISTEN_HOST'] = String(host);
      process.env['MINAHASA_DEV_WATCH_ROOT_PATH'] = dirname(entryPoint);

      const loadApp = createAppLoader(entryPoint);
      const initial = await loadApp();

      if (!initial) {
        const resolvedEntryPoint = path.resolve(entryPoint);
        throw new MinahasaError(
          `Entry file not exporting virtual hosts. File: ${resolvedEntryPoint}`,
        );
      }

      let app: Minahasa;
      try {
        await initial.onStartup?.();
        const manager = new VHostManager();
        for (const vhost of Object.values(initial.vhosts)) manager.add(vhost);
        app = new Minahasa({ ...userConfig, host, port }, manager);
      } catch (error) {
        await cleanUpRejectedApp(initial);
        throw error;
      }

      let current: AppDefinition | undefined = initial;
      const stopWatching = new AbortController();
      let watcher: VirtualHostWatcher | undefined;
      app.enableShutdownSignals(() => stopWatching.abort());
      app.on('shutdown', async (signal) => {
        try {
          await watcher?.close();
        } finally {
          await current?.onShutdown?.(signal);
        }
      });

      try {
        watcher = watchVirtualHosts(entryPoint, {
          signal: stopWatching.signal,
          onReload: async (changedFiles) => {
            const next = await loadApp();
            if (!next)
              throw new MinahasaError('Reloaded entry file does not export virtual hosts.');

            const previous = current;
            let previousManager: VHostManager | undefined;
            let previousStopped = false;
            try {
              stopWatching.signal.throwIfAborted();
              const manager = new VHostManager();
              for (const vhost of Object.values(next.vhosts)) manager.add(vhost);
              previousManager = app.replaceVirtualHosts(manager);
              app.setReloading(true);
              current = undefined;

              if (previous) {
                await app.waitForHandlers(Object.values(previous.vhosts));
                await previous.onShutdown?.();
              }
              previousStopped = true;
              stopWatching.signal.throwIfAborted();

              console.log(
                `Reloaded ${Object.keys(next.vhosts).length} VirtualHost(s):`,
                changedFiles,
              );
              await next.onStartup?.();
              stopWatching.signal.throwIfAborted();

              current = next;
              app.setReloading(false);
            } catch (error) {
              await cleanUpRejectedApp(next);
              if (stopWatching.signal.aborted && error === stopWatching.signal.reason) return;
              if (
                previousStopped &&
                previousManager &&
                previous &&
                (!previous.onShutdown || previous.onStartup) &&
                !stopWatching.signal.aborted
              ) {
                try {
                  app.replaceVirtualHosts(previousManager);
                  if (previous.onShutdown) await previous.onStartup?.();
                  current = previous;
                  if (!stopWatching.signal.aborted) app.setReloading(false);
                } catch (recoveryError) {
                  await cleanUpRejectedApp(previous);
                  console.error('Failed to restore previous VirtualHosts:', recoveryError);
                }
              }
              throw error;
            }
          },
          onError: (error) => {
            console.error('Failed to reload VirtualHost:', error.message);
          },
        });

        app.on('ready', (port) => printBanner(app.hosts, port, 'ready', false, loadedFiles));
        await app.listen();
      } catch (error) {
        stopWatching.abort();
        await app.shutdown();
        throw error;
      }
    });
}
