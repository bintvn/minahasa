import { defineApp } from 'minahasa';
import localhost from './localhost.host.js';

export default defineApp({
  vhosts: { localhost },
});
