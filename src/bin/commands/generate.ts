import type { Command } from 'commander';
import { registerOpenapiCommand } from './openapi.js';

export function registerGenerateCommand(program: Command): void {
  const generate = program
    .command('generate')
    .description('Generate project files')
    .addHelpText('after', '\nExample: minahasa generate openapi ./dist/app.js');

  registerOpenapiCommand(generate);
}
