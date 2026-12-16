import { stripVTControlCharacters, styleText } from 'node:util';
import { BOLD, CYAN, DIM, RED, RESET, WHITE } from './colors.js';
import { getSelfVersion } from './package-info.js';
import { cli } from '../utils/cli.utils.js';
import type { HostList } from '../../client.js';

export function printBanner(
  hosts: HostList | undefined,
  port: number | undefined,
  status: 'loading' | 'ready',
  clearScreen: boolean | undefined,
  loadedFiles: readonly string[] | undefined,
): void {
  if (clearScreen && process.stdout.isTTY) cli.clearScreen();

  const isTTY = Boolean(process.stdout.isTTY);
  const red = isTTY ? RED : '';
  const bold = isTTY ? BOLD : '';
  const dim = isTTY ? DIM : '';
  const white = isTTY ? WHITE : '';
  const cyan = isTTY ? CYAN : '';
  const reset = isTTY ? RESET : '';
  const version = getSelfVersion();
  const watchRoot = process.env['MINAHASA_DEV_WATCH_ROOT_PATH'];
  const mode = process.env['MINAHASA_DEV'] === 'true';
  const loading = styleText('yellow', `${status.charAt(0).toUpperCase()}${status.substring(1)}...`);
  const ready = styleText('green', `${status.charAt(0).toUpperCase()}${status.substring(1)}`);
  status = (status === 'loading' ? loading : ready) as unknown as 'loading' | 'ready';
  const lines = [
    `            ${bold}${white}${styleText('red', 'Minahasa')}.js${reset} ${dim}v${version}${reset}`,
    `${red}    █    ${reset}   ${dim}Zero-dependency HTTP Server${reset}`,
    `${red}   ███   ${reset}`,
    `${red}▄▄█████▄▄${reset}   ${cyan}➜${reset}  Mode:      ${mode ? styleText('blue', 'Development') : styleText('green', 'Production')}`,
    `${red}▀▀█████▀▀${reset}   ${cyan}➜${reset}  Port:      ${styleText('yellow', String(port ? port : '-'))}`,
    `${red}   ███   ${reset}   ${cyan}➜${reset}  Status:    ${status}`,
    ...(loadedFiles
      ? [`${red}    █    ${reset}   ${cyan}➜${reset}  Env:       ${loadedFiles.join(', ')}`]
      : [`${red}    █    ${reset}   `]),
    ...(watchRoot ? [`            ${cyan}➜${reset}  Watching:  ${watchRoot}`] : []),
    `            ${cyan}➜${reset}  Runtime:   ${styleText('gray', `Node.js ${process.version}`)}`,
  ];

  let print = `${lines.join('\n')}\n`;

  if (hosts) {
    const hostTable = formatHostTable(hosts, isTTY);
    print += `${hostTable.join('\n')}\n`;
  }

  console.log(print);
}

function formatHostTable(hostList: HostList, isTTY: boolean): string[] {
  if (hostList.length === 0) {
    return [];
  }

  const bold = isTTY ? BOLD : '';
  const dim = isTTY ? DIM : '';
  const reset = isTTY ? RESET : '';
  const paint = (format: Parameters<typeof styleText>[0], text: string): string =>
    isTTY ? styleText(format, text) : text;

  const padCell = (value: string, width: number): string => {
    const visibleLength = stripVTControlCharacters(value).length;
    return value + ' '.repeat(Math.max(0, width - visibleLength));
  };

  const title = 'Registered Virtual Hosts';
  const headers = {
    id: 'ID',
    hosts: 'Hosts',
    status: 'Status',
  } as const;

  const rows = hostList.map((item) => ({
    id: paint('cyan', item.id),
    hosts: item.hosts.length > 0 ? item.hosts.join(', ') : '-',
    status: item.status === 'running' ? paint('green', '● running') : paint('red', '○ stopped'),
  }));

  const idWidth = Math.max(
    headers.id.length,
    ...rows.map((row) => stripVTControlCharacters(row.id).length),
  );
  let hostsWidth = Math.max(
    headers.hosts.length,
    ...rows.map((row) => stripVTControlCharacters(row.hosts).length),
  );
  const statusWidth = Math.max(
    headers.status.length,
    ...rows.map((row) => stripVTControlCharacters(row.status).length),
  );

  const minInnerWidth = title.length + 2;
  const currentInnerWidth = idWidth + hostsWidth + statusWidth + 8;
  if (currentInnerWidth < minInnerWidth) {
    hostsWidth += minInnerWidth - currentInnerWidth;
  }

  const totalInnerWidth = idWidth + hostsWidth + statusWidth + 8;
  const titlePadLeft = Math.floor((totalInnerWidth - title.length) / 2);
  const titlePadRight = totalInnerWidth - title.length - titlePadLeft;

  const border = (left: string, mid: string, right: string): string =>
    `${dim}${left}${'─'.repeat(idWidth + 2)}${mid}${'─'.repeat(hostsWidth + 2)}${mid}${'─'.repeat(statusWidth + 2)}${right}${reset}`;

  const renderRow = (id: string, hosts: string, status: string): string =>
    `${dim}│${reset} ${padCell(id, idWidth)} ${dim}│${reset} ${padCell(hosts, hostsWidth)} ${dim}│${reset} ${padCell(status, statusWidth)} ${dim}│${reset}`;

  return [
    '',
    `${dim}┌${'─'.repeat(totalInnerWidth)}┐${reset}`,
    `${dim}│${reset}${' '.repeat(titlePadLeft)}${bold}${title}${reset}${' '.repeat(titlePadRight)}${dim}│${reset}`,
    border('├', '┬', '┤'),
    renderRow(
      `${bold}${headers.id}${reset}`,
      `${bold}${headers.hosts}${reset}`,
      `${bold}${headers.status}${reset}`,
    ),
    border('├', '┼', '┤'),
    ...rows.map((row) => renderRow(row.id, row.hosts, row.status)),
    border('└', '┴', '┘'),
  ];
}
