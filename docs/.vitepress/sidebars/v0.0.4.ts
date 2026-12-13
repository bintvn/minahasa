import { DefaultTheme } from 'vitepress';

export const sidebarV0_0_4: DefaultTheme.SidebarItem[] = [
  {
    text: 'Start Here',
    items: [{ text: 'Getting Started', link: '/v0.0.4/guide/getting-started' }],
  },
  {
    text: 'Core Concepts',
    items: [
      { text: 'Virtual Hosts & Routing', link: '/v0.0.4/guide/virtual-hosts-and-routing' },
      { text: 'Request & Response', link: '/v0.0.4/guide/request-and-response' },
      { text: 'File Uploads & Responses', link: '/v0.0.4/guide/file-uploads-and-responses' },
      { text: 'Middleware', link: '/v0.0.4/guide/middleware' },
    ],
  },
  {
    text: 'Schemas & API Docs',
    items: [
      { text: 'Validation & OpenAPI', link: '/v0.0.4/guide/validation-and-openapi' },
      { text: 'OpenAPI CLI', link: '/v0.0.4/guide/openapi-cli' },
    ],
  },
  {
    text: 'Deployment & Operations',
    items: [
      { text: 'Proxies, Health & Limits', link: '/v0.0.4/guide/production-and-operations' },
      { text: 'Server & Host Options', link: '/v0.0.4/guide/configuration' },
    ],
  },
  {
    text: 'Project',
    items: [
      { text: 'Contributing & Releases', link: '/v0.0.4/guide/contributing-and-releases' },
      { text: 'Changelog', link: '/v0.0.4/guide/changelog' },
    ],
  },
];
