import type { Router } from '../router.js';
import type { Socket } from 'node:net';
import { finished } from 'node:stream/promises';
import type { Application } from '../application.js';
import { compilePattern, normalizePath } from '../utils/path.js';
import type { MinahasaRequest, MinahasaResponse } from '../types.js';
import { setRequestMatch } from '../request-observation.js';
import { dispatchRealtimeUpgrade, getWebSocketHead } from '../websocket-upgrade.js';
import { copyJSON } from '../utils/json.js';
import { snapshotAsyncapi, type RealtimeDocumentMount } from './documents.js';
import type { RealtimeAdapter, RealtimeCloseReason, RealtimeInstance } from './types.js';

export interface RealtimeRegistration {
  readonly pattern: string;
  readonly adapter: RealtimeAdapter<unknown>;
  /** Number of ordinary routes registered before this endpoint. */
  readonly position: number;
}

export interface MountSource {
  layer: object;
  router: Router;
  registration: RealtimeRegistration;
  pattern: string;
  prefix: string;
  present(): boolean;
  enabled(): boolean;
}

function describe(
  application: Application,
  source: MountSource,
  specs: { openapi: boolean; asyncapi: boolean },
) {
  const { adapter } = source.registration;
  const { pattern } = source;
  const descriptor = adapter.describe({
    vhost: application,
    pattern,
    asyncapiEnabled: specs.asyncapi,
  });
  const methods = descriptor?.httpMethods ?? [];
  if (
    !Array.isArray(methods) ||
    methods.some((method) => !['GET', 'POST', 'OPTIONS'].includes(method)) ||
    (descriptor?.upgrade !== undefined && typeof descriptor.upgrade !== 'boolean') ||
    (descriptor?.pathPolicy !== undefined &&
      descriptor.pathPolicy !== 'static' &&
      descriptor.pathPolicy !== 'parameters') ||
    (!descriptor?.upgrade && !methods.length)
  ) {
    throw new TypeError(`Invalid realtime transport for ${adapter.name} at ${pattern}.`);
  }
  const { regex, paramNames } = compilePattern(pattern, false);
  if (pattern.includes('*') || (descriptor.pathPolicy === 'static' && paramNames.length)) {
    throw new TypeError(`Unsupported realtime path ${pattern} for ${adapter.name}.`);
  }
  if (paramNames.some((name) => !name) || new Set(paramNames).size !== paramNames.length)
    throw new TypeError(`Invalid realtime parameters at ${pattern}.`);
  return {
    ...source,
    regex,
    paramNames,
    name: adapter.name,
    upgrade: descriptor.upgrade === true,
    httpMethods: [...methods],
    methods: new Set<string>(methods),
    openapi:
      specs.openapi && descriptor.openapi !== undefined ? copyJSON(descriptor.openapi) : undefined,
    openapiUndocumented: descriptor.openapiUndocumented === true,
    ...(specs.asyncapi && descriptor.asyncapi !== undefined
      ? { asyncapi: snapshotAsyncapi(descriptor.asyncapi)! }
      : {}),
  };
}
type Mount = ReturnType<typeof describe>;

// Only HTTP routes can have a wildcard. It can span multiple segments,
// including in the middle of a pattern.
function overlaps(pattern: string, other: string): boolean {
  const left = pattern.slice(1).split('/');
  let offsets = new Set([0]);
  for (const token of other.slice(1).split('/')) {
    const next = new Set<number>();
    for (const index of offsets) {
      const value = left[index];
      if (value === undefined) continue;
      if (token === '*') {
        for (let end = index + 1; end <= left.length; end++) next.add(end);
      } else if (
        value === token ||
        (value && token && (value.startsWith(':') || token.startsWith(':')))
      ) {
        next.add(index + 1);
      }
    }
    offsets = next;
  }
  return offsets.has(left.length);
}

interface Activation {
  controller: AbortController;
  cleanup: Array<() => void | Promise<void>>;
  lateCleanups?: Promise<void>[];
  sockets: Set<Socket>;
  responses: Set<MinahasaResponse>;
  ready: Promise<void>;
  drained?: Promise<void>;
  reason?: RealtimeCloseReason;
  failed?: boolean;
  instance?: RealtimeInstance<unknown>;
}

const cleanupTimeout = 5_000;

// A router remount replaces the layer, and re-adding a host replaces the registry.
// Only the adapter definition and effective pattern stay stable within that host.
export type RealtimeCleanups = WeakMap<RealtimeAdapter<unknown>, Map<string, Promise<void>>>;

