// src/utils/lazy-proxy.ts
export interface LazyProxy<T extends object> {
  proxy: T;
  resolve: (instance: T) => void;
}

export function createLazyProxy<T extends object>(serviceName = 'Service'): LazyProxy<T> {
  let target: T | undefined;

  const proxy = new Proxy({} as T, {
    get(_, prop) {
      if (!target) {
        throw new Error(
          `${serviceName} diakses sebelum diinisialisasi (property: "${String(prop)}"). ` +
            'Jangan panggil method dependency di dalam constructor.',
        );
      }

      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },

    set(_, prop, value) {
      if (!target) {
        throw new Error(`${serviceName} diubah sebelum diinisialisasi.`);
      }

      return Reflect.set(target, prop, value, target);
    },

    has(_, prop) {
      return target ? prop in target : false;
    },

    ownKeys() {
      return target ? Reflect.ownKeys(target) : [];
    },

    getOwnPropertyDescriptor(_, prop) {
      return target ? Object.getOwnPropertyDescriptor(target, prop) : undefined;
    },
  });

  return {
    proxy,
    resolve(instance: T) {
      target = instance;
    },
  };
}
