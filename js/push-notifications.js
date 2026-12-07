import { getMessaging, getToken, deleteToken, isSupported, onMessage } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging.js';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';
import { app, db } from './firebase-client.js';

// Chave pública gerada em Firebase Console > Configurações do projeto > Cloud Messaging.
// Sem a chave, o controle fica oculto e nenhum token é solicitado.
const VAPID_PUBLIC_KEY = 'BCwlhpabf0k4snwXymOHOry8ZjVGdnrblayMVEJm7f734LO7qnRfrrLKVe10vgsLKN48cAzLcCB-klP96k34hDs';
const ENABLED_KEY = 'ad-diamantina-push-enabled';
const SUBSCRIPTION_ID_KEY = 'ad-diamantina-push-subscription-id';
const button = document.getElementById('info-ticker-notifications');
const status = document.getElementById('push-notification-status');
let messaging = null;
let operationInProgress = false;

function setStatus(message) {
  if (status) status.textContent = message;
  if (button) button.title = message;
}

function setButtonState(enabled) {
  if (!button) return;
  button.setAttribute('aria-pressed', String(enabled));
  button.setAttribute('aria-label', enabled ? 'Desativar notificações de avisos' : 'Ativar notificações de avisos');
  button.title = enabled ? 'Desativar avisos neste dispositivo' : 'Receber avisos neste dispositivo';
  button.innerHTML = `<i class="fas ${enabled ? 'fa-bell' : 'fa-bell'}" aria-hidden="true"></i>`;
}

function setBusy(busy) {
  operationInProgress = busy;
  if (!button) return;
  button.disabled = busy;
  button.setAttribute('aria-busy', String(busy));
}

function isEnabledLocally() {
  return localStorage.getItem(ENABLED_KEY) === 'true';
}

async function getMessagingClient() {
  if (!messaging) messaging = getMessaging(app);
  return messaging;
}

async function subscriptionIdForToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function saveSubscription(token) {
  const newId = await subscriptionIdForToken(token);
  const previousId = localStorage.getItem(SUBSCRIPTION_ID_KEY);
  if (previousId && previousId !== newId) {
    await deleteDoc(doc(db, 'pushSubscriptions', previousId));
  }
  await setDoc(doc(db, 'pushSubscriptions', newId), {
    token,
    active: true,
    updatedAt: serverTimestamp()
  }, { merge: true });
  localStorage.setItem(SUBSCRIPTION_ID_KEY, newId);
  localStorage.setItem(ENABLED_KEY, 'true');
  setButtonState(true);
}

async function obtainCurrentToken() {
  const serviceWorkerRegistration = await navigator.serviceWorker.ready;
  const token = await getToken(await getMessagingClient(), {
    vapidKey: VAPID_PUBLIC_KEY,
    serviceWorkerRegistration
  });
  if (!token) throw new Error('O navegador não retornou um token para notificações.');
  return token;
}

async function subscribeFromClick() {
  setBusy(true);
  try {
    let permission = Notification.permission;
    if (permission !== 'granted') {
      // A permissão é solicitada apenas como resposta ao clique explícito do usuário.
      permission = await Notification.requestPermission();
    }
    if (permission !== 'granted') {
      if (permission === 'denied') {
        setStatus('As notificações estão bloqueadas nas configurações do navegador.');
      } else {
        setStatus('A permissão para notificações não foi concedida.');
      }
      return;
    }

    const token = await obtainCurrentToken();
    await saveSubscription(token);
    setStatus('Avisos ativados neste dispositivo.');
  } catch (error) {
    console.warn('Não foi possível ativar as notificações:', error);
    setStatus('Não foi possível ativar agora. Verifique a conexão e tente novamente.');
  } finally {
    setBusy(false);
  }
}

async function unsubscribeFromDevice() {
  setBusy(true);
  try {
    const subscriptionId = localStorage.getItem(SUBSCRIPTION_ID_KEY);
    if (subscriptionId) await deleteDoc(doc(db, 'pushSubscriptions', subscriptionId));
    try {
      await deleteToken(await getMessagingClient());
    } catch (error) {
      // O registro no Firestore já foi removido, então novas mensagens não serão enviadas.
      console.warn('O token local não pôde ser removido do FCM:', error);
    }
    localStorage.removeItem(SUBSCRIPTION_ID_KEY);
    localStorage.removeItem(ENABLED_KEY);
    setButtonState(false);
    setStatus('Avisos desativados neste dispositivo.');
  } catch (error) {
    console.warn('Não foi possível cancelar as notificações:', error);
    setStatus('Não foi possível cancelar agora. Verifique a conexão e tente novamente.');
  } finally {
    setBusy(false);
  }
}

async function initializePushNotifications() {
  if (!button || !status) return;
  if (!VAPID_PUBLIC_KEY || !('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return;

  try {
    if (!await isSupported()) return;
    button.hidden = false;
    setButtonState(isEnabledLocally() && Notification.permission === 'granted');

    const messagingClient = await getMessagingClient();
    onMessage(messagingClient, async payload => {
      const data = payload?.data || {};
      if (!data.title || !data.body) return;
      try {
        const registration = await navigator.serviceWorker.ready;
        await registration.showNotification(String(data.title), {
          body: String(data.body),
          icon: '/pwa-icon-192.png',
          badge: '/icons/icon-192.png',
          tag: String(data.tag || 'avisos-igreja'),
          renotify: false,
          data: { url: String(data.url || '/index.html#info-ticker') }
        });
      } catch (error) {
        console.warn('Não foi possível exibir a notificação em primeiro plano:', error);
      }
    });

    if (isEnabledLocally() && Notification.permission === 'granted') {
      try {
        await saveSubscription(await obtainCurrentToken());
      } catch (error) {
        console.warn('Não foi possível atualizar o token push neste acesso:', error);
      }
    }
  } catch (error) {
    console.warn('O navegador não oferece suporte disponível ao FCM Web:', error);
    button.hidden = true;
  }
}

button?.addEventListener('click', () => {
  if (operationInProgress) return;
  if (isEnabledLocally() && Notification.permission === 'granted') {
    unsubscribeFromDevice();
  } else {
    subscribeFromClick();
  }
});

initializePushNotifications();
