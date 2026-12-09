import type { Command } from 'commander';
import { minahasaDefaultOptions } from '../../client.js';

export function registerDevCommand(program: Command): void {
  program
    .command('dev')
    .description('Start the development server')
    .helpOption('--help', 'Display help for command')
    .option('-p, --port <port>', 'Development server port', minahasaDefaultOptions.port.toString())
    .option('-h, --host <host>', 'Development server host', minahasaDefaultOptions.host)
    .action(({ host, port }) => {
      console.log(`Starting development server on http://${host}:${port}...`);
    });
}
