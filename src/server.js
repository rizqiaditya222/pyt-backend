const config = require('./config');
const { buatApp } = require('./app');
const { buatPool } = require('./db/pool');

const db = buatPool(config.databaseUrl);

buatApp({ db }).listen(config.port, () => {
  console.log(`Pyt backend berjalan di port ${config.port}`);
});
