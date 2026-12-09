export function normalizePath(path: string): string {
  if (!path || path === '/') return '/';
  const withLeading = path.startsWith('/') ? path : `/${path}`;
  return withLeading.length > 1 && withLeading.endsWith('/')
    ? withLeading.slice(0, -1)
    : withLeading;
}

export function joinPaths(prefix: string, path: string): string {
  const cleanPrefix = normalizePath(prefix);
  const cleanPath = normalizePath(path);
  if (cleanPrefix === '/') return cleanPath;
  if (cleanPath === '/') return cleanPrefix;
  return `${cleanPrefix}${cleanPath}`;
}
