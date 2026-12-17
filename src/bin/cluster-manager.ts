import cluster, { type Worker } from 'node:cluster';
import { fileURLToPath } from 'node:url';
import { MinahasaError } from '../errors.js';

const MAX_RESTARTS = 5;
const RESTART_WINDOW_MS = 60_000;
const RESTART_DELAY_MS = 250;
const STARTUP_TIMEOUT_MS = 30_000;

export type ClusterLaunchOptions = {
  mode: 'development' | 'production';
  host: string;
  port: number;
  workers: number;
};

type WorkerSlot = {
  worker?: Worker;
  ready: boolean;
  restarts: number[];
  timer?: ReturnType<typeof setTimeout>;
};

/** Own worker creation and bounded recovery for one CLI invocation. */
export class ClusterManager {
  private readonly slots: WorkerSlot[] = [];
  private stopping = false;
  private ready = false;
  private failure: Error | undefined;
  private shutdownPromise: Promise<void> | undefined;
  private settleReady!: () => void;
  private rejectReady!: (error: Error) => void;
  private readonly onSignal = (signal: NodeJS.Signals) => {
    void this.shutdown(signal);
  };

  constructor(
    private readonly options: ClusterLaunchOptions,
    private readonly onShutdown?: (signal?: NodeJS.Signals) => Promise<void>,
  ) {}

  async start(): Promise<this> {
    if (!cluster.isPrimary)
      throw new MinahasaError('Only the primary can start a cluster manager.');
    cluster.setupPrimary({
      exec: fileURLToPath(new URL('./cluster-worker.js', import.meta.url)),
      args: [],
      windowsHide: true,
    });
    const ready = new Promise<void>((resolve, reject) => {
      this.settleReady = resolve;
      this.rejectReady = reject;
    });
    process.once('SIGINT', this.onSignal);
    process.once('SIGTERM', this.onSignal);
    try {
      for (let index = 0; index < this.options.workers; index++) {
        const slot: WorkerSlot = { ready: false, restarts: [] };
        this.slots.push(slot);
        this.launch(slot);
      }
    } catch (error) {
      this.fail(error instanceof Error ? error : new Error(String(error)));
    }
    await ready;
    return this;
  }

  private launch(slot: WorkerSlot): void {
    if (this.stopping) return;
    const worker = cluster.fork({ MINAHASA_CLUSTER_BOOTSTRAP: JSON.stringify(this.options) });
    slot.worker = worker;
    slot.ready = false;
    console.log(`Cluster worker ${worker.id} started (PID ${worker.process.pid}).`);
    slot.timer = setTimeout(() => {
      console.error(
        `Cluster worker ${worker.id} did not become ready within ${STARTUP_TIMEOUT_MS} ms.`,
      );
      // Kill the process directly so this failure remains eligible for replacement.
      worker.process.kill('SIGKILL');
    }, STARTUP_TIMEOUT_MS);
    worker.on('message', (message: unknown) => {
      if (
        this.stopping ||
        slot.ready ||
        !message ||
        typeof message !== 'object' ||
        !('type' in message) ||
        message.type !== 'minahasa:ready'
      )
        return;
      clearTimeout(slot.timer);
      slot.ready = true;
      if (this.slots.length === this.options.workers && this.slots.every((entry) => entry.ready)) {
        this.ready = true;
        console.log(
          `Cluster ready with ${this.options.workers} worker(s) on ${this.options.host}:${this.options.port}.`,
        );
        this.settleReady();
      }
    });
    worker.on('error', (error) => {
      console.error(`Cluster worker ${worker.id} error:`, error);
      if (worker.process.pid === undefined) {
        this.fail(error);
        return;
      }
      if (!worker.isDead()) worker.process.kill('SIGKILL');
    });
    worker.once('exit', (code, signal) => {
      clearTimeout(slot.timer);
      slot.ready = false;
      if (this.stopping) return;
      if (worker.exitedAfterDisconnect) {
        console.log(`Cluster worker ${worker.id} stopped intentionally and will not be restarted.`);
        if (!this.ready)
          this.fail(
            new MinahasaError('A cluster worker stopped intentionally before startup completed.'),
          );
        return;
      }
      const now = Date.now();
      slot.restarts = slot.restarts.filter((time) => now - time < RESTART_WINDOW_MS);
      console.error(`Cluster worker ${worker.id} exited (code ${code}, signal ${signal}).`);
      if (slot.restarts.length >= MAX_RESTARTS) {
        this.fail(
          new MinahasaError(
            `Cluster worker restart limit reached (${MAX_RESTARTS} replacements in ${RESTART_WINDOW_MS} ms).`,
          ),
        );
        return;
      }
      slot.restarts.push(now);
      slot.timer = setTimeout(() => {
        try {
          this.launch(slot);
        } catch (error) {
          this.fail(error instanceof Error ? error : new Error(String(error)));
        }
      }, RESTART_DELAY_MS);
    });
  }

  private fail(error: Error): void {
    if (this.failure) return;
    this.failure = error;
    console.error('Cluster failed:', error.message);
    process.exitCode = 1;
    // Wait for remaining workers to exit before reporting startup failure.
    void this.shutdown().then(() => this.rejectReady(error));
  }

  /** Stop worker processes without scheduling replacements. */
  shutdown(signal?: NodeJS.Signals): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise;
    this.stopping = true;
    process.off('SIGINT', this.onSignal);
    process.off('SIGTERM', this.onSignal);
    this.shutdownPromise = Promise.all(
      this.slots.map((slot) => {
        clearTimeout(slot.timer);
        const worker = slot.worker;
        if (!worker || worker.process.pid === undefined || worker.isDead())
          return Promise.resolve();
        return new Promise<void>((resolve) => {
          worker.once('exit', () => resolve());
          worker.kill('SIGKILL');
        });
      }),
    ).then(async () => {
      await this.onShutdown?.(signal);
      if (!this.failure) this.settleReady();
    });
    return this.shutdownPromise;
  }
}
