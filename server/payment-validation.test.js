const test = require('node:test');
const assert = require('node:assert/strict');
const { callbackPayment } = require('./payment-validation');

const request = {
  price: 2500,
  mpesa_checkout_id: 'ws_CO_123',
  mpesa_merchant_id: 'merchant_123',
};
const success = {
  CheckoutRequestID: request.mpesa_checkout_id,
  MerchantRequestID: request.mpesa_merchant_id,
  ResultCode: 0,
  CallbackMetadata: { Item: [
    { Name: 'Amount', Value: 2500 },
    { Name: 'MpesaReceiptNumber', Value: 'ABC123XYZ' },
  ] },
};

test('accepts a successful callback only when IDs, amount, and receipt match', () => {
  assert.deepEqual(callbackPayment(success, request), { valid: true, status: 'paid', receipt: 'ABC123XYZ' });
  assert.equal(callbackPayment({ ...success, CheckoutRequestID: 'other' }, request).valid, false);
  assert.equal(callbackPayment({ ...success, CallbackMetadata: { Item: [
    { Name: 'Amount', Value: 1 },
    { Name: 'MpesaReceiptNumber', Value: 'ABC123XYZ' },
  ] } }, request).valid, false);
  assert.equal(callbackPayment({ ...success, CallbackMetadata: { Item: [{ Name: 'Amount', Value: 2500 }] } }, request).valid, false);
  assert.equal(callbackPayment({ ...success, ResultCode: null }, request).valid, false);
});

test('accepts a failed callback only when its correlation IDs match', () => {
  assert.deepEqual(callbackPayment({
    CheckoutRequestID: request.mpesa_checkout_id,
    MerchantRequestID: request.mpesa_merchant_id,
    ResultCode: 1032,
  }, request), { valid: true, status: 'failed' });
});
