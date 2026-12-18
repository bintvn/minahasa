import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { defineConfig, type DefaultTheme } from 'vitepress';
import { sidebarLatest } from './sidebars/latest.js';
import versions from './versions.json' with { type: 'json' };
import llmstxt from 'vitepress-plugin-llms';

const siteUrl = 'https://minahasajs.bintvn.com';
const archiveDirectory = /^v\d+\.\d+\.\d+$/;

function comparableGuide(markdown: string, version: string, linkPrefix: string) {
  return markdown
    .replaceAll('\r\n', '\n')
    .replace(/^---\ndescription:[^\n]*\n---\n/, '')
    .replaceAll(`](${linkPrefix}/guide/`, '](/guide/')
    .replaceAll(`href="${linkPrefix}/guide/`, 'href="/guide/')
    .split('\n')
    .map((line) =>
      line === `npm install minahasa@${version.slice(1)}` ? 'npm install minahasa' : line,
    )
    .join('\n')
    .trim();
}

function equivalentLatestGuide(page: string) {
  const [version, ...segments] = page.split('/');
  if (!archiveDirectory.test(version) || segments[0] !== 'guide') return page;

  const latestPage = segments.join('/');
  const latestFile = new URL(`../${latestPage}`, import.meta.url);
  if (!existsSync(latestFile)) return page;

  const archived = readFileSync(new URL(`../${page}`, import.meta.url), 'utf8');
  const latest = readFileSync(latestFile, 'utf8');
  // Includes can resolve to different content in each version.
  if (archived.includes('<!--@include:') || latest.includes('<!--@include:')) return page;

  return comparableGuide(archived, version, `/${version}`) ===
    comparableGuide(latest, versions.latest, '')
    ? latestPage
    : page;
}

function scopeSidebar(
  items: DefaultTheme.SidebarItem[],
  prefix: string,
): DefaultTheme.SidebarItem[] {
  return items.map((item) => ({
    ...item,
    ...(item.link?.startsWith('/guide/') ? { link: prefix + item.link } : {}),
    ...(item.items ? { items: scopeSidebar(item.items, prefix) } : {}),
  }));
}

async function snapshotSidebar(directory: string): Promise<DefaultTheme.SidebarItem[]> {
  const { sidebarLatest } = await import(
    new URL('../' + directory + '/sidebar.ts', import.meta.url).href
  );
  return scopeSidebar(sidebarLatest, '/' + directory);
}

const archiveVersions = readdirSync(new URL('../', import.meta.url), { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && archiveDirectory.test(entry.name))
  .map((entry) => entry.name)
  .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
const nextLabel = versions.next && versions.next + ' (Unreleased)';
const sidebar: DefaultTheme.SidebarMulti = { '/guide/': sidebarLatest };
for (const version of archiveVersions)
  sidebar['/' + version + '/'] = await snapshotSidebar(version);
if (versions.next) sidebar['/next/'] = await snapshotSidebar('next');

export default defineConfig({
  title: 'Minahasa.js',
  description:
    'A lightweight HTTP server and RESTful API framework for Node.js, built in TypeScript.',
  cleanUrls: true,
  lastUpdated: true,
  markdown: {
    config(md) {
      // Repair the archived link at render time without modifying the snapshot.
      md.core.ruler.before('normalize', 'archived-proxy-migration-link', (state) => {
        if (state.env.relativePath !== 'v0.0.12/guide/plugins/http-proxy.md') return;
        state.src = state.src.replace(
          '](../migration-from-v0-0-9-to-v0-0-10.md)',
          '](../../../v0.0.11/guide/migration-from-v0-0-9-to-v0-0-10.md)',
        );
      });
    },
  },
  head: [
    ['meta', { name: 'theme-color', content: '#3178C6' }],
    ['link', { rel: 'icon', href: '/favicon.svg' }],
  ],
  transformHead({ pageData }) {
    const page = pageData.relativePath;
    if (page === '404.md') return;
    if (page.startsWith('next/')) return [['meta', { name: 'robots', content: 'noindex' }]];

    const canonicalPath = equivalentLatestGuide(page)
      .replace(/(^|\/)index\.md$/, '$1')
      .replace(/\.md$/, '');
    return [['link', { rel: 'canonical', href: new URL(canonicalPath, siteUrl).href }]];
  },
  sitemap: {
    hostname: siteUrl,
    transformItems(items) {
      return items.filter(({ url }) => {
        const section = url.split('/')[0];
        return section !== 'next' && !archiveDirectory.test(section);
      });
    },
  },
  themeConfig: {
    nav: [
      { text: 'Guide', link: '/guide/getting-started' },
      { text: 'Validation & OpenAPI', link: '/guide/validation-and-openapi' },
      { text: 'Operations', link: '/guide/production-and-operations' },
      { text: 'LLMs', link: '/llms.txt' },
      {
        text: 'Links',
        items: [
          { text: 'npm Package', link: 'https://www.npmjs.com/package/minahasa' },
          { text: 'GitHub Repository', link: 'https://github.com/bintvn/minahasa' },
          { text: 'Discord Community', link: 'https://discord.gg/7PNmMxykSF' },
        ],
      },
      {
        text: versions.latest,
        items: [
          { text: 'Latest · ' + versions.latest, link: '/guide/getting-started' },
          ...(nextLabel
            ? [{ text: 'Next · ' + nextLabel, link: '/next/guide/getting-started' }]
            : []),
          ...archiveVersions.map((version) => ({
            text: version,
            link: '/' + version + '/guide/getting-started',
          })),
        ],
      },
    ],
    sidebar,
    search: {
      provider: 'local',
      options: {
        _render(source, env, markdown) {
          const html = markdown.render(source, env);
          if (env.frontmatter?.search === false) return '';
          const folder = env.relativePath?.match(/^(next|v\d+\.\d+\.\d+)\//)?.[1];
          const version = (folder === 'next' ? nextLabel : folder) ?? versions.latest;
          return html.replace(
            /(<h[1-6]\b[^>]*>)([\s\S]*?)(<a\b[^>]*href="#)/g,
            `$1$2 <span>${version}</span>$3`,
          );
        },
      },
    },
    socialLinks: [
      { icon: 'github', link: 'https://github.com/bintvn/minahasa' },
      { icon: 'discord', link: 'https://discord.gg/7PNmMxykSF' },
    ],
    footer: {
      message: 'Released under the MIT License.',
      copyright: 'Copyright © <a href="https://bintvn.com">Bintan</a>',
    },
  },
  vite: {
    plugins: [
      llmstxt({
        domain: siteUrl,
        sidebar: { '/guide/': sidebarLatest },
        ignoreFiles: [
          ...archiveVersions.map((version) => `${version}/**`),
          ...(versions.next ? ['next/**'] : []),
        ],
      }),
    ],
  },
});
