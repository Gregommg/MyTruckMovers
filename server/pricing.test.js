const test = require('node:test');
const assert = require('node:assert/strict');
const { TRUCK_TYPES, haversine, quote } = require('./pricing');

test('quote uses configured truck prices instead of defaults', () => {
  const configured = TRUCK_TYPES.map((truck) =>
    truck.id === 'pickup' ? { ...truck, base: 123, perKm: 7 } : truck);
  const distance = Math.round(haversine(0, 0, 0, 1) * 1.3 * 10) / 10;

  assert.equal(quote('pickup', 0, 0, 0, 1, configured).price,
    Math.round((123 + 7 * distance) / 10) * 10);
});

test('quote rejects an unknown truck type', () => {
  assert.throws(() => quote('unknown', 0, 0, 0, 1), /Unknown truck type/);
});
