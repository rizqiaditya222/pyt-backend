const config = require('./config');
const { buatApp } = require('./app');

buatApp().listen(config.port, () => {
  console.log(`Pyt backend berjalan di port ${config.port}`);
});
