const test = require('node:test');
const assert = require('node:assert/strict');

function loadPayoutClient() {
  process.env.MPESA_ENV = 'sandbox';
  process.env.MPESA_CONSUMER_KEY = 'test-consumer-key';
  process.env.MPESA_CONSUMER_SECRET = 'test-consumer-secret';
  process.env.MPESA_B2C_INITIATOR_NAME = 'test-initiator';
  process.env.MPESA_B2C_SECURITY_CREDENTIAL = 'test-encrypted-credential';
  process.env.MPESA_B2C_SHORTCODE = '600000';
  process.env.MPESA_B2C_CALLBACK_SECRET = 'a'.repeat(40);
  process.env.APP_BASE_URL = 'https://example.test';
  const mpesaPath = require.resolve('./mpesa');
  const b2cPath = require.resolve('./mpesa-b2c');
  delete require.cache[b2cPath];
  const mpesa = require(mpesaPath);
  mpesa.getToken = async () => 'test-access-token';
  return require(b2cPath);
}

test('B2C payout uses the driver M-Pesa number and protected callbacks', async (t) => {
  const client = loadPayoutClient();
  const originalFetch = global.fetch;
  let request;
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return {
      ok: true,
      json: async () => ({
        ResponseCode: '0',
        ConversationID: 'conversation-1',
        OriginatorConversationID: 'originator-1',
      }),
    };
  };

  const result = await client.payDriver({ phone: '+254712345678', amount: 1250, requestId: 42 });
  assert.equal(result.phone, '254712345678');
  assert.equal(result.conversationId, 'conversation-1');
  assert.equal(request.url, 'https://sandbox.safaricom.co.ke/mpesa/b2c/v1/paymentrequest');
  assert.equal(request.options.headers.Authorization, 'Bearer test-access-token');
  assert.equal(request.body.CommandID, 'BusinessPayment');
  assert.equal(request.body.Amount, 1250);
  assert.equal(request.body.PartyA, '600000');
  assert.equal(request.body.PartyB, '254712345678');
  assert.equal(request.body.ResultURL, 'https://example.test/api/payments/b2c/result/' + 'a'.repeat(40));
  assert.equal(request.body.QueueTimeOutURL, 'https://example.test/api/payments/b2c/timeout/' + 'a'.repeat(40));
});

test('B2C payout fails closed on invalid recipient or provider rejection', async (t) => {
  const client = loadPayoutClient();
  await assert.rejects(client.payDriver({ phone: 'not-a-phone', amount: 100, requestId: 1 }),
    (error) => error.code === 'B2C_INVALID_PHONE' && error.providerRejected);

  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ ResponseCode: '1', ResponseDescription: 'Rejected' }),
  });
  await assert.rejects(client.payDriver({ phone: '0712345678', amount: 100, requestId: 1 }),
    (error) => error.code === 'B2C_PROVIDER_REJECTED' && error.providerRejected);

  global.fetch = async () => ({
    ok: false,
    status: 503,
    json: async () => ({ errorMessage: 'Service unavailable' }),
  });
  await assert.rejects(client.payDriver({ phone: '0712345678', amount: 100, requestId: 1 }),
    (error) => error.code === 'B2C_UNCERTAIN_RESPONSE' && !error.providerRejected);
});

test('B2C callback secret comparison is timing-safe and rejects short secrets', () => {
  const payouts = require('./driver-payouts');
  assert.equal(payouts.callbackMatchesSecret('a'.repeat(40), 'a'.repeat(40)), true);
  assert.equal(payouts.callbackMatchesSecret('wrong', 'a'.repeat(40)), false);
  assert.equal(payouts.callbackMatchesSecret('short', 'short'), false);
});

test('eligible payout claims a trip once and sends the saved driver share', async () => {
  const payouts = require('./driver-payouts');
  const trip = {
    id: 5,
    status: 'completed',
    payment_status: 'paid',
    driver_amount: 1250,
    driver_phone: '0712345678',
    driver_payout_status: 'not_due',
  };
  const db = {
    prepare(sql) {
      return {
        get: async () => trip,
        run: async (...params) => {
          if (sql.includes("SET driver_payout_status='initiating'")) {
            if (trip.driver_payout_status !== 'not_due') return { changes: 0 };
            trip.driver_payout_status = 'initiating';
            trip.driver_payout_phone = params[0];
            return { changes: 1 };
          }
          if (sql.includes("SET driver_payout_status='processing'")) {
            trip.driver_payout_status = 'processing';
            trip.driver_payout_conversation_id = params[0];
            trip.driver_payout_originator_conversation_id = params[1];
          }
          return { changes: 1 };
        },
      };
    },
  };
  const sent = [];
  const b2c = {
    configured: () => true,
    payDriver: async (details) => {
      sent.push(details);
      return { conversationId: 'conversation-5', originatorConversationId: 'originator-5' };
    },
  };

  assert.deepEqual(await payouts.payEligibleDriver(db, b2c, 5), { status: 'processing' });
  assert.deepEqual(sent, [{ phone: '254712345678', amount: 1250, requestId: 5 }]);
  assert.deepEqual(await payouts.payEligibleDriver(db, b2c, 5), { status: 'not_due' });
  assert.equal(sent.length, 1);
});
