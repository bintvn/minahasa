import { DefaultTheme } from 'vitepress';

export const sidebarV0_0_2: DefaultTheme.SidebarItem[] = [
  {
    text: 'Introduction',
    items: [
      { text: 'Getting Started', link: '/guide/getting-started' },
      { text: 'Virtual Hosts & Routing', link: '/guide/virtual-hosts-and-routing' },
    ],
  },
  {
    text: 'Schemas & API Docs',
    items: [{ text: 'Validation & OpenAPI', link: '/guide/validation-and-openapi' }],
  },
  {
    text: 'Production & Deployment',
    items: [{ text: 'Proxies, Health & Limits', link: '/guide/production-and-operations' }],
  },
  {
    text: 'Project',
    items: [{ text: 'Contributing & Releases', link: '/guide/contributing-and-releases' }],
  },
];
