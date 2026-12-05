const nodemailer = require('nodemailer');

/**
 * Pengirim email lewat SMTP (mis. Gmail dengan App Password). Mengembalikan null bila SMTP belum
 * diatur, agar lupa sandi menjawab LUPA_SANDI_BELUM_SIAP. Di test diganti versi palsu lewat
 * buatApp({ kirimEmail }).
 */
function buatPengirimEmail(config) {
  if (!config.smtpHost || !config.smtpUser || !config.smtpPass) return null;
  const transport = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpPort === 465,
    auth: { user: config.smtpUser, pass: config.smtpPass },
  });
  const dari = `"Pyt" <${config.emailPengirim || config.smtpUser}>`;
  return async function kirimEmail({ ke, judul, teks, html }) {
    await transport.sendMail({ from: dari, to: ke, subject: judul, text: teks, html });
  };
}

module.exports = { buatPengirimEmail };
