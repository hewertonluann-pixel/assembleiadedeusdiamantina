const { createHash } = require('node:crypto');
const { initializeApp } = require('firebase-admin/app');
const { FieldValue, Timestamp, getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { logger } = require('firebase-functions');
const { setGlobalOptions } = require('firebase-functions/v2');
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { buildActiveTickerItems, buildNotificationBody, localDateKey, TIME_ZONE } = require('./ticker');

initializeApp();
setGlobalOptions({ maxInstances: 5 });

const db = getFirestore();
const DELIVERY_RETENTION_DAYS = 45;
const INVALID_TOKEN_CODES = new Set([
  'messaging/invalid-registration-token',
  'messaging/registration-token-not-registered'
]);
const RETRYABLE_SEND_CODES = new Set([
  'messaging/internal-error',
  'messaging/server-unavailable',
  'messaging/unknown-error',
  'messaging/message-rate-exceeded'
]);

function deliveryDocumentId(subscriptionId, dateKey, itemKey) {
  return createHash('sha256').update(`${subscriptionId}\n${dateKey}\n${itemKey}`).digest('hex');
}

function notificationTag(dateKey) {
  return `avisos-${dateKey}`;
}

async function claimDelivery(subscriptionId, dateKey, item) {
  const id = deliveryDocumentId(subscriptionId, dateKey, item.key);
  const reference = db.collection('pushDeliveries').doc(id);
  const claim = await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(reference);
    const now = Date.now();
    if (snapshot.exists) {
      const previous = snapshot.data();
      if (previous.status === 'sent' || previous.status === 'skipped') return null;
      const leaseUntil = previous.leaseUntil?.toMillis?.() || 0;
      if (previous.status === 'sending' && leaseUntil > now) return null;
      transaction.update(reference, {
        status: 'sending',
        leaseUntil: Timestamp.fromMillis(now + 5 * 60 * 1000),
        updatedAt: FieldValue.serverTimestamp(),
        errorCode: FieldValue.delete()
      });
    } else {
      transaction.create(reference, {
        subscriptionId,
        dateKey,
        itemKey: item.key,
        status: 'sending',
        leaseUntil: Timestamp.fromMillis(now + 5 * 60 * 1000),
        expiresAt: Timestamp.fromMillis(now + DELIVERY_RETENTION_DAYS * 86400000),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
    }
    return { id, reference };
  });
  return claim;
}

async function finishDeliveries(claims, status, details = {}) {
  if (!claims.length) return;
  const batch = db.batch();
  const safeErrorCode = String(details.errorCode || '').slice(0, 120);
  claims.forEach(claim => {
    batch.set(claim.reference, {
      status,
      updatedAt: FieldValue.serverTimestamp(),
      leaseUntil: FieldValue.delete(),
      ...(status === 'sent' ? { sentAt: FieldValue.serverTimestamp() } : {}),
      ...(safeErrorCode ? { errorCode: safeErrorCode } : {})
    }, { merge: true });
  });
  await batch.commit();
}

function sleep(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

async function sendWithSmallRetry(message) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await getMessaging().send(message);
    } catch (error) {
      const code = String(error?.code || '');
      if (!RETRYABLE_SEND_CODES.has(code) || attempt === 2) throw error;
      await sleep(350 * (attempt + 1));
    }
  }
  throw new Error('FCM send exhausted without a result');
}

async function sendPendingItems(subscriptionId, subscription, items, dateKey) {
  const token = String(subscription?.token || '');
  if (subscription?.active !== true || token.length < 100 || token.length > 4096) return false;

  const claims = [];
  for (const item of items) {
    const claim = await claimDelivery(subscriptionId, dateKey, item);
    if (claim) claims.push(claim);
  }
  if (!claims.length) return false;

  const claimedIds = new Set(claims.map(claim => claim.id));
  const claimedItems = items.filter(item => claimedIds.has(deliveryDocumentId(subscriptionId, dateKey, item.key)));
  const body = buildNotificationBody(claimedItems);
  if (!body) {
    await finishDeliveries(claims, 'skipped');
    return false;
  }

  const message = {
    token,
    data: {
      title: 'Avisos da igreja',
      body,
      url: '/index.html#info-ticker',
      tag: notificationTag(dateKey)
    },
    webpush: {
      headers: { TTL: '86400', Urgency: 'normal' }
    }
  };

  try {
    await sendWithSmallRetry(message);
    await finishDeliveries(claims, 'sent');
    return true;
  } catch (error) {
    const errorCode = String(error?.code || error?.name || 'send-failed');
    await finishDeliveries(claims, 'failed', { errorCode });
    if (INVALID_TOKEN_CODES.has(errorCode)) {
      await db.collection('pushSubscriptions').doc(subscriptionId).delete().catch(() => {});
    }
    logger.warn('FCM notification could not be sent', { errorCode, deliveryCount: claims.length });
    return false;
  }
}

