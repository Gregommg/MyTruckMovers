function callbackPayment(callback, request) {
  if (!callback || !request ||
    String(callback.CheckoutRequestID || '') !== String(request.mpesa_checkout_id || '') ||
    String(callback.MerchantRequestID || '') !== String(request.mpesa_merchant_id || '')) {
    return { valid: false, reason: 'M-Pesa callback identifiers do not match the pending payment.' };
  }

  if (callback.ResultCode == null || String(callback.ResultCode).trim() === '') {
    return { valid: false, reason: 'M-Pesa callback has no valid result code.' };
  }
  const resultCode = Number(callback.ResultCode);
  if (!Number.isInteger(resultCode)) return { valid: false, reason: 'M-Pesa callback has no valid result code.' };
  if (resultCode !== 0) return { valid: true, status: 'failed' };

  const items = (callback.CallbackMetadata && callback.CallbackMetadata.Item) || [];
  const value = (name) => {
    const item = items.find((entry) => entry.Name === name);
    return item && item.Value;
  };
  const amount = Number(value('Amount'));
  const receipt = value('MpesaReceiptNumber');
  if (amount !== Number(request.price) || typeof receipt !== 'string' || !receipt.trim()) {
    return { valid: false, reason: 'M-Pesa callback amount or receipt is invalid.' };
  }

  return { valid: true, status: 'paid', receipt: receipt.trim() };
}

module.exports = { callbackPayment };
