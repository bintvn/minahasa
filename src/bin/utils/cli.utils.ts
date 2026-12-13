import * as readline from 'node:readline';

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
