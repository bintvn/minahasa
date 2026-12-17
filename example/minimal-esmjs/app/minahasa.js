import { defineApp } from 'minahasa';
import { localhost } from './localhost/index.js';
import { devTunnelHost } from './chnwsrwm-3000.asse.devtunnels.ms/index.js';

export default defineApp({
  vhosts: { localhost, devTunnelHost },
});
