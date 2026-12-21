import type { DefaultTheme } from 'vitepress';

export const sidebarLatest: DefaultTheme.SidebarItem[] = [
  {
    text: 'Start Here',
    items: [
      { text: 'Getting Started', link: '/guide/getting-started' },
      {
        text: 'Migration from v0.0.13 to v0.0.14',
        link: '/guide/migration-from-v0-0-13-to-v0-0-14',
      },
      {
        text: 'Migration from v0.0.12 to v0.0.13',
        link: '/guide/migration-from-v0-0-12-to-v0-0-13',
      },
      { text: 'Repository Examples', link: '/guide/examples' },
      { text: 'Global CLI migration (unreleased)', link: '/next/global-cli' },
    ],
  },
  {
    text: 'Core Concepts',
    items: [
      { text: 'Virtual Hosts & Routing', link: '/guide/virtual-hosts-and-routing' },
      { text: 'Virtual Host Management', link: '/guide/virtual-host-management' },
      { text: 'Request & Response', link: '/guide/request-and-response' },
      { text: 'File Uploads & Responses', link: '/guide/file-uploads-and-responses' },
      { text: 'Middleware', link: '/guide/middleware' },
      { text: 'Error Handling', link: '/guide/error-handling' },
    ],
  },
  {
    text: 'Schemas & API Docs',
    items: [
      { text: 'Schema & TypeScript', link: '/guide/schema-and-types' },
      { text: 'Validation & OpenAPI', link: '/guide/validation-and-openapi' },
      { text: 'OpenAPI CLI', link: '/guide/openapi-cli' },
      { text: 'WebSocket, Socket.IO & AsyncAPI', link: '/guide/realtime' },
    ],
  },
  {
    text: 'Minahasa CLI',
    items: [
      { text: 'Environment Variables', link: '/guide/environment-variables' },
      { text: 'minahasa dev', link: '/guide/minahasa-dev' },
      { text: 'minahasa build', link: '/guide/minahasa-build' },
      { text: 'minahasa start', link: '/guide/minahasa-build#build-and-start-the-server' },
    ],
  },
  {
    text: 'AI (Artificial Intelligence)',
    items: [
      { text: 'LLMs', link: '/llms.txt' },
      { text: 'Full LLMs', link: '/llms-full.txt' },
    ],
  },
  {
    text: 'Deployment & Operations',
    items: [
      { text: 'Server & Host Options', link: '/guide/configuration' },
      { text: 'Server Lifecycle & Events', link: '/guide/server-lifecycle' },
      { text: 'Cluster Integration & Performance', link: '/guide/cluster-performance' },
      { text: 'Proxies, Health & Limits', link: '/guide/production-and-operations' },
    ],
  },
  {
    text: 'Plugins',
    items: [
      { text: 'http-proxy', link: '/guide/plugins/http-proxy' },
      { text: 'ws', link: '/guide/plugins/ws' },
      { text: 'socket.io', link: '/guide/plugins/socket.io' },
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
