const { defineApp } = require('minahasa');
const devTunnelHost = require('./chnwsrwm-3000.asse.devtunnels.ms');
const localhost = require('./localhost');

module.exports = defineApp({
  vhosts: { localhost, devTunnelHost },
});
