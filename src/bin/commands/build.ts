import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, statSync } from 'node:fs';
import { constants } from 'node:os';
import path from 'node:path';
import { styleText } from 'node:util';
import type { Command } from 'commander';
import { createSpinner } from 'nanospinner';
import { MinahasaError } from '../../errors.js';
import type { MinahasaConfig } from '../../types.js';
import { cli } from '../utils/cli.utils.js';
import { importFunction } from '../utils/import-user-config.js';
import { resolveCompiler } from '../utils/typescript-compiler.js';
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { serverTemplate } from '../server-template.esm.js';

async function renderServer(cwd: string, format: 'esm' | 'cjs'): Promise<string> {
  const configPath = ['minahasa.config.ts', 'minahasa.config.js']
    .map((file) => path.resolve(cwd, file))
    .find((file) => existsSync(file));
  if (!configPath) return serverTemplate({}, format);

  try {
    const config = await importFunction<MinahasaConfig>(configPath);
    if (typeof config !== 'object' || config === null || Array.isArray(config))
      throw new TypeError('Expected a configuration object as the default export.');

    return serverTemplate(config, format);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new MinahasaError(`Cannot load MinahasaConfig from ${configPath}: ${detail}`, {
      cause: error,
    });
  }
}

async function compileProject(): Promise<void> {
  const cwd = process.cwd();
  const appDir = path.join(cwd, 'app');
  const javascript =
    !statSync(path.join(cwd, 'src', 'minahasa.ts'), { throwIfNoEntry: false })?.isFile() &&
    statSync(path.join(appDir, 'minahasa.js'), { throwIfNoEntry: false })?.isFile() === true;
  const { stderr } = process;
  const interactive = cli.isInteractive();

  console.error(
    interactive
      ? styleText(['bold', 'red'], '◆ Minahasa Build', { stream: stderr })
      : 'Minahasa Build',
  );

  const progress = javascript ? 'Preparing JavaScript…' : 'Compiling TypeScript…';
  const startedAt = performance.now();
  let spinner = interactive ? createSpinner(progress, { stream: stderr }).loop() : undefined;

  if (!spinner) console.error(progress);

  const stopSpinner = () => {
    spinner?.stop();
    spinner = undefined;
  };

  const finish = (success: boolean, result: string) => {
    const duration = ((performance.now() - startedAt) / 1000).toFixed(2);
    const message = `${result} (${duration}s)`;

    if (spinner) {
      if (success) spinner.success(message);
      else spinner.error(message);
    } else {
      console.error(
        interactive ? styleText(success ? 'green' : 'red', message, { stream: stderr }) : message,
      );
    }
  };

  const outDir = path.join(cwd, '.minahasa');
  const launcherName = 'minahasa.server.js';
  const launcherPath = path.join(outDir, launcherName);

  try {
    let format: 'esm' | 'cjs' = 'esm';
    if (javascript) {
      if (existsSync(path.join(appDir, launcherName)))
        throw new MinahasaError(
          `Rename app/${launcherName} to avoid a conflict with the generated server.`,
        );

      const manifestPath = [appDir, cwd]
        .map((dir) => path.join(dir, 'package.json'))
        .find((file) => existsSync(file));
      const manifest = manifestPath
        ? (JSON.parse(await readFile(manifestPath, 'utf8')) as { type?: string } | null)
        : null;
      format = manifest?.type === 'module' ? 'esm' : 'cjs';

      await rm(outDir, { force: true, recursive: true });
      await cp(appDir, outDir, { recursive: true, dereference: true });
    } else {
      const failure = await compileTypeScript(cwd, outDir, stopSpinner);
      if (failure) {
        finish(false, failure);
        return;
      }
    }

    if (existsSync(launcherPath))
      throw new MinahasaError(
        `TypeScript emitted ${launcherName}. Rename the source file to avoid a conflict with the generated server.`,
      );

    const server = await renderServer(cwd, format);
    await writeFile(launcherPath, server, { encoding: 'utf-8', flag: 'wx' });

    try {
      // const { minifyBuild } = await import('../utils/minify-build.util.js');
      // await minifyBuild(outDir);
    } catch (error) {
      await rm(launcherPath, { force: true });
      throw error;
    }
    finish(true, 'Build completed');
  } catch (error) {
    process.exitCode = 1;
    const detail = error instanceof Error ? `: ${error.message}` : '';
    finish(false, `Build failed${detail}`);
  }
}

async function compileTypeScript(
  cwd: string,
  outDir: string,
  stopSpinner: () => void,
): Promise<string | undefined> {
  const binary = resolveCompiler(cwd);
  const tsconfigBuildPath = path.join(cwd, 'tsconfig.build.json');
  const tsconfigPath = path.join(cwd, 'tsconfig.json');
  if (!existsSync(tsconfigPath))
    throw new MinahasaError(
      styleText('red', `Cannot find tsconfig.json: ${styleText('white', tsconfigPath)}`),
    );

  const tsconfig = JSON.parse(await readFile(tsconfigPath, 'utf-8'));
  tsconfig.compilerOptions.rootDir = './src';
  tsconfig.compilerOptions.outDir = outDir;
  tsconfig.include = ['src/**/*'];

  await writeFile(tsconfigBuildPath, JSON.stringify(tsconfig, null, 2), { flag: 'wx' });
  try {
    await rm(outDir, { force: true, recursive: true });

    const compiler = spawn(
      process.execPath,
      [binary, '-p', tsconfigBuildPath, '--locale', 'en', '--pretty', 'false'],
      {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    compiler.stdout.once('data', stopSpinner);
    compiler.stderr.once('data', stopSpinner);
    compiler.stdout.pipe(process.stdout, { end: false });
    compiler.stderr.pipe(process.stderr, { end: false });

    let interruption: NodeJS.Signals | undefined;
    const interrupt = (signal: NodeJS.Signals) => {
      interruption = signal;
      stopSpinner();
      compiler.kill(signal);
    };

    process.once('SIGINT', interrupt);
    process.once('SIGTERM', interrupt);

    let result: [number | null, NodeJS.Signals | null];

    try {
      result = (await once(compiler, 'close')) as typeof result;
    } finally {
      process.off('SIGINT', interrupt);
      process.off('SIGTERM', interrupt);
    }

    const [code, signal] = result;
    const stoppedBy = interruption ?? signal;

    if (stoppedBy) {
      process.exitCode = 128 + constants.signals[stoppedBy];
      return `Build interrupted by ${stoppedBy}`;
    }

    if (code !== 0) {
      process.exitCode = code ?? 1;
      return `Build failed with exit code ${process.exitCode}`;
    }
    return undefined;
  } finally {
    await rm(tsconfigBuildPath, { force: true });
  }
}

export function registerBuildCommand(program: Command): void {
  program
    .command('build')
    .description('Build the current TypeScript or JavaScript project')
    .helpOption('--help', 'Show help')
    .action(compileProject);
}