export class RealtimeRegistry {
  private mounts: Mount[];
  private readonly active = new Map<Mount, Activation>();
  private readonly retiring = new Map<Mount, Promise<boolean>>();
  private readonly forceCleanups = new Set<() => void>();
  private reportError?: (error: Error) => void;
  private draining = false;
  private closed = false;

  constructor(
    private readonly application: Application,
    private readonly cleanups: RealtimeCleanups,
    sources: MountSource[],
    http: { method: string; pattern: string }[],
    specs: { openapi: boolean; asyncapi: boolean },
  ) {
    this.mounts = sources.map((source) => {
      try {
        return describe(application, source, specs);
      } catch (cause) {
        throw new Error(
          `Realtime ${source.registration.adapter.name} ${source.pattern} on ${application.describeTarget()}: ${(cause as Error).message}`,
          { cause },
        );
      }
    });
    const conflict = (mount: Mount, other: string) => {
      throw new Error(
        `Realtime conflict on ${application.describeTarget()}: ${mount.registration.adapter.name} ${mount.pattern} conflicts with ${other}.`,
      );
    };
    for (const [index, mount] of this.mounts.entries()) {
      for (const earlier of this.mounts.slice(0, index)) {
        if (
          ((mount.upgrade && earlier.upgrade) ||
            [...mount.methods].some((m) => earlier.methods.has(m))) &&
          overlaps(mount.pattern, earlier.pattern)
        )
          conflict(mount, earlier.registration.adapter.name + ' ' + earlier.pattern);
      }
      for (const route of http) {
        if (
          (route.method === 'ALL' ? mount.methods.size > 0 : mount.methods.has(route.method)) &&
          overlaps(mount.pattern, route.pattern)
        )
          conflict(mount, route.method + ' ' + route.pattern);
      }
    }
  }

  public documents(): RealtimeDocumentMount[] {
    return this.mounts.filter(
      (mount) => mount.present() && mount.enabled() && !this.active.get(mount)?.failed,
    );
  }

  public findSpecConflict(endpoint: string): string | undefined {
    const mount = this.mounts.find((entry) => entry.present() && overlaps(entry.pattern, endpoint));
    return mount && `${mount.name} ${mount.pattern}`;
  }

  get hasMounts(): boolean {
    return this.mounts.length > 0;
  }

  get hasUpgrade(): boolean {
    return this.mounts.some((m) => m.upgrade && m.enabled());
  }

  async activate(reportError: (error: Error) => void): Promise<void> {
    this.reportError = reportError;
    await Promise.all(this.reconcile());
  }

  update(snapshot: RealtimeRegistry): void {
    this.mounts = snapshot.mounts.map(
      (mount) =>
        this.mounts.find(
          (old) => old.layer === mount.layer && old.registration === mount.registration,
        ) ?? mount,
    );
    this.refresh();
  }

  refresh(): void {
    for (const ready of this.reconcile()) void ready.catch((error) => this.report(error));
  }

  private reconcile(): Promise<void>[] {
    const started: Promise<void>[] = [];
    if (!this.reportError || this.closed) return started;
    const mounts = this.mounts;
    const running = this.application.isRunning;
    const desired = running ? mounts.filter((mount) => mount.enabled()) : [];
    for (const [mount, activation] of this.active) {
      if (desired.includes(mount)) continue;
      this.retire(mount, activation, 'removed');
      // A synchronous abort listener may already have reconciled a newer configuration.
      if (this.mounts !== mounts || this.application.isRunning !== running || this.closed)
        return started;
    }
    if (this.draining) return started;

    for (const mount of desired) {
      if (this.active.has(mount)) continue;
      const activation: Activation = {
        controller: new AbortController(),
        cleanup: [],
        sockets: new Set(),
        responses: new Set(),
        ready: Promise.resolve(),
      };
      this.active.set(mount, activation);
      activation.ready = this.open(mount, activation);
      started.push(activation.ready);
    }
    return started;
  }

