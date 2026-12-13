import { defineConfig } from 'vitepress';
import { sidebarLatest } from './sidebars/latest';
import { sidebarV0_0_0 } from './sidebars/v0.0.0';
import { sidebarV0_0_1 } from './sidebars/v0.0.1';
import { sidebarV0_0_2 } from './sidebars/v0.0.2';
import { sidebarV0_0_3 } from './sidebars/v0.0.3';
import { sidebarV0_0_4 } from './sidebars/v0.0.4';
import { sidebarV0_0_5 } from './sidebars/v0.0.5';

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
        text: 'v0.0.6 (Unreleased)',
        items: [
          { text: 'v0.0.6 (Unreleased)', link: '/guide/getting-started' },
          { text: 'v0.0.5', link: '/v0.0.5/guide/getting-started' },
          { text: 'v0.0.4', link: '/v0.0.4/guide/getting-started' },
          { text: 'v0.0.3', link: '/v0.0.3/guide/getting-started' },
          { text: 'v0.0.2', link: '/v0.0.2/guide/getting-started' },
          { text: 'v0.0.1', link: '/v0.0.1/guide/getting-started' },
          { text: 'v0.0.0', link: '/v0.0.0/guide/getting-started' },
        ],
      },
    ],
    sidebar: {
      '/guide/': sidebarLatest,
      '/v0.0.0/': sidebarV0_0_0,
      '/v0.0.1/': sidebarV0_0_1,
      '/v0.0.2/': sidebarV0_0_2,
      '/v0.0.3/': sidebarV0_0_3,
      '/v0.0.4/': sidebarV0_0_4,
      '/v0.0.5/': sidebarV0_0_5,
    },
    search: {
      provider: 'local',
      options: {
        _render(source, env, markdown) {
          const html = markdown.render(source, env);
          if (env.frontmatter?.search === false) return '';
          const version =
            env.relativePath?.match(/^(v0\.0\.[0-5])\//)?.[1] ?? 'v0.0.6 (Unreleased)';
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
