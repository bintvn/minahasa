import { socketIO } from '@minahasa.js/socket.io';
import { ws } from '@minahasa.js/ws';
import { VirtualHost } from '@minahasa.js/virtual-host';
import { defineApp, Router } from 'minahasa';
import { z } from 'zod';

const message = z.object({ text: z.string().min(1) });

const echo = ws({
  asyncapi: { channelId: 'echo' },
  schema: { incoming: message, outgoing: message },
  onMessage(value, { send }) {
    return send(value);
  },
});

const chat = socketIO({
  asyncapi: { channelId: 'chat' },
  namespaces: {
    '/chat': { receive: { 'chat:send': message }, send: { 'chat:received': message } },
  },
  setup(io) {
    const channel = io.of('/chat');
    channel.on('connection', (socket) => {
      socket.on('chat:send', (data) => {
        const result = message.safeParse(data);
        if (result.success) channel.emit('chat:received', result.data);
      });
    });
  },
});

const realtime = new Router().realtime('/echo/:room', echo).realtime('/socket.io', chat);

const one = new VirtualHost({
  host: ['one.test', 'one-alias.test'],
  default: true,
  openapi: true,
  asyncapi: true,
});
const two = new VirtualHost({ host: 'two.test', openapi: true, asyncapi: true });

for (const host of [one, two]) {
  host.get('/health', (_request, response) => {
    response.json({ ready: host.isRunning });
  });
  host.router.add(realtime, '/v1');
}

export default defineApp({ vhosts: { one, two } });
