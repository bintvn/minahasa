import cluster from 'node:cluster';
import { bootstrap } from './bootstrap.js';
import type { ClusterLaunchOptions } from './cluster-manager.js';
import type Minahasa from '../client.js';

async function run(): Promise<void> {
  if (!cluster.isWorker)
    throw new Error('The cluster worker entry point requires a primary process.');
  const serialized = process.env['MINAHASA_CLUSTER_BOOTSTRAP'];
  if (!serialized) throw new Error('Cluster bootstrap options are missing.');
  const options = JSON.parse(serialized) as ClusterLaunchOptions;
  delete process.env['MINAHASA_CLUSTER_BOOTSTRAP'];
  // Losing the primary must not leave an HTTP worker running independently.
  process.once('disconnect', () => process.exit(process.exitCode ?? 0));
  let app: Minahasa | undefined;
  let requested = false;
  let requestedSignal: NodeJS.Signals | undefined;
  let shutdown: Promise<void> | undefined;
  const stop = (): void => {
    if (!app || shutdown) return;
    app.beginDrain();
    shutdown = app.shutdown(requestedSignal).catch((error: unknown) => {
      console.error('Cluster worker shutdown failed:', error);
      process.exit(1);
    });
  };
  process.on('message', (message: unknown) => {
    if (
      !message ||
      typeof message !== 'object' ||
      !('type' in message) ||
      message.type !== 'minahasa:shutdown'
    )
      return;
    if (!requested) {
      requested = true;
      requestedSignal =
        'signal' in message ? (message.signal as NodeJS.Signals | undefined) : undefined;
    }
    stop();
  });
  const instance = await bootstrap(options.mode, { host: options.host, port: options.port });
  if (!('on' in instance)) throw new Error('A cluster worker must create a Minahasa instance.');
  app = instance;
  app.on('shutdown', () => {
    // Disconnect only after application and worker cleanup listeners finish.
    setImmediate(() => cluster.worker?.disconnect());
  });
  if (requested) stop();
  else process.send?.({ type: 'minahasa:ready' });
}

void run().catch((error: unknown) => {
  console.error('Cluster worker startup failed:', error);
  process.exit(1);
});