async function loadActiveTickerItems(now = new Date()) {
  const [homeSnapshot, agendaSnapshot, congregationSnapshot] = await Promise.all([
    db.doc('site/home').get(),
    db.doc('site/agenda').get(),
    db.collection('congregacoes').get()
  ]);
  const home = homeSnapshot.data() || {};
  const agendaEvents = agendaSnapshot.data()?.eventos || [];
  const congregations = congregationSnapshot.docs.map(document => ({ id: document.id, ...document.data() }));
  return { dateKey: localDateKey(now), items: buildActiveTickerItems({ home, agendaEvents, congregations }, now) };
}

async function dispatchToSubscription(subscriptionId, subscription, activeItems, dateKey) {
  if (!subscription || subscription.active !== true) return false;
  return sendPendingItems(subscriptionId, subscription, activeItems, dateKey);
}

async function dispatchToAllSubscriptions() {
  const { dateKey, items } = await loadActiveTickerItems();
  if (!items.length) return { itemCount: 0, subscriptionCount: 0, sentCount: 0 };

  const subscriptions = await db.collection('pushSubscriptions').where('active', '==', true).get();
  let sentCount = 0;
  const documents = subscriptions.docs;
  for (let offset = 0; offset < documents.length; offset += 20) {
    const chunk = documents.slice(offset, offset + 20);
    const results = await Promise.all(chunk.map(document =>
      dispatchToSubscription(document.id, document.data(), items, dateKey)
    ));
    sentCount += results.filter(Boolean).length;
  }

  logger.info('Ticker notification dispatch finished', {
    itemCount: items.length,
    subscriptionCount: documents.length,
    sentCount
  });
  return { itemCount: items.length, subscriptionCount: documents.length, sentCount };
}

async function dispatchToOneSubscription(subscriptionId) {
  const [subscriptionSnapshot, activeTicker] = await Promise.all([
    db.collection('pushSubscriptions').doc(subscriptionId).get(),
    loadActiveTickerItems()
  ]);
  if (!subscriptionSnapshot.exists || !activeTicker.items.length) return false;
  return dispatchToSubscription(subscriptionId, subscriptionSnapshot.data(), activeTicker.items, activeTicker.dateKey);
}

async function removeExpiredDeliveries() {
  const cutoff = Timestamp.now();
  let deleted = 0;
  for (let page = 0; page < 10; page += 1) {
    const expired = await db.collection('pushDeliveries')
      .where('expiresAt', '<=', cutoff)
      .limit(500)
      .get();
    if (expired.empty) break;
    const batch = db.batch();
    expired.docs.forEach(document => batch.delete(document.ref));
    await batch.commit();
    deleted += expired.size;
    if (expired.size < 500) break;
  }
  if (deleted) logger.info('Expired push delivery records removed', { deleted });
  return deleted;
}

exports.homeTickerChanged = onDocumentWritten('site/home', async () => {
  await dispatchToAllSubscriptions();
});

exports.agendaTickerChanged = onDocumentWritten('site/agenda', async () => {
  await dispatchToAllSubscriptions();
});

exports.congregationTickerChanged = onDocumentWritten('congregacoes/{congregationId}', async () => {
  await dispatchToAllSubscriptions();
});

exports.pushSubscriptionChanged = onDocumentWritten('pushSubscriptions/{subscriptionId}', async event => {
  const subscriptionId = event.params.subscriptionId;
  if (!event.data?.after?.exists) return;
  const subscription = event.data.after.data();
  if (subscription?.active !== true) return;
  const { dateKey, items } = await loadActiveTickerItems();
  if (!items.length) return;
  await dispatchToSubscription(subscriptionId, subscription, items, dateKey);
});

exports.dailyTickerPush = onSchedule({
  schedule: '5 0 * * *',
  timeZone: TIME_ZONE
}, async () => {
  await dispatchToAllSubscriptions();
  await removeExpiredDeliveries();
});
