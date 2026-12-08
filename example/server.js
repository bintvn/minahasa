import Minahasa from 'minahasa';

const server = new Minahasa({
  host: 'localhost',
  port: 3000,
});

(async () => {
  try {
    await server.initialize();
  } catch (error) {
    console.error(error);
  }
})();
