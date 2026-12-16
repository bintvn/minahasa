import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const root = resolve(import.meta.dirname, '..');
export const versionsPath = 'docs/.vitepress/versions.json';
export const latestSidebarPath = 'docs/.vitepress/sidebars/latest.ts';
export const latestThemePath = 'docs/.vitepress/theme/latest';
export const guidePath = 'docs/guide';
export const nextPath = 'docs/next';

export function isDryRun(flag) {
  return flag === true || process.env.npm_config_dry_run === 'true';
}

export function versionTag(value) {
  if (!/^v?(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(value ?? '')) {
    throw new Error('Expected a release version such as 0.0.7.');
  }
  return 'v' + value.replace(/^v/, '');
}

export function requireNewerVersion(version, previous) {
  const previousParts = previous.slice(1).split('.').map(BigInt);
  const difference = version
    .slice(1)
    .split('.')
    .map((part, index) => BigInt(part) - previousParts[index])
    .find((part) => part !== 0n);
  if (difference === undefined || difference < 0n) {
    throw new Error(version + ' must be newer than ' + previous + '.');
  }
}

export function read(file) {
  try {
    return readFileSync(join(root, file));
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
}

export function readRequired(file) {
  const content = read(file);
  if (content === undefined) throw new Error('Missing ' + file + '.');
  return content;
}

export function json(value) {
  return JSON.stringify(value, null, 2) + '\n';
}

export function readTree(directory) {
  const files = new Map();
  function visit(relative) {
    const entries = readdirSync(join(root, directory, relative), { withFileTypes: true });
    for (const entry of entries) {
      const file = relative ? relative + '/' + entry.name : entry.name;
      if (entry.isDirectory()) visit(file);
      else if (entry.isFile()) files.set(file, readRequired(directory + '/' + file));
      else throw new Error('Expected a regular file at ' + directory + '/' + file + '.');
    }
  }
  try {
    if (!lstatSync(join(root, directory)).isDirectory()) {
      throw new Error('Expected a directory at ' + directory + '.');
    }
    visit('');
  } catch (error) {
    if (error.code !== 'ENOENT' || error.path !== join(root, directory)) throw error;
  }
  return files;
}

export function git(...args) {
  return execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
}

export function requireThemeLayout(theme, directory) {
  if (!theme.has('Layout.vue')) {
    throw new Error('Missing ' + directory + '/Layout.vue.');
  }
}

export function readReleaseDocs(tag) {
  let commit;
  try {
    commit = git('rev-parse', '--verify', 'refs/tags/' + tag + '^{commit}')
      .toString()
      .trim();
  } catch {
    throw new Error('Missing local tag ' + tag + '. Fetch the released tag first.');
  }
  const show = (file) => git('show', commit + ':' + file);
  const manifest = JSON.parse(show('package.json'));
  if (manifest.name !== 'minahasa' || versionTag(manifest.version) !== tag) {
    throw new Error(
      'The package.json at tag ' +
        tag +
        ' (commit ' +
        commit +
        ') has name ' +
        JSON.stringify(manifest.name) +
        ' and version ' +
        JSON.stringify(manifest.version) +
        '; expected minahasa ' +
        tag.slice(1) +
        '. Check that the local tag matches the released commit.',
    );
  }
  function taggedTree(directory) {
    const files = git('ls-tree', '-r', '-z', '--name-only', commit, '--', directory)
      .toString()
      .split('\0')
      .filter(Boolean);
    return new Map(files.map((file) => [file.slice(directory.length + 1), show(file)]));
  }
  const guide = taggedTree(guidePath);
  if (!guide.has('getting-started.md') || !guide.has('changelog.md')) {
    throw new Error('The tag ' + tag + ' does not contain a complete guide.');
  }
  let theme = taggedTree(latestThemePath);
  if (!theme.size && tag === 'v0.0.8') {
    const archiveThemePath = 'docs/v0.0.8/theme';
    theme = readTree(archiveThemePath);
    requireThemeLayout(theme, archiveThemePath);
  } else {
    requireThemeLayout(theme, tag + ':' + latestThemePath);
  }
  return { guide, sidebar: show(latestSidebarPath), theme, changelog: show('CHANGELOG.md') };
}

export function guideFor(guide, sourcePrefix, destinationPrefix, changelogInclude) {
  return new Map(
    [...guide].map(([file, content]) => {
      if (!file.endsWith('.md')) return [file, content];
      let text = content
        .toString()
        .replaceAll('](' + sourcePrefix + '/guide/', '](' + destinationPrefix + '/guide/')
        .replaceAll('href="' + sourcePrefix + '/guide/', 'href="' + destinationPrefix + '/guide/');
      if (file === 'changelog.md') {
        text = text.replace(
          /<!--@include:\s+(?:\.\.\/)+CHANGELOG\.md\s*-->/g,
          () => changelogInclude,
        );
      }
      return [file, Buffer.from(text)];
    }),
  );
}

export function previewSidebar(content) {
  return Buffer.from(
    content
      .toString()
      .replace(
        /^import \{ DefaultTheme \} from 'vitepress';/m,
        "import type { DefaultTheme } from 'vitepress';",
      ),
  );
}

export function docsTree(guide, sidebar, theme) {
  return new Map([
    ['sidebar.ts', sidebar],
    ...[...guide].map(([file, content]) => ['guide/' + file, content]),
    ...[...theme].map(([file, content]) => ['theme/' + file, content]),
  ]);
}

export function latestDocsTree(guide, sidebar, theme, sourcePrefix = '') {
  return docsTree(
    guideFor(guide, sourcePrefix, '', '<!--@include: ../../CHANGELOG.md-->'),
    sidebar,
    theme,
  );
}

export function docsHashes(tree) {
  return Object.fromEntries(
    [...tree.keys()].sort().map((file) => {
      const original = tree.get(file);
      const content = file === 'sidebar.ts' ? previewSidebar(original) : original;
      const bytes =
        file === 'sidebar.ts' || file.endsWith('.md')
          ? content.toString().replaceAll('\r\n', '\n')
          : content;
      return [file, createHash('sha256').update(bytes).digest('hex')];
    }),
  );
}

export function sameContent(a, b) {
  return a === undefined || b === undefined ? a === b : a.equals(b);
}

export function treeDifferences(before, after) {
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((file) => !sameContent(before.get(file), after.get(file)))
    .sort();
}

export function planTree(changes, directory, before, after) {
  for (const file of treeDifferences(before, after)) {
    changes.push({
      file: directory + '/' + file,
      before: before.get(file),
      after: after.get(file),
    });
  }
}

function replaceFile(file, content) {
  if (content === undefined) {
    unlinkSync(file);
    return;
  }
  mkdirSync(dirname(file), { recursive: true });
  const temporaryDirectory = mkdtempSync(join(dirname(file), '.release-'));
  const temporaryFile = join(temporaryDirectory, 'file');
  try {
    writeFileSync(temporaryFile, content);
    renameSync(temporaryFile, file);
  } finally {
    try {
      unlinkSync(temporaryFile);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    rmdirSync(temporaryDirectory);
  }
}

export function applyChanges(plan, dryRun) {
  const changes = plan
    .map(({ file, before, after }) => ({
      file,
      before,
      after: typeof after === 'string' ? Buffer.from(after) : after,
    }))
    .filter(({ before, after }) => !sameContent(before, after));
  if (changes.length === 0) {
    console.log('Already up to date.');
    return;
  }
  for (const { file, before, after } of changes) {
    const action = after === undefined ? 'Remove' : before === undefined ? 'Create' : 'Update';
    console.log(action + ' ' + file);
  }
  if (dryRun) return;

  const applied = [];
  try {
    for (const change of changes) {
      if (!sameContent(read(change.file), change.before)) {
        throw new Error(change.file + ' changed while preparing the update. Try again.');
      }
      replaceFile(join(root, change.file), change.after);
      applied.push(change);
    }
  } catch (error) {
    const failures = [];
    for (const change of applied.reverse()) {
      try {
        if (!sameContent(read(change.file), change.after)) {
          throw new Error('Cannot restore ' + change.file + ' because it changed.');
        }
        replaceFile(join(root, change.file), change.before);
      } catch (restoreError) {
        failures.push(restoreError.message);
      }
    }
    if (failures.length) throw new Error(error.message + '\n' + failures.join('\n'));
    throw error;
  }
}
