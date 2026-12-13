import { DefaultTheme } from 'vitepress';

export const sidebarV0_0_5: DefaultTheme.SidebarItem[] = [
  {
    text: 'Start Here',
    items: [{ text: 'Getting Started', link: '/v0.0.5/guide/getting-started' }],
  },
  {
    text: 'Core Concepts',
    items: [
      { text: 'Virtual Hosts & Routing', link: '/v0.0.5/guide/virtual-hosts-and-routing' },
      { text: 'Request & Response', link: '/v0.0.5/guide/request-and-response' },
      { text: 'File Uploads & Responses', link: '/v0.0.5/guide/file-uploads-and-responses' },
      { text: 'Middleware', link: '/v0.0.5/guide/middleware' },
    ],
  },
  {
    text: 'Schemas & API Docs',
    items: [
      { text: 'Validation & OpenAPI', link: '/v0.0.5/guide/validation-and-openapi' },
      { text: 'OpenAPI CLI', link: '/v0.0.5/guide/openapi-cli' },
    ],
  },
  {
    text: 'Deployment & Operations',
    items: [
      { text: 'Proxies, Health & Limits', link: '/v0.0.5/guide/production-and-operations' },
      { text: 'Server & Host Options', link: '/v0.0.5/guide/configuration' },
    ],
  },
  {
    text: 'Project',
    items: [
      { text: 'Contributing & Releases', link: '/v0.0.5/guide/contributing-and-releases' },
      { text: 'Changelog', link: '/v0.0.5/guide/changelog' },
    ],
  },
];
