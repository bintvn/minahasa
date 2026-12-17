import cluster, { type Worker } from 'node:cluster';
import { fileURLToPath } from 'node:url';
import { MinahasaError } from '../errors.js';

const MAX_RESTARTS = 5;
const RESTART_WINDOW_MS = 60_000;
const RESTART_DELAY_MS = 250;
const STARTUP_TIMEOUT_MS = 30_000;
const SHUTDOWN_TIMEOUT_MS = 30_000;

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
    void this.shutdown(signal).catch((error: unknown) => {
      process.exitCode = 1;
      console.error('Cluster shutdown failed:', error);
    });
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
    process.on('SIGINT', this.onSignal);
    process.on('SIGTERM', this.onSignal);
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
    void this.shutdown().then(
      () => this.rejectReady(error),
      (cleanupError: unknown) => {
        console.error('Cluster shutdown failed:', cleanupError);
        this.rejectReady(error);
      },
    );
  }

  private stopWorker(worker: Worker, signal?: NodeJS.Signals): Promise<void> {
    return new Promise<void>((resolve) => {
      let forced = false;
      const forceStop = (reason: string): void => {
        if (worker.isDead() || forced) return;
        forced = true;
        process.exitCode = 1;
        console.error(`Cluster worker ${worker.id} ${reason}; terminating it.`);
        worker.kill('SIGKILL');
      };
      const timer = setTimeout(
        () => forceStop(`shutdown exceeded ${SHUTDOWN_TIMEOUT_MS} ms`),
        SHUTDOWN_TIMEOUT_MS,
      );
      worker.once('exit', (code, exitSignal) => {
        clearTimeout(timer);
        if (!forced && (code !== 0 || exitSignal)) {
          process.exitCode = 1;
          console.error(
            `Cluster worker ${worker.id} failed during shutdown (code ${code}, signal ${exitSignal}).`,
          );
        }
        resolve();
      });
      if (worker.isConnected()) {
        try {
          worker.send({ type: 'minahasa:shutdown', signal }, (error: Error | null) => {
            if (error) forceStop(`could not receive the shutdown request: ${error.message}`);
          });
        } catch (error) {
          forceStop(`could not receive the shutdown request: ${String(error)}`);
        }
      }
    });
  }

  private cleanupPrimary(signal?: NodeJS.Signals): Promise<void> {
    if (!this.onShutdown) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        process.exitCode = 1;
        const error = new MinahasaError(
          `Primary cleanup exceeded ${SHUTDOWN_TIMEOUT_MS} ms; terminating the primary.`,
        );
        console.error(error.message);
        reject(error);
        process.exit(1);
      }, SHUTDOWN_TIMEOUT_MS);
      Promise.resolve()
        .then(() => this.onShutdown?.(signal))
        .then(
          () => {
            clearTimeout(timer);
            resolve();
          },
          (error: unknown) => {
            clearTimeout(timer);
            reject(error);
          },
        );
    });
  }

  /** Drain workers and release primary resources without scheduling replacements. */
  shutdown(signal?: NodeJS.Signals): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise;
    this.stopping = true;
    this.shutdownPromise = Promise.all(
      this.slots.map((slot) => {
        clearTimeout(slot.timer);
        const worker = slot.worker;
        if (!worker || worker.process.pid === undefined || worker.isDead())
          return Promise.resolve();
        return this.stopWorker(worker, signal);
      }),
    )
      .then(async () => {
        await this.cleanupPrimary(signal);
        if (!this.failure) this.settleReady();
      })
      .finally(() => {
        process.off('SIGINT', this.onSignal);
        process.off('SIGTERM', this.onSignal);
      });
    return this.shutdownPromise;
  }
}
