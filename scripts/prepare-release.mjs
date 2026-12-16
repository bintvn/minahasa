import { parseArgs } from 'node:util';
import {
  applyChanges,
  docsHashes,
  guidePath,
  isDryRun,
  json,
  latestDocsTree,
  latestSidebarPath,
  latestThemePath,
  nextPath,
  planTree,
  readReleaseDocs,
  readRequired,
  readTree,
  requireNewerVersion,
  requireThemeLayout,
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

function mergeDocs(base, latest, next) {
  const latestHashes = docsHashes(latest);
  const nextHashes = docsHashes(next);
  const files = new Set([...Object.keys(base), ...latest.keys(), ...next.keys()]);
  const merged = new Map();
  for (const file of [...files].sort()) {
    const latestHash = latestHashes[file];
    const nextHash = nextHashes[file];
    if (latestHash !== nextHash && latestHash !== base[file] && nextHash !== base[file]) {
      throw new Error(
        'Latest and Next both changed ' + file + '. Reconcile that file before promoting Next.',
      );
    }
    const content = (latestHash === base[file] && nextHash !== latestHash ? next : latest).get(
      file,
    );
    if (content !== undefined) merged.set(file, content);
  }
  return merged;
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
  const { nextBase, ...versions } = JSON.parse(versionFile);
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

  const currentGuide = readTree(guidePath);
  const currentSidebar = readRequired(latestSidebarPath);
  const currentTheme = readTree(latestThemePath);
  requireThemeLayout(currentTheme, latestThemePath);

  const preview = readTree(nextPath);
  const nextSidebar = preview.get('sidebar.ts');
  const nextGuide = new Map();
  const nextTheme = new Map();
  for (const [file, content] of preview) {
    if (file.startsWith('guide/')) nextGuide.set(file.slice('guide/'.length), content);
    else if (file.startsWith('theme/')) nextTheme.set(file.slice('theme/'.length), content);
    else if (file !== 'sidebar.ts') throw new Error('Unexpected file in Next docs: ' + file);
  }
  requireThemeLayout(nextTheme, nextPath + '/theme');
  if (!nextSidebar || !nextGuide.has('getting-started.md') || !nextGuide.has('changelog.md')) {
    throw new Error('Next docs need a sidebar, Getting Started guide and changelog.');
  }

  let base = nextBase;
  if (base === undefined) {
    const released = readReleaseDocs(current);
    base = docsHashes(latestDocsTree(released.guide, released.sidebar, released.theme));
  }
  const merged = mergeDocs(
    base,
    latestDocsTree(currentGuide, currentSidebar, currentTheme),
    latestDocsTree(nextGuide, nextSidebar, nextTheme, '/next'),
  );
  if (!merged.has('guide/getting-started.md') || !merged.has('guide/changelog.md')) {
    throw new Error('Latest docs need a Getting Started guide and changelog after promotion.');
  }

  const install = new RegExp(
    '\\bnpm install minahasa@' + manifest.version.replaceAll('.', '\\.') + '(?=[\\s\x60]|$)',
    'g',
  );
  function updateInstall(content) {
    return content.toString().replace(install, 'npm install minahasa@' + version);
  }
  const promoted = new Map();
  const promotedTheme = new Map();
  for (const [file, content] of merged) {
    if (file.startsWith('guide/')) {
      promoted.set(
        file.slice('guide/'.length),
        file.endsWith('.md') ? Buffer.from(updateInstall(content)) : content,
      );
    } else if (file.startsWith('theme/')) {
      promotedTheme.set(file.slice('theme/'.length), content);
    }
  }
  const readme = readRequired('README.md');
  manifest.version = version;
  lock.version = version;
  lock.packages[''].version = version;

  const changes = [
    { file: 'package.json', before: manifestFile, after: json(manifest) },
    { file: 'package-lock.json', before: lockFile, after: json(lock) },
    { file: 'CHANGELOG.md', before: originalChangelog, after: changelog },
    { file: 'README.md', before: readme, after: updateInstall(readme) },
    { file: latestSidebarPath, before: currentSidebar, after: merged.get('sidebar.ts') },
  ];
  planTree(changes, guidePath, currentGuide, promoted);
  planTree(changes, latestThemePath, currentTheme, promotedTheme);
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
