import { collection, getDocs, getDoc, doc } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';
import { db } from './firebase-client.js';
import { getWeeklySchedule, getWeekdayLabel } from './congregacao-programacao.js';

const status = document.getElementById('notifications-status');
const list = document.getElementById('notifications-list');
const DAY_MS = 86400000;
const MONTHS = ['jan.', 'fev.', 'mar.', 'abr.', 'mai.', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function dateValue(value) {
  const parts = String(value || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(number => !Number.isInteger(number))) return null;
  const [year, month, day] = parts;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}
function dateLabel(value) {
  const date = dateValue(value);
  return date ? `${String(date.getDate()).padStart(2, '0')} ${MONTHS[date.getMonth()]} ${date.getFullYear()}` : 'Data não informada';
}
function todayStart() { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(); }
function placeFor(event, congregations) {
  const congregation = congregations.find(item => item.id === event?.congregacaoId);
  return String(congregation?.badge || congregation?.cidade || congregation?.nome || event?.local || '').trim();
}
function card({ icon, kind, text, details = [] }) {
  const detailMarkup = details.filter(Boolean).map(detail => `<span>${detail}</span>`).join('');
  return `<article class="notification-card"><div class="notification-card__icon"><i class="fas ${icon}" aria-hidden="true"></i></div><div class="notification-card__copy"><span class="notification-card__meta">${escapeHtml(kind)}</span><p class="notification-card__text">${escapeHtml(text)}</p>${detailMarkup ? `<div class="notification-card__details">${detailMarkup}</div>` : ''}</div></article>`;
}
function group(title, icon, cards) {
  if (!cards.length) return '';
  return `<section class="notifications-group" aria-labelledby="${title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}"><h2 class="notifications-group__title" id="${title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}"><i class="fas ${icon}" aria-hidden="true"></i>${escapeHtml(title)}</h2>${cards.join('')}</section>`;
}
function setStatus(message, error = false) {
  status.className = `notifications-status${error ? ' is-error' : ''}`;
  status.innerHTML = error ? `<i class="fas fa-circle-exclamation" aria-hidden="true"></i> ${escapeHtml(message)}` : message;
}

async function loadNotifications() {
  try {
    const [homeSnapshot, agendaSnapshot, congregationsSnapshot] = await Promise.all([
      getDoc(doc(db, 'site', 'home')),
      getDoc(doc(db, 'site', 'agenda')),
      getDocs(collection(db, 'congregacoes'))
    ]);
    const home = homeSnapshot.data() || {};
    const agenda = agendaSnapshot.data() || {};
    const congregations = congregationsSnapshot.docs.map(item => ({ id: item.id, ...item.data() }));
    if (home.tarjaAvisosAtiva === false) {
      setStatus('A tarja de avisos está desativada no momento.');
      list.innerHTML = '<div class="notifications-empty"><i class="fas fa-bell-slash" aria-hidden="true"></i><strong>Nenhum aviso disponível</strong><p>Volte mais tarde para conferir as atualizações da igreja.</p></div>';
      return;
    }

    const customCards = (Array.isArray(home.avisosTarjaPersonalizados) ? home.avisosTarjaPersonalizados : [])
      .map(text => String(text || '').trim()).filter(Boolean)
      .map(text => card({ icon: 'fa-bullhorn', kind: 'Aviso', text }));

    const agendaCards = (Array.isArray(agenda.eventos) ? agenda.eventos : [])
      .filter(event => event && event.ativo !== false)
      .map(event => {
        const start = dateValue(event.dataInicio || event.data);
        const end = dateValue(event.dataFim || event.dataInicio || event.data) || start;
        return { event, start, end };
      })
      .filter(({ start, end }) => start && end && end.getTime() >= todayStart())
      .sort((a, b) => a.start - b.start)
      .map(({ event, start, end }) => card({
        icon: 'fa-calendar-days', kind: 'Agenda', text: event.titulo || 'Evento da igreja',
        details: [`<i class="fas fa-calendar" aria-hidden="true"></i>${escapeHtml(start.getTime() === end.getTime() ? dateLabel(event.dataInicio || event.data) : `${dateLabel(event.dataInicio || event.data)} – ${dateLabel(event.dataFim)}`)}`, placeFor(event, congregations) ? `<i class="fas fa-location-dot" aria-hidden="true"></i>${escapeHtml(placeFor(event, congregations))}` : '']
      }));

    const scheduleCards = congregations.flatMap(congregation => {
      const place = congregation.badge || congregation.cidade || congregation.nome || 'Congregação';
      return getWeeklySchedule(congregation).items.map(item => card({
        icon: 'fa-clock', kind: 'Culto e reunião', text: item.nome,
        details: [`<i class="fas fa-calendar-day" aria-hidden="true"></i>${escapeHtml(getWeekdayLabel(item.diaSemana))}`, `<i class="fas fa-clock" aria-hidden="true"></i>${escapeHtml(item.hora)}`, `<i class="fas fa-location-dot" aria-hidden="true"></i>${escapeHtml(place)}`]
      }));
    });

    const markup = [group('Avisos', 'fa-bullhorn', customCards), group('Agenda', 'fa-calendar-days', agendaCards), group('Cultos e reuniões', 'fa-clock', scheduleCards)].join('');
    list.innerHTML = markup || '<div class="notifications-empty"><i class="fas fa-check-circle" aria-hidden="true"></i><strong>Nenhum aviso ativo</strong><p>No momento não há avisos publicados para exibir.</p></div>';
    setStatus(markup ? `${customCards.length + agendaCards.length + scheduleCards.length} item(ns) disponível(is).` : 'Tudo tranquilo por aqui.');
  } catch (error) {
    console.warn('Não foi possível carregar as notificações:', error);
    setStatus('Não foi possível carregar os avisos agora. Tente novamente em instantes.', true);
  }
}

loadNotifications();
