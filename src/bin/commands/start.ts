import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Command } from 'commander';
import { MinahasaError } from '../../errors.js';

export function registerStartCommand(program: Command): void {
  program
    .command('start')
    .description('Run the built server in production mode')
    .helpOption('--help', 'Show help')
    .action(async () => {
      const entryPoint = resolve('.minahasa', 'minahasa.server.js');
      if (!statSync(entryPoint, { throwIfNoEntry: false })?.isFile())
        throw new MinahasaError(
          `Cannot find built server at ${entryPoint}. Run "minahasa build" first.`,
        );

      process.env['NODE_ENV'] = 'production';
      delete process.env['MINAHASA_DEV'];
      delete process.env['MINAHASA_DEV_WATCH_ROOT_PATH'];

      await import(pathToFileURL(entryPoint).href);
    });
}
