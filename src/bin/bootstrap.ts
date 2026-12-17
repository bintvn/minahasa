import path, { dirname, resolve } from 'node:path';
import type { AppDefinition } from '../app-definition.js';
import { MinahasaError } from '../errors.js';
import { createAppLoader } from './utils/import-virtual-host.js';
import { VHostManager } from '../vhost-manager.js';
import Minahasa, { type MinahasaConfig, minahasaDefaultOptions } from '../client.js';
import { watchVirtualHosts, type VirtualHostWatcher } from './utils/watch-virtual-host.js';
import { printBanner } from './utils/print-banner.util.js';
import { existsSync } from 'node:fs';
import { importFunction } from './utils/import-user-config.js';
import { cli } from './utils/cli.utils.js';
import { envLoader } from '../utils/env-loader.js';
import { portChecker } from './utils/port-checker.util.js';
import { resolveClusterMode, type WorkerCount } from './utils/cluster-options.js';
import nodeCluster from 'node:cluster';
import type { ClusterManager } from './cluster-manager.js';
import { createProcessLifecycles } from './utils/process-lifecycle.js';

async function cleanUpRejectedApp(definition: AppDefinition): Promise<void> {
  try {
    await definition.onShutdown?.();
  } catch (error) {
    console.error('Error cleaning up rejected application:', error);
  }
}

export type BootstrapOptions = { host?: string; port?: number; workers?: WorkerCount };

export async function bootstrap(
  mode: 'development' | 'production',
  options: BootstrapOptions = {},
): Promise<Minahasa | ClusterManager> {
  if (cli.isInteractive()) cli.clearScreen({ scrollback: true });

  const development = mode === 'development';
  process.env['NODE_ENV'] = mode;
  if (development) {
    process.env['MINAHASA_DEV'] = 'true';
    delete process.env['MINAHASA_PRODUCTION'];
  } else {
    process.env['MINAHASA_PRODUCTION'] = 'true';
    delete process.env['MINAHASA_DEV'];
    delete process.env['MINAHASA_DEV_WATCH_ROOT_PATH'];
  }
  delete process.env['MINAHASA_LISTEN_PORT'];
  delete process.env['MINAHASA_LISTEN_HOST'];

  printBanner(undefined, options.port, 'loading', false, undefined);
  const { loadedFiles } = envLoader({ nodeEnv: mode });
  printBanner(undefined, options.port, 'loading', true, loadedFiles);

  const candidates = development
    ? ['./src/minahasa.ts', './app/minahasa.js']
    : ['./.minahasa/minahasa.js'];
  const entryPoint = candidates.find((file) => existsSync(file));
  if (!entryPoint)
    throw new MinahasaError(
      development
        ? `Cannot find entry point file. ${candidates.join(',')}`
        : 'Cannot find built application. Run "minahasa build" first.',
    );

  const configPath = development
    ? ['minahasa.config.ts', 'minahasa.config.js'].find((file) => existsSync(file))
    : './.minahasa/minahasa.config.js';
  if (!development && !existsSync(configPath!))
    throw new MinahasaError(
      'Built configuration is missing. Run "minahasa build" again to regenerate production output.',
    );

  const imported = configPath ? await importFunction<unknown>(resolve(configPath)) : {};
  const userConfig =
    imported &&
    typeof imported === 'object' &&
    '__esModule' in imported &&
    imported.__esModule === true &&
    'default' in imported
      ? imported.default
      : imported;
  if (typeof userConfig !== 'object' || userConfig === null || Array.isArray(userConfig))
    throw new MinahasaError('Expected a configuration object as the default export.');
  const config = userConfig as MinahasaConfig;
  const lifecycles = createProcessLifecycles(config);

  const worker = nodeCluster.isWorker;
  const cluster = worker
    ? { enabled: false as const }
    : resolveClusterMode(config.cluster, options.workers);

  let port = options.port ?? config.port ?? minahasaDefaultOptions.port;
  const host = options.host ?? config.host ?? minahasaDefaultOptions.host;

  if (!worker) port = await portChecker(port, host);

  process.env['MINAHASA_LISTEN_PORT'] = String(port);
  process.env['MINAHASA_LISTEN_HOST'] = String(host);

  if (cluster.enabled) {
    const { ClusterManager } = await import('./cluster-manager.js');
    try {
      await lifecycles.primary.start();
      return await new ClusterManager({ mode, host, port, workers: cluster.workers }, (signal) =>
        lifecycles.primary.shutdown(signal),
      ).start();
    } catch (error) {
      await lifecycles.primary.shutdown();
      throw error;
    }
  }

  printBanner(undefined, port, 'loading', true, undefined);

  if (development) process.env['MINAHASA_DEV_WATCH_ROOT_PATH'] = dirname(entryPoint);

  try {
    if (!worker) await lifecycles.primary.start();
    await lifecycles.worker.start();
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
      app = new Minahasa({ ...config, host, port }, manager);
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
        try {
          await current?.onShutdown?.(signal);
        } catch (error) {
          process.exitCode = 1;
          throw error;
        } finally {
          await lifecycles.worker.shutdown(signal);
          await lifecycles.primary.shutdown(signal);
        }
      }
    });

    try {
      if (development && !worker)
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

      app.on('ready', (port) => printBanner(app.hosts, port, 'ready', true, loadedFiles));
      await app.listen();
    } catch (error) {
      stopWatching.abort();
      await app.shutdown();
      throw error;
    }
    return app;
  } catch (error) {
    await lifecycles.worker.shutdown();
    await lifecycles.primary.shutdown();
    throw error;
  }
}
