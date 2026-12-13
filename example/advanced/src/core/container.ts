import type BaseModule from './base.module.js';
import type { ModuleRegistry } from '../registry.js';

export type Container = {
  [K in keyof ModuleRegistry]: InstanceType<ModuleRegistry[K]>;
};

type ModuleConstructor = new (container: Container) => BaseModule;

export function createContainer(moduleRegistry: ModuleRegistry): Container {
  const instances = new Map<keyof ModuleRegistry, BaseModule>();
  const initializing = new Set<keyof ModuleRegistry>();
  const resolveModule = <K extends keyof ModuleRegistry>(key: K): Container[K] => {
    const cached = instances.get(key);

    if (cached) return cached as Container[K];
    if (initializing.has(key))
      throw new Error(
        `Circular dependency terdeteksi saat inisialisasi module "${String(key)}". ` +
          `Akses module lain di dalam method, bukan di dalam constructor.`,
      );

    const ModuleClass = moduleRegistry[key] as ModuleConstructor;
    initializing.add(key);

    try {
      const instance = new ModuleClass(proxy);
      instances.set(key, instance);

      return instance as Container[K];
    } finally {
      initializing.delete(key);
    }
  };

  const proxy = new Proxy({} as Container, {
    get(_target, prop, receiver) {
      if (prop === 'then' || typeof prop === 'symbol') return Reflect.get(_target, prop, receiver);
      if (Object.hasOwn(moduleRegistry, prop)) return resolveModule(prop as keyof ModuleRegistry);

      return undefined;
    },
    has(_target, prop) {
      return typeof prop === 'string' && Object.hasOwn(moduleRegistry, prop);
    },
    ownKeys() {
      return Reflect.ownKeys(moduleRegistry);
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (typeof prop === 'string' && Object.hasOwn(moduleRegistry, prop))
        return {
          enumerable: true,
          configurable: true,
        };

      return undefined;
    },
  });

  return proxy;
}
