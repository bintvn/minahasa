#!/usr/bin/env node
import { Command } from 'commander';
import { getSelfVersion } from '../utils/package-info.js';
import { registerDevCommand } from './commands/dev.js';
import { registerGenerateCommand } from './commands/generate.js';
import readline from 'node:readline';
import { logoMinahasa } from './common.js';

if (process.stdout.isTTY) {
  readline.cursorTo(process.stdout, 0, 0);
  readline.clearScreenDown(process.stdout);
}

const program = new Command('minahasa')
  .description(`${logoMinahasa} Minahasa development and code generation tools`)
  .version(getSelfVersion());

registerDevCommand(program);
registerGenerateCommand(program);

const args = process.argv.slice(2);
try {
  await program.parseAsync(args.length === 0 ? ['--help'] : args, { from: 'user' });
} catch (error) {
  program.error(`error: ${error instanceof Error ? error.message : String(error)}`);
}
