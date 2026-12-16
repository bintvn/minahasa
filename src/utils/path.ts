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

export function compilePattern(
  pattern: string,
  isPrefixMatch: boolean,
): { regex: RegExp; paramNames: string[] } {
  const normalized = normalizePath(pattern);
  if (normalized === '/' && isPrefixMatch) {
    return { regex: /^(?<remainingPath>\/.*)$/, paramNames: [] };
  }

  const paramNames: string[] = [];
  const escaped = normalized
    .split('/')
    .map((segment) => {
      if (segment.startsWith(':')) {
        paramNames.push(segment.slice(1));
        return '([^/]+)';
      }
      if (segment === '*') {
        return '.*';
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');

  const suffix = isPrefixMatch ? '(?<remainingPath>/.*)?$' : '/?$';
  return {
    regex: new RegExp(`^${escaped}${suffix}`),
    paramNames,
  };
}
