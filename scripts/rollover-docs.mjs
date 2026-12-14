import { parseArgs } from 'node:util';
import {
  applyChanges,
  git,
  guideFor,
  isDryRun,
  json,
  nextPath,
  planTree,
  previewSidebar,
  readReleaseDocs,
  readRequired,
  readTree,
  requireNewerVersion,
  treeDifferences,
  versionTag,
  versionsPath,
} from './release-files.mjs';

const usage = "npm run docs:rollover '--' --released v0.0.6 --next v0.0.7 [--dry-run]";

function requireSafeIndex(paths) {
  const args = ['--name-only', '--no-renames', '-z', '--', ...paths];
  const staged = new Set(
    git('diff', '--cached', ...args)
      .toString()
      .split('\0'),
  );
  const partial = git('diff', ...args)
    .toString()
    .split('\0')
    .filter((file) => file && staged.has(file));
  if (partial.length) {
    throw new Error('Resolve partially staged rollover files first: ' + partial.join(', '));
  }
}

function commitRollover(paths, next) {
  if (!git('status', '--porcelain', '--untracked-files=all', '--', ...paths).length) return;

  git('add', '--', ...paths);
  git('diff', '--cached', '--check', '--', ...paths);
  if (!git('diff', '--cached', '--name-only', '-z', '--', ...paths).length) return;
  const message = 'docs: prepare ' + next + ' development';
  console.log(
    git('commit', '--only', '-m', message, '--', ...paths)
      .toString()
      .trimEnd(),
  );
}

function run() {
  const { values } = parseArgs({
    options: {
      released: { type: 'string' },
      next: { type: 'string' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  const released = versionTag(values.released);
  const next = versionTag(values.next);
  requireNewerVersion(next, released);
  const dryRun = isDryRun(values['dry-run']);
  if (dryRun) console.log('Dry run for ' + released + ' and ' + next + '.');

  const versionFile = readRequired(versionsPath);
  const versions = JSON.parse(versionFile);
  const packageVersion = versionTag(JSON.parse(readRequired('package.json')).version);
  if (released !== versions.latest || released !== packageVersion) {
    throw new Error('The released tag must match the current package and Latest docs versions.');
  }
  if (versions.next !== null && versions.next !== next) {
    throw new Error(
      'Next is already set to ' + versions.next + '. Finish it before opening another version.',
    );
  }

  const source = readReleaseDocs(released);
  const archivePath = 'docs/' + released;
  const archiveGuide = guideFor(
    source.guide,
    '',
    '/' + released,
    source.changelog.toString().trimEnd(),
  );
  const nextGuide = guideFor(source.guide, '', '/next', '<!--@include: ../../../CHANGELOG.md-->');
  const sidebar = previewSidebar(source.sidebar);
  const archive = new Map([['sidebar.ts', sidebar]]);
  const preview = new Map([['sidebar.ts', sidebar]]);
  for (const [file, content] of archiveGuide) archive.set('guide/' + file, content);
  for (const [file, content] of nextGuide) preview.set('guide/' + file, content);

  const currentArchive = readTree(archivePath);
  if (currentArchive.size && treeDifferences(currentArchive, archive).length) {
    throw new Error(
      'The archive at ' + archivePath + ' differs from the tagged docs. It was left intact.',
    );
  }
  const currentNext = readTree(nextPath);
  if (currentNext.size && treeDifferences(currentNext, preview).length) {
    throw new Error('The existing Next docs contain changes. They were left intact.');
  }

  const changes = [];
  planTree(changes, archivePath, currentArchive, archive);
  planTree(changes, nextPath, currentNext, preview);
  changes.push({ file: versionsPath, before: versionFile, after: json({ ...versions, next }) });
  const paths = [versionsPath, archivePath, nextPath];
  if (!dryRun) requireSafeIndex(paths);
  applyChanges(changes, dryRun);
  if (!dryRun) commitRollover(paths, next);
}

try {
  run();
} catch (error) {
  console.error(error.message);
  console.error(usage);
  process.exitCode = 1;
}
