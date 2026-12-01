const test = require('node:test');
const assert = require('node:assert/strict');
const { sendMail } = require('./mailer');

test('sendMail delivers through Resend when configured', async () => {
  const previousKey = process.env.RESEND_API_KEY;
  const previousFrom = process.env.MAIL_FROM;
  const previousFetch = global.fetch;
  let request;
  process.env.RESEND_API_KEY = 're_test_key';
  process.env.MAIL_FROM = 'MyTruckMovers <notifications@example.com>';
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
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
    if (previousFrom === undefined) delete process.env.MAIL_FROM;
    else process.env.MAIL_FROM = previousFrom;
    global.fetch = previousFetch;
  }
});
