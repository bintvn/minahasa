import { defineConfig } from '@hey-api/openapi-ts';

export default defineConfig({
  input: './openapi/default.json',
  output: {
    path: './src/api',
    module: {
      extension: '.js',
    },
  },
});
