const crypto = require('crypto');
const db = require('./db');
const webPush = require('web-push');

let vapidConfigured = false;

function configureWebPush() {
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
    throw new Error('Web Push is not configured. Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY.');
  }
  if (!vapidConfigured) {
    webPush.setVapidDetails(
      process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
      process.env.VAPID_PUBLIC_KEY,
      process.env.VAPID_PRIVATE_KEY,
    );
    vapidConfigured = true;
  }
}

function subscriptionKey(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function webPushEnabled() {
  return !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

function validWebSubscription(subscription) {
  if (!subscription || typeof subscription.endpoint !== 'string' ||
    !subscription.keys || typeof subscription.keys.p256dh !== 'string' || typeof subscription.keys.auth !== 'string') {
    return false;
  }
  try {
    const endpoint = new URL(subscription.endpoint);
    const hostname = endpoint.hostname.toLowerCase();
    const trustedHost = hostname === 'fcm.googleapis.com' ||
      ['push.services.mozilla.com', 'push.apple.com', 'notify.windows.com']
        .some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`));
    return endpoint.protocol === 'https:' && !endpoint.username && !endpoint.password &&
      (!endpoint.port || endpoint.port === '443') && trustedHost;
  } catch {
    return false;
  }
}

async function removeSubscription(row) {
  await db.prepare('DELETE FROM push_subscriptions WHERE id=?').run(row.id);
}

async function sendWeb(row, payload) {
  try {
    configureWebPush();
    await webPush.sendNotification(JSON.parse(row.subscription_json), JSON.stringify({
      title: payload.title,
      body: payload.body,
      data: { url: payload.url || '/' },
    }));
  } catch (error) {
    if (error.statusCode === 404 || error.statusCode === 410) {
      await removeSubscription(row);
      return;
    }
    console.error('Web Push delivery failed:', error.statusCode || error.code || error.name || 'unknown error');
  }
}

async function sendExpo(row, payload) {
  try {
    const subscription = JSON.parse(row.subscription_json);
    const headers = { 'Content-Type': 'application/json' };
    if (process.env.EXPO_ACCESS_TOKEN) headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        to: subscription.token,
        title: payload.title,
        body: payload.body,
        sound: 'default',
        data: { url: payload.url || '/' },
      }),
    });
    if (!response.ok) {
      console.error('Expo Push delivery failed with HTTP status', response.status);
      return;
    }
    const result = await response.json();
    if (!result || !result.data) {
      console.error('Expo Push delivery returned an invalid response.');
      return;
    }
    const tickets = Array.isArray(result.data) ? result.data : [result.data];
    for (const ticket of tickets) {
      if (!ticket || ticket.status !== 'error') continue;
      if (ticket.details && ticket.details.error === 'DeviceNotRegistered') await removeSubscription(row);
      else console.error('Expo Push delivery failed:', ticket.details && ticket.details.error || ticket.message || 'unknown error');
    }
  } catch (error) {
    console.error('Expo Push delivery failed:', error.message);
  }
}

async function sendPush(userId, payload) {
  const subscriptions = await db.prepare('SELECT * FROM push_subscriptions WHERE user_id=?').all(userId);
  await Promise.all(subscriptions.map((row) =>
    row.platform === 'web' ? sendWeb(row, payload) : sendExpo(row, payload)));
}

module.exports = { sendPush, subscriptionKey, webPushEnabled, validWebSubscription };
