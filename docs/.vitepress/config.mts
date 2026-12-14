import { readdirSync } from 'node:fs';
import { defineConfig, type DefaultTheme } from 'vitepress';
import { sidebarLatest } from './sidebars/latest';
import { sidebarV0_0_0 } from './sidebars/v0.0.0';
import { sidebarV0_0_1 } from './sidebars/v0.0.1';
import { sidebarV0_0_2 } from './sidebars/v0.0.2';
import { sidebarV0_0_3 } from './sidebars/v0.0.3';
import { sidebarV0_0_4 } from './sidebars/v0.0.4';
import { sidebarV0_0_5 } from './sidebars/v0.0.5';
import versions from './versions.json';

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

const archives: Record<string, DefaultTheme.SidebarItem[]> = {
  'v0.0.0': sidebarV0_0_0,
  'v0.0.1': sidebarV0_0_1,
  'v0.0.2': sidebarV0_0_2,
  'v0.0.3': sidebarV0_0_3,
  'v0.0.4': sidebarV0_0_4,
  'v0.0.5': sidebarV0_0_5,
};

async function snapshotSidebar(directory: string): Promise<DefaultTheme.SidebarItem[]> {
  const { sidebarLatest } = await import(
    new URL('../' + directory + '/sidebar.ts', import.meta.url).href
  );
  return scopeSidebar(sidebarLatest, '/' + directory);
}

for (const entry of readdirSync(new URL('../', import.meta.url), { withFileTypes: true })) {
  if (
    entry.isDirectory() &&
    /^v\d+\.\d+\.\d+$/.test(entry.name) &&
    !Object.hasOwn(archives, entry.name)
  ) {
    archives[entry.name] = await snapshotSidebar(entry.name);
  }
}

const archiveVersions = Object.keys(archives).sort((a, b) =>
  b.localeCompare(a, 'en', { numeric: true }),
);
const nextLabel = versions.next && versions.next + ' (Unreleased)';
const sidebar: DefaultTheme.SidebarMulti = { '/guide/': sidebarLatest };
for (const version of archiveVersions) sidebar['/' + version + '/'] = archives[version];
if (versions.next) sidebar['/next/'] = await snapshotSidebar('next');

export default defineConfig({
  title: 'MinahasaJS',
  description:
    'A lightweight HTTP server and RESTful API framework for Node.js, built in TypeScript.',
  cleanUrls: true,
  lastUpdated: true,
  transformPageData({ relativePath, frontmatter }) {
    if (relativePath === 'index.md' || relativePath.startsWith('guide/')) {
      frontmatter.pageClass = 'minahasa-latest';
    }
  },
  head: [
    ['meta', { name: 'theme-color', content: '#3178C6' }],
    ['link', { rel: 'icon', href: '/favicon.svg' }],
  ],
  sitemap: {
    hostname: 'https://minahasajs.bintvn.com',
  },
  themeConfig: {
    nav: [
      { text: 'Guide', link: '/guide/getting-started' },
      { text: 'Validation & OpenAPI', link: '/guide/validation-and-openapi' },
      { text: 'Operations', link: '/guide/production-and-operations' },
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
});
