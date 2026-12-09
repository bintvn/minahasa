import { basename, dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Command } from 'commander';
import type { Minahasa } from '../../client.js';
import { Openapi } from '../../openapi.js';
import type { VirtualHost } from '../../vhost.js';

type OpenapiSource = Pick<Minahasa, 'generateOpenapiDocuments'>;

function isOpenapiSource(value: unknown): value is OpenapiSource {
  return (
    typeof value === 'object' &&
    value !== null &&
    'generateOpenapiDocuments' in value &&
    typeof value.generateOpenapiDocuments === 'function'
  );
}

async function loadApp(entryPath: string): Promise<OpenapiSource> {
  const module: Record<string, unknown> = await import(pathToFileURL(entryPath).href);
  const exported = module['default'];
  if (isOpenapiSource(exported)) return exported;

  // TypeScript CommonJS output puts the default export inside module.exports.
  if (
    Object.hasOwn(module, 'module.exports') &&
    typeof exported === 'object' &&
    exported !== null &&
    'default' in exported &&
    isOpenapiSource(exported.default)
  ) {
    return exported.default;
  }

  throw new Error(`Entry point "${entryPath}" must default-export a Minahasa instance.`);
}

function getOutputDirectory(entryPath: string): string {
  let directory = dirname(entryPath);
  while (true) {
    const parent = dirname(directory);
    if (basename(directory) === 'dist') return join(parent, 'openapi');
    if (parent === directory) return resolve('openapi');
    directory = parent;
  }
}

function getFileStem(host: VirtualHost): string {
  const prefix = host.isDefault ? 'default' : 'host';
  const hostname = host.isDefault ? host.configuredHostname : host.hosts[0];
  if (hostname === undefined) return prefix;

  const encoded = encodeURIComponent(hostname.toWellFormed())
    .replaceAll('*', '%2A')
    .replaceAll('~', '%7E');
  return `${prefix}-${encoded.slice(0, 200)}`;
}

async function generateOpenapi(entryPoint: string): Promise<void> {
  const entryPath = resolve(entryPoint);
  if (extname(entryPath) !== '.js') {
    throw new Error('Build the project first and pass the path to a compiled .js entry point.');
  }

  const app = await loadApp(entryPath);
  const documents = app.generateOpenapiDocuments();
  if (documents.length === 0) {
    throw new Error('No running virtual host has OpenAPI enabled.');
  }

  const directory = getOutputDirectory(entryPath);
  const fileCounts = new Map<string, number>();
  for (const { host, document } of documents) {
    const stem = getFileStem(host);
    const count = (fileCounts.get(stem) ?? 0) + 1;
    fileCounts.set(stem, count);
    const filename = count === 1 ? `${stem}.json` : `${stem}~${count}.json`;
    const destination = join(directory, filename);

    await Openapi.writeDocument(document, destination);
    console.log(`Generated ${destination}`);
  }
}

export function registerOpenapiCommand(generate: Command): void {
  generate
    .command('openapi')
    .description('Generate OpenAPI documents for active virtual hosts')
    .argument(
      '<entry-point.js>',
      'Compiled JavaScript module that default-exports a Minahasa instance',
    )
    .action(generateOpenapi);
}
