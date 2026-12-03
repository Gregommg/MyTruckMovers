const test = require('node:test');
const assert = require('node:assert/strict');
const { sendMail } = require('./mailer');

test('sendMail delivers through Resend when configured', async () => {
  const previousProvider = process.env.MAIL_PROVIDER;
  const previousKey = process.env.RESEND_API_KEY;
  const previousFrom = process.env.MAIL_FROM;
  const previousSmtpHost = process.env.SMTP_HOST;
  const previousFetch = global.fetch;
  let request;
  process.env.MAIL_PROVIDER = 'resend';
  process.env.RESEND_API_KEY = 're_test_key';
  process.env.MAIL_FROM = 'MyTruckMovers <notifications@example.com>';
  process.env.SMTP_HOST = 'smtp.example.com';
  global.fetch = async (url, options) => {
    request = { url, options };
    return { ok: true, status: 200 };
  };

  try {
    assert.deepEqual(await sendMail({ to: 'user@example.com', subject: 'Trip update', text: 'Driver assigned.' }),
      { sent: true, provider: 'resend' });
    assert.equal(request.url, 'https://api.resend.com/emails');
    assert.equal(request.options.headers.Authorization, 'Bearer re_test_key');
    assert.deepEqual(JSON.parse(request.options.body), {
      from: 'MyTruckMovers <notifications@example.com>',
      to: 'user@example.com',
      subject: 'Trip update',
      text: 'Driver assigned.',
    });
  } finally {
    if (previousProvider === undefined) delete process.env.MAIL_PROVIDER;
    else process.env.MAIL_PROVIDER = previousProvider;
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
    if (previousFrom === undefined) delete process.env.MAIL_FROM;
    else process.env.MAIL_FROM = previousFrom;
    if (previousSmtpHost === undefined) delete process.env.SMTP_HOST;
    else process.env.SMTP_HOST = previousSmtpHost;
    global.fetch = previousFetch;
  }
});

test('sendMail does not fall back to SMTP when Resend is selected but not configured', async () => {
  const previousProvider = process.env.MAIL_PROVIDER;
  const previousKey = process.env.RESEND_API_KEY;
  const previousSmtpHost = process.env.SMTP_HOST;
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.MAIL_PROVIDER = 'resend';
  delete process.env.RESEND_API_KEY;
  process.env.SMTP_HOST = 'smtp.example.com';
  process.env.NODE_ENV = 'production';

  try {
    await assert.rejects(
      sendMail({ to: 'user@example.com', subject: 'Reset code', text: '123456' }),
      { message: 'MAIL_PROVIDER is resend but RESEND_API_KEY is not configured.' },
    );
  } finally {
    if (previousProvider === undefined) delete process.env.MAIL_PROVIDER;
    else process.env.MAIL_PROVIDER = previousProvider;
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
    if (previousSmtpHost === undefined) delete process.env.SMTP_HOST;
    else process.env.SMTP_HOST = previousSmtpHost;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});

test('sendMail reports Resend error codes without logging provider response details', async () => {
  const previousProvider = process.env.MAIL_PROVIDER;
  const previousKey = process.env.RESEND_API_KEY;
  const previousFrom = process.env.MAIL_FROM;
  const previousFetch = global.fetch;
  process.env.MAIL_PROVIDER = 'resend';
  process.env.RESEND_API_KEY = 're_test_key';
  process.env.MAIL_FROM = 'MyTruckMovers <notifications@example.com>';
  global.fetch = async () => ({
    ok: false,
    status: 403,
    json: async () => ({ name: 'domain_not_verified', message: 'Sensitive provider details' }),
  });

  try {
    await assert.rejects(
      sendMail({ to: 'user@example.com', subject: 'Reset code', text: '123456' }),
      { message: 'Resend email delivery failed (HTTP 403, domain_not_verified).' },
    );
  } finally {
    if (previousProvider === undefined) delete process.env.MAIL_PROVIDER;
    else process.env.MAIL_PROVIDER = previousProvider;
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
    if (previousFrom === undefined) delete process.env.MAIL_FROM;
    else process.env.MAIL_FROM = previousFrom;
    global.fetch = previousFetch;
  }
});
