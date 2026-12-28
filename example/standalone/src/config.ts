import { envLoader } from 'minahasa';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export type Config = {
  isDev: boolean;
  listenHost: string;
  listenPort: number;
  ssl?: {
    cert: string;
    key: string;
    ca?: string | undefined;
  };
};

export const createConfig = async (): Promise<Config> => {
  const { loadedFiles, nodeEnv } = envLoader();

  if (loadedFiles.length <= 0) throw new Error(`This is no .env file detected`);
  if (!process.env['LISTEN_HOST']) throw new Error(`LISTEN_HOST is undefined`);
  if (!process.env['LISTEN_PORT']) throw new Error(`LISTEN_PORT is undefined`);

  const config: Config = {
    isDev: nodeEnv === 'development',
    listenHost: process.env['LISTEN_HOST'],
    listenPort: parseInt(process.env['LISTEN_PORT']),
  };

  const SSL_CERT = process.env['SSL_CERT'] && resolve(process.env['SSL_CERT']);
  const SSL_KEY = process.env['SSL_KEY'] && resolve(process.env['SSL_KEY']);
  const SSL_CA = process.env['SSL_CA'] ? resolve(process.env['SSL_CA']) : undefined;

  if (SSL_CERT && SSL_KEY) {
    if (!existsSync(SSL_CERT)) throw new Error(`SSL_CERT cannot found on ${SSL_CERT}`);
    if (!existsSync(SSL_KEY)) throw new Error(`SSL_KEY cannot found on ${SSL_KEY}`);

    Object.assign(config, {
      ssl: {
        cert: await readFile(SSL_CERT, 'utf-8'),
        key: await readFile(SSL_KEY, 'utf-8'),
      } as Config['ssl'],
    });

    if (SSL_CA && !existsSync(SSL_CA)) throw new Error(`SSL_CA cannot found on ${SSL_CA}`);

    if (SSL_CA)
      Object.assign(config, {
        ca: await readFile(SSL_CA, 'utf-8'),
      } as Config['ssl']);
  }

  return config;
};
