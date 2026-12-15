import path, { basename, dirname, extname, join, resolve } from 'node:path';
import type { Command } from 'commander';
import { Minahasa } from '../../client.js';
import { Openapi } from '../../openapi.js';
import type { VirtualHost } from '../../vhost.js';
import { MinahasaError } from '../../errors.js';
import { existsSync } from 'node:fs';
import { VHostManager } from '../../vhost-manager.js';
import { createAppLoader } from '../utils/import-virtual-host.js';

function getOutputDirectory(entryPath: string): string {
  let directory = dirname(entryPath);
  while (true) {
    const parent = dirname(directory);
    if (basename(directory) === '.minahasa') return join(parent, 'openapi');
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

async function generateOpenapi(): Promise<void> {
  let entryPoint: string | undefined;
  const entryPointCandidate = ['./.minahasa/minahasa.js', './app/minahasa.js'];

  for (const file of entryPointCandidate) {
    if (existsSync(file)) entryPoint = file;
  }

  if (!entryPoint)
    throw new MinahasaError(`Cannot find entry point file. ${entryPointCandidate.join(',')}`);

  const entryPath = resolve(entryPoint);

  if (extname(entryPath) !== '.js') {
    throw new Error('Build the project first and pass the path to a compiled .js entry point.');
  }

  const loadApp = createAppLoader(entryPoint);
  const definition = await loadApp();

  if (!definition) {
    const resolvedEntryPoint = path.resolve(entryPoint);

    throw new MinahasaError(`Entry file not exporting virtual hosts. File: ${resolvedEntryPoint}`);
  }

  try {
    await definition.onStartup?.();
    const manager = new VHostManager();
    for (const vhost of Object.values(definition.vhosts)) manager.add(vhost);

    const app = new Minahasa({ trustProxy: true }, manager);
    const documents = app.generateOpenapiDocuments();
    if (documents.length === 0) throw new Error('No running virtual host has OpenAPI enabled.');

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
  } catch (error) {
    try {
      await definition.onShutdown?.();
    } catch (cleanupError) {
      console.error('Error cleaning up after OpenAPI generation failed:', cleanupError);
    }
    throw error;
  }
  await definition.onShutdown?.();
}

export function registerOpenapiCommand(generate: Command): void {
  generate
    .command('openapi')
    .description('Generate OpenAPI documents for active virtual hosts')
    .action(generateOpenapi);
}