  private async open(mount: Mount, item: Activation) {
    await this.cleanups.get(mount.registration.adapter)?.get(mount.pattern);
    if (item.controller.signal.aborted) return;
    try {
      const instance = await mount.registration.adapter.create({
        vhost: this.application,
        pattern: mount.pattern,
        signal: item.controller.signal,
        reportError: (error) => this.report(error),
        onCleanup: (fn) => {
          if (!item.reason) {
            item.cleanup.push(fn);
            return;
          }
          // A cancelled create() can still acquire resources. Release them immediately.
          const task = Promise.resolve()
            .then(fn)
            .catch((error) => this.report(error));
          (item.lateCleanups ??= []).push(task);
        },
      });
      if (!instance || typeof instance.close !== 'function')
        throw new TypeError(`Missing realtime close handler at ${mount.pattern}.`);
      if (item.reason) {
        await instance.close(item.reason);
        return;
      }
      item.instance = instance;
      if (
        !('server' in instance) ||
        (mount.upgrade && typeof instance.handleUpgrade !== 'function') ||
        (mount.methods.size && typeof instance.handleHttp !== 'function')
      )
        throw new TypeError(`Incomplete realtime instance at ${mount.pattern}.`);
      if (this.draining) this.drainInstance(item);
    } catch (cause) {
      if (item.reason) {
        if (cause !== item.controller.signal.reason) this.report(cause);
        return;
      }
      item.failed = true;
      this.application.invalidateRealtimeDocuments();
      await this.stop(mount, item, 'startup-failed', Promise.resolve());
      throw new Error(
        `Realtime ${mount.name} ${mount.pattern} failed to start: ${cause instanceof Error ? cause.message : String(cause)}`,
        { cause },
      );
    }
  }

  beginDrain(): void {
    if (this.draining) return;
    this.draining = true;
    for (const item of this.active.values()) this.drainInstance(item);
  }

  private drainInstance(item: Activation): void {
    const instance = item.instance;
    if (item.drained || !instance?.drain) return;
    // Mark first for reentrant calls, then stop admission before beginDrain() returns.
    item.drained = Promise.resolve();
    try {
      item.drained = Promise.resolve(instance.drain()).catch((error) => this.report(error));
    } catch (error) {
      this.report(error);
    }
  }

  private retire(mount: Mount, item: Activation, reason: RealtimeCloseReason): void {
    this.active.delete(mount);
    const pending = this.stop(mount, item, reason, item.ready);
    this.retiring.set(mount, pending);
    void pending.then(() => {
      if (this.retiring.get(mount) === pending) this.retiring.delete(mount);
    });
  }

  private beginCleanup({ registration, pattern }: Mount): () => void {
    const { adapter } = registration;
    let paths = this.cleanups.get(adapter);
    if (!paths) {
      paths = new Map();
      this.cleanups.set(adapter, paths);
    }
    const { promise, resolve } = Promise.withResolvers<void>();
    paths.set(pattern, promise);
    return () => {
      if (paths.get(pattern) === promise) paths.delete(pattern);
      resolve();
    };
  }

  private async stop(
    mount: Mount,
    item: Activation,
    reason: RealtimeCloseReason,
    ready: Promise<void>,
  ) {
    if (item.reason) {
      await ready.catch(() => {});
      return false;
    }
    item.reason = reason;
    // Abort listeners can synchronously remount the same endpoint.
    const finishCleanup = this.beginCleanup(mount);
    item.controller.abort();
    const instance = item.instance;
    delete item.instance;
    const close = Promise.resolve().then(() => instance?.close(reason));
    const runCleanup = async () => {
      for (const fn of item.cleanup.splice(0).reverse()) {
        try {
          await fn();
        } catch (error) {
          this.report(error);
        }
      }
    };

    let cleanupTask: Promise<void> | undefined;
    const cleanup = () => (cleanupTask ??= runCleanup());
    // A deadline can release shutdown while the adapter is still using its resources.
    const settled = Promise.allSettled([close, close.then(cleanup, cleanup), ready, item.drained])
      .then(async ([result]) => {
        // create(), close() and even a late cleanup can register more callbacks.
        while (item.lateCleanups?.length) await Promise.allSettled(item.lateCleanups.splice(0));
        if (result.status === 'fulfilled')
          return this.force(item) || (result.value?.forced ?? false);
        this.report(result.reason);
        return this.force(item);
      })
      .finally(finishCleanup);

    let timer: NodeJS.Timeout | undefined;
    let force!: () => void;
    const expired = new Promise<boolean>((resolve) => {
      force = () => {
        this.force(item);
        void cleanup();
        resolve(true);
      };
      this.forceCleanups.add(force);
      timer = setTimeout(() => {
        this.report(new Error(`Realtime cleanup timed out (${reason}).`));
        force();
      }, cleanupTimeout);
    });
    try {
      return await Promise.race([settled, expired]);
    } finally {
      clearTimeout(timer);
      this.forceCleanups.delete(force);
    }
  }

