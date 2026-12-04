const mpesa = require('./mpesa');

const BASE = process.env.MPESA_ENV === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';
const INITIATOR_NAME = process.env.MPESA_B2C_INITIATOR_NAME || '';
const SECURITY_CREDENTIAL = process.env.MPESA_B2C_SECURITY_CREDENTIAL || '';
const SHORTCODE = process.env.MPESA_B2C_SHORTCODE || '';
const CALLBACK_SECRET = process.env.MPESA_B2C_CALLBACK_SECRET || '';
const APP_BASE_URL = (process.env.APP_BASE_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');

function callbackUrls() {
  if (!APP_BASE_URL || !CALLBACK_SECRET) return null;
  try {
    const base = new URL(APP_BASE_URL);
    if (base.protocol !== 'https:' || ['localhost', '127.0.0.1', '::1'].includes(base.hostname)) return null;
    return {
      resultUrl: `${base.origin}/api/payments/b2c/result/${CALLBACK_SECRET}`,
      timeoutUrl: `${base.origin}/api/payments/b2c/timeout/${CALLBACK_SECRET}`,
    };
  } catch {
    return null;
  }
}

function configured() {
  return Boolean(
    process.env.MPESA_CONSUMER_KEY &&
    process.env.MPESA_CONSUMER_SECRET &&
    INITIATOR_NAME &&
    SECURITY_CREDENTIAL &&
    SHORTCODE &&
    CALLBACK_SECRET.length >= 32 &&
    callbackUrls()
  );
}

async function payDriver({ phone, amount, requestId }) {
  if (!configured()) {
    const error = new Error('M-Pesa B2C payouts are not configured.');
    error.code = 'B2C_NOT_CONFIGURED';
    throw error;
  }
  const msisdn = mpesa.normalizePhone(phone);
  if (!msisdn) {
    const error = new Error('Driver account does not have a valid M-Pesa phone number.');
    error.code = 'B2C_INVALID_PHONE';
    error.providerRejected = true;
    throw error;
  }
  if (!Number.isSafeInteger(Number(amount)) || Number(amount) < 1) {
    const error = new Error('Driver payout amount must be a whole KES amount greater than zero.');
    error.code = 'B2C_INVALID_AMOUNT';
    error.providerRejected = true;
    throw error;
  }

  const urls = callbackUrls();
  const response = await fetch(`${BASE}/mpesa/b2c/v1/paymentrequest`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await mpesa.getToken()}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      InitiatorName: INITIATOR_NAME,
      SecurityCredential: SECURITY_CREDENTIAL,
      CommandID: 'BusinessPayment',
      Amount: Math.round(Number(amount)),
      PartyA: SHORTCODE,
      PartyB: msisdn,
      Remarks: `Driver payout for trip ${requestId}`.slice(0, 100),
      QueueTimeOutURL: urls.timeoutUrl,
      ResultURL: urls.resultUrl,
      Occasion: `Trip ${requestId}`.slice(0, 100),
    }),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    const error = new Error('M-Pesa returned an unreadable B2C response; payout status is uncertain.');
    error.code = 'B2C_UNCERTAIN_RESPONSE';
    throw error;
  }
  if (!response.ok) {
    const error = new Error(`M-Pesa returned HTTP ${response.status}; verify transaction status before retrying.`);
    error.code = 'B2C_UNCERTAIN_RESPONSE';
    throw error;
  }
  if (String(result.ResponseCode) !== '0') {
    const error = new Error(result.errorMessage || result.ResponseDescription || 'M-Pesa rejected the B2C payout request.');
    error.code = 'B2C_PROVIDER_REJECTED';
    error.providerRejected = true;
    throw error;
  }
  if (!result.ConversationID || !result.OriginatorConversationID) {
    const error = new Error('M-Pesa accepted the payout request without usable transaction identifiers; payout status is uncertain.');
    error.code = 'B2C_UNTRACKED';
    throw error;
  }
  return {
    phone: msisdn,
    conversationId: String(result.ConversationID),
    originatorConversationId: String(result.OriginatorConversationID),
  };
}

module.exports = { configured, callbackUrls, payDriver };
