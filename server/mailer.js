// Sends password-reset codes through Resend, with SMTP as a fallback.
const nodemailer = require('nodemailer');

let transporter = null, tried = false;
function getTransporter() {
  if (tried) return transporter;
  tried = true;
  if (!nodemailer || !process.env.SMTP_HOST) return null;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: +process.env.SMTP_PORT || 587,
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  return transporter;
}

async function sendMail({ to, subject, text }) {
  if (process.env.RESEND_API_KEY) {
    if (!process.env.MAIL_FROM) throw new Error('Set MAIL_FROM to a verified sender address.');
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ from: process.env.MAIL_FROM, to, subject, text }),
    });
    if (!response.ok) {
      let providerCode = '';
      try {
        const result = await response.json();
        if (typeof result.name === 'string' && /^[a-z0-9_-]{1,60}$/i.test(result.name)) {
          providerCode = `, ${result.name}`;
        }
      } catch {
        providerCode = '';
      }
      throw new Error(`Resend email delivery failed (HTTP ${response.status}${providerCode}).`);
    }
    return { sent: true, provider: 'resend' };
  }

  const t = getTransporter();
  if (t) {
    await t.sendMail({ from: process.env.MAIL_FROM || 'MyTruckMovers <no-reply@example.com>', to, subject, text });
    return { sent: true, provider: 'smtp' };
  }
  if (process.env.NODE_ENV === 'production') throw new Error('Configure RESEND_API_KEY or SMTP_HOST to send email.');
  console.info(`[mail] Local development reset email for ${to}: ${text}`);
  return { sent: false, provider: 'console' };
}

module.exports = { sendMail };
