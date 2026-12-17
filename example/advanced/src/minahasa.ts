import 'reflect-metadata';
import { defineApp } from 'minahasa';
import dataSource from './core/db.js';
import { frontendAgent, localhost, tunnelVhost, unknownVhost } from './vhost-manager.js';

export default defineApp({
  vhosts: { localhost, tunnelVhost, unknownVhost },
  async onStartup() {
    console.log('Initializing database...');
    await dataSource.initialize();
    console.log('Initializing database... Done');

    console.log('Synchronizing database...');
    await dataSource.synchronize();
    console.log('Synchronizing database... Done');
  },
  async onShutdown() {
    frontendAgent.destroy();
    if (dataSource.isInitialized) {
      console.log('Closing database...');
      await dataSource.destroy();
      console.log('Closing database... Done');
    }
  },
});
