import * as readline from 'node:readline';

export const cli = {
  clearScreen: () => {
    readline.cursorTo(process.stdout, 0, 0);
    readline.clearScreenDown(process.stdout);
  },
};
