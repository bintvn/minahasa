import { DefaultTheme } from 'vitepress';

export const sidebarV0_0_0: DefaultTheme.SidebarItem[] = [
  {
    text: 'Introduction',
    items: [
      { text: 'Getting Started', link: '/v0.0.0/guide/getting-started' },
      { text: 'Virtual Hosts & Routing', link: '/v0.0.0/guide/virtual-hosts-and-routing' },
    ],
  },
  {
    text: 'Schemas & API Docs',
    items: [{ text: 'Validation & OpenAPI', link: '/v0.0.0/guide/validation-and-openapi' }],
  },
  {
    text: 'Production & Deployment',
    items: [{ text: 'Proxies, Health & Limits', link: '/v0.0.0/guide/production-and-operations' }],
  },
  {
    text: 'Project',
    items: [{ text: 'Contributing & Releases', link: '/v0.0.0/guide/contributing-and-releases' }],
  },
];
