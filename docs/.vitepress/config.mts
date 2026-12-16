import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { defineConfig, type DefaultTheme } from 'vitepress';
import { sidebarLatest } from './sidebars/latest.js';
import versions from './versions.json' with { type: 'json' };
import llmstxt from 'vitepress-plugin-llms';
import { join } from 'node:path';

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
  .filter((entry) => entry.isDirectory() && /^v\d+\.\d+\.\d+$/.test(entry.name))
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
  vite: {
    plugins: [
      llmstxt({
        domain: 'https://minahasajs.bintvn.com',
        ignoreFiles: ['v0.*/**', 'next/**'],
      }),
    ],
  },
  buildEnd(siteConfig) {
    const llmsTxtPath = join(siteConfig.outDir, 'llms.txt');

    if (existsSync(llmsTxtPath)) {
      const content = readFileSync(llmsTxtPath, 'utf-8');
      writeFileSync(llmsTxtPath, `${content.trimEnd()}\n`, 'utf-8');
    }
  },
});
