import { parseArgs } from 'node:util';
import {
  applyChanges,
  guideFor,
  guidePath,
  isDryRun,
  json,
  latestSidebarPath,
  nextPath,
  planTree,
  previewSidebar,
  readReleaseDocs,
  readRequired,
  readTree,
  requireNewerVersion,
  sameContent,
  treeDifferences,
  versionTag,
  versionsPath,
} from './release-files.mjs';

const usage = "npm run release:prepare '--' 0.0.7 [--date YYYY-MM-DD] [--dry-run]";

function releaseDate(value) {
  const date = value ?? new Date().toLocaleDateString('en-CA');
  const parsed = new Date(date + 'T00:00:00Z');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    isNaN(parsed.valueOf()) ||
    parsed.toISOString().slice(0, 10) !== date
  ) {
    throw new Error('Use a valid release date in YYYY-MM-DD format.');
  }
  return date;
}

function prepareChangelog(text, version, date) {
  const unreleased = /^## \[Unreleased\][ \t]*$/m.exec(text);
  if (!unreleased) throw new Error('CHANGELOG.md needs an [Unreleased] heading.');
  const heading = '## [' + version + ']';
  if (text.split('\n').some((line) => line === heading || line.startsWith(heading + ' - '))) {
    throw new Error('CHANGELOG.md already contains ' + version + '.');
  }
  const remainder = text.slice(unreleased.index + unreleased[0].length);
  const nextHeading = remainder.search(/^## /m);
  const notes = (nextHeading === -1 ? remainder : remainder.slice(0, nextHeading)).trim();
  if (!notes) throw new Error('Add release notes under [Unreleased] in CHANGELOG.md first.');
  const history = nextHeading === -1 ? '' : '\n\n' + remainder.slice(nextHeading).trimEnd();
  return (
    text.slice(0, unreleased.index) +
    '## [Unreleased]\n\n' +
    heading +
    ' - ' +
    date +
    '\n\n' +
    notes +
    history +
    '\n'
  );
}

function mergeDoc(file, released, stable, next) {
  if (sameContent(released, stable) || sameContent(stable, next)) return next;
  if (sameContent(released, next)) return stable;
  throw new Error(
    'Stable and Next both changed ' + file + '. Reconcile that file before promoting Next.',
  );
}

function run() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      date: { type: 'string' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  if (positionals.length !== 1) throw new Error('Specify one release version.');
  const release = versionTag(positionals[0]);
  const date = releaseDate(values.date);
  const version = release.slice(1);
  const dryRun = isDryRun(values['dry-run']);
  if (dryRun) console.log('Dry run for ' + release + '.');

  const manifestFile = readRequired('package.json');
  const lockFile = readRequired('package-lock.json');
  const versionFile = readRequired(versionsPath);
  const manifest = JSON.parse(manifestFile);
  const lock = JSON.parse(lockFile);
  const versions = JSON.parse(versionFile);
  const current = versionTag(manifest.version);
  if (
    lock.name !== manifest.name ||
    lock.version !== manifest.version ||
    lock.packages?.['']?.version !== manifest.version
  ) {
    throw new Error('package.json and package-lock.json disagree on the package name or version.');
  }
  const originalChangelog = readRequired('CHANGELOG.md');
  if (
    current === release &&
    versions.latest === release &&
    versions.next === null &&
    originalChangelog
      .toString()
      .split('\n')
      .some((line) => line.startsWith('## [' + version + '] - '))
  ) {
    console.log(release + ' is already prepared.');
    return;
  }
  if (current !== versions.latest) {
    throw new Error('The package version and Latest docs version do not match.');
  }
  requireNewerVersion(release, current);
  if (release !== versions.next) {
    throw new Error(
      'Set up the Next docs before preparing this release.\n' +
        "npm run docs:rollover '--' --released " +
        current +
        ' --next ' +
        release,
    );
  }
  const changelog = prepareChangelog(originalChangelog.toString(), version, date);

  const baseline = readReleaseDocs(current);
  const currentGuide = readTree(guidePath);
  const currentSidebar = readRequired(latestSidebarPath);

  const preview = readTree(nextPath);
  const nextSidebar = preview.get('sidebar.ts');
  const nextGuide = new Map();
  for (const [file, content] of preview) {
    if (file.startsWith('guide/')) nextGuide.set(file.slice('guide/'.length), content);
    else if (file !== 'sidebar.ts') throw new Error('Unexpected file in Next docs: ' + file);
  }
  if (!nextSidebar || !nextGuide.has('getting-started.md') || !nextGuide.has('changelog.md')) {
    throw new Error('Next docs need a sidebar, Getting Started guide and changelog.');
  }

  const install = new RegExp(
    '\\bnpm install minahasa@' + manifest.version.replaceAll('.', '\\.') + '(?=[\\s\x60]|$)',
    'g',
  );
  function updateInstall(content) {
    return content.toString().replace(install, 'npm install minahasa@' + version);
  }
  function updateGuideFile(file, content) {
    return file.endsWith('.md') && content ? Buffer.from(updateInstall(content)) : content;
  }
  const promoted = guideFor(nextGuide, '/next', '', '<!--@include: ../../CHANGELOG.md-->');
  for (const [file, content] of promoted) {
    promoted.set(file, updateGuideFile(file, content));
  }
  for (const file of treeDifferences(baseline.guide, currentGuide)) {
    const content = mergeDoc(
      file,
      updateGuideFile(file, baseline.guide.get(file)),
      updateGuideFile(file, currentGuide.get(file)),
      promoted.get(file),
    );
    if (content === undefined) promoted.delete(file);
    else promoted.set(file, content);
  }
  const sidebar = mergeDoc(
    'sidebar.ts',
    previewSidebar(baseline.sidebar),
    previewSidebar(currentSidebar),
    previewSidebar(nextSidebar),
  );
  const readme = readRequired('README.md');
  manifest.version = version;
  lock.version = version;
  lock.packages[''].version = version;

  const changes = [
    { file: 'package.json', before: manifestFile, after: json(manifest) },
    { file: 'package-lock.json', before: lockFile, after: json(lock) },
    { file: 'CHANGELOG.md', before: originalChangelog, after: changelog },
    { file: 'README.md', before: readme, after: updateInstall(readme) },
    { file: latestSidebarPath, before: currentSidebar, after: sidebar },
  ];
  planTree(changes, guidePath, currentGuide, promoted);
  planTree(changes, nextPath, preview, new Map());
  changes.push({
    file: versionsPath,
    before: versionFile,
    after: json({ ...versions, latest: release, next: null }),
  });
  applyChanges(changes, dryRun);
}

try {
  run();
} catch (error) {
  console.error(error.message);
  console.error(usage);
  process.exitCode = 1;
}
