import type { Command } from 'commander';
import Minahasa, { minahasaDefaultOptions } from '../../client.js';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { styleText } from 'node:util';

async function dev(rawEntryPath: string, { host, port }: { host: string; port: string }) {
  console.log(`Starting development server on http://${host}:${port}...`);

  const entryPath = resolve(rawEntryPath);

  if (!existsSync(entryPath)) {
    console.error(
      '\n ' +
        styleText('red', `Cannot find entry point file ${styleText('white', entryPath)}`) +
        '\n',
    );

    process.exit(1);
  }

  const app = await loadApp(entryPath);

  if (!(app instanceof Minahasa)) {
    console.error(
      '\n ' +
        styleText(
          'red',
          `There is no Minahasa instance on entry point file ${styleText('white', entryPath)}`,
        ),
      '\n',
    );

    process.exit(1);
  }

  if (!app.listening) {
    await app.listen(host, parseInt(port, 10));
  }
}

export function registerDevCommand(program: Command): void {
  program
    .command('dev')
    .description('Start the development server')
    .argument(
      '[entry-point.js]',
      'Compiled JavaScript module that default-exports a Minahasa instance',
      './src/minahasa.ts',
    )
    .helpOption('--help', 'Display help for command')
    .option('-p, --port <port>', 'Development server port', minahasaDefaultOptions.port.toString())
    .option('-h, --host <host>', 'Development server host', minahasaDefaultOptions.host)
    .action(dev);
}

async function loadApp(entryPath: string) {
  const module: Record<string, unknown> = await import(pathToFileURL(entryPath).href);

  if (!module['default']) return null;
  let exported = module['default'] as unknown;

  if (exported instanceof Minahasa) return exported;

  return null;
}
