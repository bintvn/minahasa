import { DefaultTheme } from 'vitepress';

export const sidebarLatest: DefaultTheme.SidebarItem[] = [
  {
    text: 'Start Here',
    items: [{ text: 'Getting Started', link: '/guide/getting-started' }],
  },
  {
    text: 'Core Concepts',
    items: [
      { text: 'Virtual Hosts & Routing', link: '/guide/virtual-hosts-and-routing' },
      { text: 'Request & Response', link: '/guide/request-and-response' },
      { text: 'File Uploads & Responses', link: '/guide/file-uploads-and-responses' },
      { text: 'Middleware', link: '/guide/middleware' },
    ],
  },
  {
    text: 'Schemas & API Docs',
    items: [
      { text: 'Validation & OpenAPI', link: '/guide/validation-and-openapi' },
      { text: 'OpenAPI CLI', link: '/guide/openapi-cli' },
    ],
  },
  {
    text: 'Minahasa CLI',
    items: [
      { text: 'minahasa dev', link: '/guide/minahasa-dev' },
      { text: 'minahasa build', link: '/guide/minahasa-build' },
    ],
  },
  {
    text: 'Deployment & Operations',
    items: [
      { text: 'Proxies, Health & Limits', link: '/guide/production-and-operations' },
      { text: 'Server & Host Options', link: '/guide/configuration' },
    ],
  },
  {
    text: 'Project',
    items: [
      { text: 'Contributing & Releases', link: '/guide/contributing-and-releases' },
      { text: 'Changelog', link: '/guide/changelog' },
    ],
  },
];
