import * as readline from 'node:readline';
import { InvalidArgumentError } from 'commander';

export function parsePort(value: string): number {
  const port = Number(value);

  if (!/^\d+$/.test(value) || port > 65535)
    throw new InvalidArgumentError('Port must be an integer from 0 to 65535.');

  return port;
}

export const cli = {
  isInteractive: () =>
    Boolean(
      process.stdout.isTTY &&
      process.stderr.isTTY &&
      process.env['TERM'] !== 'dumb' &&
      !('CI' in process.env),
    ),
  clearScreen: () => {
    readline.cursorTo(process.stdout, 0, 0);
    readline.clearScreenDown(process.stdout);
  },
};