  forceClose(): void {
    for (const cleanup of this.forceCleanups) cleanup();
  }

  private force(item: Activation): boolean {
    let forced = false;
    for (const socket of item.sockets) {
      if (socket.destroyed) continue;
      forced = true;
      socket.destroy();
    }
    for (const response of item.responses) {
      if (response.destroyed || response.writableFinished) continue;
      forced = true;
      response.destroy();
    }
    return forced;
  }

  private report(cause: unknown): void {
    this.reportError?.(cause instanceof Error ? cause : new Error(String(cause)));
  }

  async whenReady(throwOnFailure = false): Promise<void> {
    const observed = new Set<Promise<unknown>>();
    while (true) {
      const pending = [
        ...[...this.active.values()].map((item) => item.ready),
        ...this.retiring.values(),
      ].filter((task) => !observed.has(task));
      if (!pending.length) return;
      for (const task of pending) observed.add(task);
      if (throwOnFailure) await Promise.all(pending);
      else await Promise.allSettled(pending);
    }
  }

  async close(reason: RealtimeCloseReason): Promise<boolean> {
    this.closed = true;
    this.beginDrain();
    let forced = false;
    for (const [mount, item] of [...this.active].reverse()) {
      if (!this.active.has(mount)) continue;
      this.retire(mount, item, reason);
      if (reason === 'startup-failed') {
        const result = await this.retiring.get(mount);
        forced ||= result ?? false;
      }
    }
    return (await Promise.all(this.retiring.values())).some(Boolean) || forced;
  }

  lookup<T>(definition: RealtimeAdapter<T>, pattern?: string): T | undefined {
    const full = pattern === undefined ? undefined : normalizePath(pattern);
    const candidates = this.mounts.filter(
      (m) =>
        m.registration.adapter === definition &&
        m.present() &&
        (full === undefined || m.pattern === full),
    );
    if (candidates.length > 1)
      throw new Error(`Multiple mounts for ${definition.name}. Specify the full pattern.`);
    const mount = candidates[0];
    if (!mount?.enabled() || !this.application.isRunning) return undefined;
    return this.active.get(mount)?.instance?.server as T | undefined;
  }

  select(request: MinahasaRequest): Selection | undefined {
    const upgrade = getWebSocketHead(request) !== undefined;
    const path = normalizePath(request.path);
    for (const mount of this.mounts) {
      if (
        !(upgrade ? mount.upgrade : mount.methods.has(request.method ?? 'GET')) ||
        !mount.present()
      )
        continue;
      const match = mount.regex.exec(path);
      if (!match) continue;
      return {
        mount,
        match,
        upgrade,
        dispatch: async (response) => {
          const item = this.active.get(mount);
          const instance = item?.instance;
          const context = { request, response };
          setRequestMatch(request, 'route', mount.pattern);
          if (
            !mount.present() ||
            !mount.enabled() ||
            !this.application.isRunning ||
            !item ||
            !instance ||
            (this.draining && (upgrade || !instance.acceptsDuringDrain?.(context)))
          ) {
            response.status(503).end();
          } else if (upgrade) {
            await dispatchRealtimeUpgrade(request, response, item.controller.signal, (context) =>
              instance.handleUpgrade!({
                ...context,
                claim: () => {
                  const handoff = context.claim();
                  item.sockets.add(handoff.socket);
                  handoff.socket.once('close', () => item.sockets.delete(handoff.socket));
                  return handoff;
                },
              }),
            );
          } else {
            item.responses.add(response);
            const controller = new AbortController();
            const signal = AbortSignal.any([item.controller.signal, controller.signal]);
            try {
              const handling = instance.handleHttp!(context);
              const finishedResponse = finished(response, { cleanup: true, signal });
              await Promise.race([
                finishedResponse,
                Promise.resolve(handling).then(() => finishedResponse),
              ]);
            } catch (error) {
              if (!response.destroyed && !item.controller.signal.aborted) throw error;
            } finally {
              controller.abort();
              if (response.writableFinished || response.destroyed) item.responses.delete(response);
              else response.once('close', () => item.responses.delete(response));
            }
          }
        },
      };
    }
    return undefined;
  }
}

export interface Selection {
  mount: Mount;
  match: RegExpExecArray;
  upgrade: boolean;
  dispatch(response: MinahasaResponse): Promise<void>;
}
