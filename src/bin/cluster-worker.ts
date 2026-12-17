import cluster from 'node:cluster';
import { bootstrap } from './bootstrap.js';
import type { ClusterLaunchOptions } from './cluster-manager.js';

async function run(): Promise<void> {
  if (!cluster.isWorker)
    throw new Error('The cluster worker entry point requires a primary process.');
  const serialized = process.env['MINAHASA_CLUSTER_BOOTSTRAP'];
  if (!serialized) throw new Error('Cluster bootstrap options are missing.');
  const options = JSON.parse(serialized) as ClusterLaunchOptions;
  delete process.env['MINAHASA_CLUSTER_BOOTSTRAP'];
  // Losing the primary must not leave an HTTP worker running independently.
  process.once('disconnect', () => process.exit(process.exitCode ?? 0));
  const app = await bootstrap(options.mode, { host: options.host, port: options.port });
  if ('on' in app)
    app.on('shutdown', () => {
      // Disconnect only after application and worker cleanup listeners finish.
      setImmediate(() => cluster.worker?.disconnect());
    });
  process.send?.({ type: 'minahasa:ready' });
}

void run().catch((error: unknown) => {
  console.error('Cluster worker startup failed:', error);
  process.exit(1);
});
