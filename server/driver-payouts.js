const mpesa = require('./mpesa');

async function payEligibleDriver(db, mpesaB2c, requestId, { retryFailed = false, allowLegacy = false } = {}) {
  const trip = await db.prepare(`SELECT r.*, u.phone AS driver_phone
    FROM requests r JOIN users u ON u.id=r.driver_id WHERE r.id=? AND u.role='driver'`).get(requestId);
  if (!trip || trip.status !== 'completed' || trip.payment_status !== 'paid') return { status: 'not_due' };
  const expectedStatuses = retryFailed ? ['failed', ...(allowLegacy ? ['legacy'] : [])] : ['not_due'];

  if (Number(trip.driver_amount) <= 0) {
    const result = await db.prepare(`UPDATE requests SET driver_payout_status='not_required',
      settlement_status='paid', settled_at=CURRENT_TIMESTAMP, settlement_reference='No driver amount due'
      WHERE id=? AND payment_status='paid' AND status='completed'
        AND driver_payout_status IN (${expectedStatuses.map(() => '?').join(',')})`)
      .run(requestId, ...expectedStatuses);
    return { status: result.changes ? 'not_required' : 'not_due' };
  }
  if (!mpesaB2c.configured()) return { status: 'not_configured' };

  const phone = mpesa.normalizePhone(trip.driver_phone);
  if (!phone) {
    await db.prepare(`UPDATE requests SET driver_payout_status='failed',
      driver_payout_failure='Driver account does not have a valid M-Pesa phone number.'
      WHERE id=? AND driver_payout_status IN (${expectedStatuses.map(() => '?').join(',')})`)
      .run(requestId, ...expectedStatuses);
    return { status: 'failed', error: 'Driver account does not have a valid M-Pesa phone number.' };
  }

  const claimed = await db.prepare(`UPDATE requests SET driver_payout_status='initiating',
    driver_payout_phone=?, driver_payout_failure=NULL, driver_payout_receipt=NULL,
    driver_payout_conversation_id=NULL, driver_payout_originator_conversation_id=NULL,
    driver_payout_requested_at=CURRENT_TIMESTAMP
    WHERE id=? AND payment_status='paid' AND status='completed' AND driver_payout_status IN (${expectedStatuses.map(() => '?').join(',')})`)
    .run(phone, requestId, ...expectedStatuses);
  if (!claimed.changes) return { status: 'not_due' };

  try {
    const payout = await mpesaB2c.payDriver({
      phone,
      amount: Number(trip.driver_amount),
      requestId: trip.id,
    });
    await db.prepare(`UPDATE requests SET driver_payout_status='processing',
      driver_payout_conversation_id=?, driver_payout_originator_conversation_id=?
      WHERE id=? AND driver_payout_status='initiating'`)
      .run(payout.conversationId, payout.originatorConversationId, requestId);
    return { status: 'processing' };
  } catch (error) {
    const payoutStatus = error.providerRejected ? 'failed' : 'unknown';
    await db.prepare(`UPDATE requests SET driver_payout_status=?, driver_payout_failure=?
      WHERE id=? AND driver_payout_status='initiating'`)
      .run(payoutStatus, String(error.message || 'Payout request failed.').slice(0, 250), requestId);
    console.error(`Automatic driver payout for trip ${requestId} ${payoutStatus}:`, error.message);
    return { status: payoutStatus, error: error.message };
  }
}

function resultReceipt(result) {
  const parameters = result && result.ResultParameters && result.ResultParameters.ResultParameter;
  const receipt = Array.isArray(parameters) && parameters.find((item) =>
    item && ['TransactionReceipt', 'TransactionID'].includes(item.Key));
  return String((receipt && receipt.Value) || (result && result.TransactionID) || '').slice(0, 100) || null;
}

function callbackMatchesSecret(received, expected) {
  const a = Buffer.from(String(received || ''));
  const b = Buffer.from(String(expected || ''));
  return b.length >= 32 && a.length === b.length && require('node:crypto').timingSafeEqual(a, b);
}

module.exports = { payEligibleDriver, resultReceipt, callbackMatchesSecret };
