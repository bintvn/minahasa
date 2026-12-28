import createApp from './app.ts';
import { createConfig } from './config.ts';
import { generateOpenapi } from './utils.ts';

const start = async () => {
  const config = await createConfig();
  const app = await createApp(config);

  if (config.isDev) await generateOpenapi(app);

  await app.listen();
};

start().catch(console.error);
