import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Command } from 'commander';
import { MinahasaError } from '../../errors.js';
import { cli, parsePort } from '../utils/cli.utils.js';
import { printBanner } from '../utils/print-banner.util.js';
import { envLoader } from '../../utils/env-loader.js';
import Minahasa from '../../client.js';

export function registerStartCommand(program: Command): void {
  program
    .command('start')
    .description('Run the built server in production mode')
    .helpOption('--help', 'Show help')
    .option('-p, --port <number>', 'Set the production listener port', parsePort)
    .option('-h, --host <string>', 'Set the production listener host')
    .action(async ({ port, host }) => {
      if (cli.isInteractive()) cli.clearScreen({ scrollback: true });

      process.env['NODE_ENV'] = 'production';
      process.env['MINAHASA_PRODUCTION'] = 'true';

      printBanner(undefined, port, 'loading', false, undefined);

      const { loadedFiles } = envLoader({
        nodeEnv: 'production',
      });

      printBanner(undefined, port, 'loading', true, loadedFiles);

      const entryPoint = resolve('.minahasa', 'minahasa.server.js');

      if (!statSync(entryPoint, { throwIfNoEntry: false })?.isFile())
        throw new MinahasaError(
          `Cannot find built server at ${entryPoint}. Run "minahasa build" first.`,
        );

      delete process.env['MINAHASA_DEV'];
      delete process.env['MINAHASA_DEV_WATCH_ROOT_PATH'];

      if (port === undefined) delete process.env['MINAHASA_LISTEN_PORT'];
      else process.env['MINAHASA_LISTEN_PORT'] = String(port);
      if (host === undefined) delete process.env['MINAHASA_LISTEN_HOST'];
      else process.env['MINAHASA_LISTEN_HOST'] = host;

      const server = await import(pathToFileURL(entryPoint).href);

      if (server.default instanceof Promise) {
        const app = await server.default;

        if (!(app instanceof Minahasa)) return;
      }
    });
}
