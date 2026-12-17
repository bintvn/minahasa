#!/usr/bin/env node
import { Command } from 'commander';
import { getSelfVersion } from './utils/package-info.js';
import { registerGenerateCommand } from './commands/generate.js';
import { logoMinahasa } from './constants.js';
import { registerDevCommand } from './commands/dev.js';
import { registerBuildCommand } from './commands/build.js';
import { registerStartCommand } from './commands/start.js';
import { cli } from './utils/cli.utils.js';
import { MinahasaError } from '../errors.js';
import { styleText } from 'node:util';

const args = process.argv.slice(2);
const command = args[0] === '--' ? args[1] : args[0];
if (command !== 'dev' && cli.isInteractive()) cli.clearScreen();

const version = getSelfVersion();
const program = new Command('minahasa')
  .description(
    `${logoMinahasa} ${styleText('red', 'Minahasa')}.js ${styleText('gray', `CLI v${version}`)}`,
  )
  .version(version);

registerGenerateCommand(program);
registerDevCommand(program);
registerBuildCommand(program);
registerStartCommand(program);

try {
  await program.parseAsync(args.length === 0 ? ['--help'] : args, { from: 'user' });
} catch (error) {
  if (error instanceof MinahasaError) {
    program.error(styleText('red', error.message));
  } else {
    if (command === 'start' || command === 'dev') process.exitCode = 1;
    console.error(error);
  }
}
