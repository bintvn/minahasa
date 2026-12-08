import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface PackageInfo {
  name: string;
  version: string;
  description?: string;
}

function readValidPackageJson(pkgPath: string): PackageInfo | null {
  if (!fs.existsSync(pkgPath)) {
    return null;
  }

  try {
    const raw = fs.readFileSync(pkgPath, 'utf8');
    const parsed: unknown = JSON.parse(raw);

    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }

    const record = parsed as Record<string, unknown>;
    const name = typeof record['name'] === 'string' ? record['name'] : null;
    const version = typeof record['version'] === 'string' ? record['version'] : null;
    const description =
      typeof record['description'] === 'string' ? record['description'] : undefined;

    if (name === null || version === null) {
      return null;
    }

    return description !== undefined ? { name, version, description } : { name, version };
  } catch {
    return null;
  }
}

function getCurrentModuleDir(): string | null {
  if (typeof __dirname === 'string') {
    return __dirname;
  }

  const stack = new Error().stack;

  if (typeof stack === 'string') {
    // Mencocokkan file:///... hingga sebelum :line:column
    const match = /(file:\/\/\/.+?):\d+:\d+/.exec(stack);
    const fileUrl = match?.[1];
    if (fileUrl !== undefined) {
      try {
        return path.dirname(fileURLToPath(fileUrl));
      } catch {
        return null;
      }
    }
  }

  return null;
}

export function getSelfPackageInfo(): PackageInfo | null {
  const moduleDir = getCurrentModuleDir();

  if (moduleDir !== null) {
    let currentDir = path.resolve(moduleDir);

    while (true) {
      const info = readValidPackageJson(path.join(currentDir, 'package.json'));
      if (info !== null) {
        return info;
      }

      const parentDir = path.dirname(currentDir);
      if (parentDir === currentDir) {
        break;
      }
      currentDir = parentDir;
    }
  }

  return null;
}

export function getSelfVersion(fallback = '0.0.0'): string {
  return getSelfPackageInfo()?.version ?? fallback;
}

export function getConsumerPackageInfo(startDir: string = process.cwd()): PackageInfo | null {
  let currentDir = path.resolve(startDir);

  while (true) {
    if (!currentDir.split(path.sep).includes('node_modules')) {
      const info = readValidPackageJson(path.join(currentDir, 'package.json'));
      if (info !== null) {
        return info;
      }
    }

    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) {
      break;
    }
    currentDir = parentDir;
  }

  const envVersion = process.env['npm_package_version'];
  if (typeof envVersion === 'string' && envVersion.length > 0) {
    return {
      name: process.env['npm_package_name'] ?? 'unknown',
      version: envVersion,
    };
  }

  return null;
}

export function getConsumerVersion(fallback = '0.0.0'): string {
  return getConsumerPackageInfo()?.version ?? fallback;
}
