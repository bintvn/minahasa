import type BaseModule from './base.module.js';
import type { ModuleRegistry } from '../registry.js';
import type { DataSource } from 'typeorm';
import { registerModuleEntities } from './db.js';

export type Container = {
  [K in keyof ModuleRegistry]: InstanceType<ModuleRegistry[K]>;
} & { dataSource: DataSource };

type ModuleConstructor = new (container: Container) => BaseModule;

export function createContainer(moduleRegistry: ModuleRegistry, db: DataSource): Container {
  const instances = new Map<keyof ModuleRegistry, BaseModule>();
  const initializing = new Set<keyof ModuleRegistry>();

  const resolveModule = <K extends keyof ModuleRegistry>(key: K): Container[K] => {
    const cached = instances.get(key);
    if (cached) return cached as Container[K];

    if (initializing.has(key))
      throw new Error(
        `Circular dependency detected on module init "${String(key)}". ` +
          `Access other modules within a method, not within the constructor.`,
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
      if (prop === 'dataSource') return db;
      if (prop === 'then' || typeof prop === 'symbol') return Reflect.get(_target, prop, receiver);
      if (typeof prop === 'string' && Object.hasOwn(moduleRegistry, prop))
        return resolveModule(prop as keyof ModuleRegistry);

      return undefined;
    },
    has(_target, prop) {
      return (
        prop === 'dataSource' || (typeof prop === 'string' && Object.hasOwn(moduleRegistry, prop))
      );
    },
    ownKeys() {
      return [...Reflect.ownKeys(moduleRegistry), 'dataSource'];
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (
        prop === 'dataSource' ||
        (typeof prop === 'string' && Object.hasOwn(moduleRegistry, prop))
      )
        return {
          enumerable: true,
          configurable: true,
        };

      return undefined;
    },
  });

  const { dataSource, ...modules } = proxy;

  registerModuleEntities({ dataSource, modules });

  return proxy;
}
