import type { Command } from 'commander';
import { bootstrap } from '../bootstrap.js';
import { parsePort } from '../utils/cli.utils.js';

export function registerStartCommand(program: Command): void {
  program
    .command('start')
    .description('Run the built server in production mode')
    .helpOption('--help', 'Show help')
    .option('-p, --port <number>', 'Set the production listener port', parsePort)
    .option('-h, --host <string>', 'Set the production listener host')
    .action(async (options) => {
      await bootstrap('production', options);
    });
}
