import readline from 'readline';
import { BOLD, CYAN, DIM, RED, RESET, WHITE } from './utils/colors.js';
import { getSelfVersion } from './utils/package-info.js';

type MinahasaOptions = {
  port: number;
  host: string;
};

class Minahasa {
  private _initialized: boolean = false;

  constructor(protected readonly options: MinahasaOptions) {}

  get initialized() {
    return this._initialized;
  }

  public async initialize() {
    readline.cursorTo(process.stdout, 0, 0);
    readline.clearScreenDown(process.stdout);

    this.printBanner(this.options.host, this.options.port);
  }

  private printBanner(host = '0.0.0', port: number): void {
    const isTTY = Boolean(process.stdout.isTTY);
    const red = isTTY ? RED : '';
    const bold = isTTY ? BOLD : '';
    const dim = isTTY ? DIM : '';
    const white = isTTY ? WHITE : '';
    const cyan = isTTY ? CYAN : '';
    const reset = isTTY ? RESET : '';
    const version = getSelfVersion();
    const lines = [
      `${red}    █    ${reset}   ${bold}${white}Minahasa${reset} ${dim}v${version}${reset}`,
      `${red}   ███   ${reset}   ${dim}Zero-dependency HTTP Server${reset}`,
      `${red}▄▄█████▄▄${reset}`,
      `${red}▀▀█████▀▀${reset}   ${cyan}➜${reset}  Local:   ${bold}http://${host}:${port}${reset}`,
      `${red}   ███   ${reset}   ${cyan}➜${reset}  Runtime: Node.js ${process.version}`,
      `${red}    █    ${reset}`,
    ];

    console.log(`\n${lines.join('\n')}\n`);
  }
}

export { Minahasa, type MinahasaOptions };
