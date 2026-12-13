import { collection, getDocs, getDoc, doc } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';
import { db } from './firebase-client.js';
import { getWeeklySchedule, getWeekdayLabel } from './congregacao-programacao.js';

const status = document.getElementById('notifications-status');
const list = document.getElementById('notifications-list');
const MONTHS = ['jan.', 'fev.', 'mar.', 'abr.', 'mai.', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];
const WEEKDAY_KEYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];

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
function todayStart() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}
function todayKey() { return WEEKDAY_KEYS[new Date().getDay()]; }
function dateLabel(value) {
  const date = dateValue(value);
  return date ? `${String(date.getDate()).padStart(2, '0')} ${MONTHS[date.getMonth()]} ${date.getFullYear()}` : 'Data não informada';
}
function timeLabel(value) { return String(value || '').trim(); }
function congregationFor(event, congregations) {
  return congregations.find(item => item.id === event?.congregacaoId) || null;
}
function congregationName(congregation, fallback = '') {
  return String(congregation?.badge || congregation?.nome || fallback || 'Congregação').trim();
}
function congregationAddress(congregation) {
  return [congregation?.endereco, congregation?.cidade].map(value => String(value || '').trim()).filter(Boolean).join(' · ');
}
function eventCongregationLabel(event, congregation) {
  return congregationName(congregation, event?.congregacaoBadge || event?.congregacaoNome || '');
}
function eventAddress(event, congregation) {
  const saved = String(event?.local || '').trim();
  const base = congregationAddress(congregation);
  if (saved && (!base || event?.localPersonalizado === true || saved !== base)) return saved;
  return base || saved;
}
function card({ icon, kind, text, details = [], today = false, state = '' }) {
  const detailMarkup = details.filter(Boolean).map(detail => detail.includes('notification-card__congregation') ? detail : `<span>${detail}</span>`).join('');
  const stateLabel = state === 'upcoming' ? '<span class="notification-card__state notification-card__state--upcoming">Ainda vai acontecer</span>' : state === 'past' ? '<span class="notification-card__state notification-card__state--past">Já aconteceu</span>' : '';
  return `<article class="notification-card${today ? ' notification-card--today' : ''}${state ? ` notification-card--${state}` : ''}"><div class="notification-card__icon"><i class="fas ${icon}" aria-hidden="true"></i></div><div class="notification-card__copy"><div class="notification-card__meta-row"><span class="notification-card__meta">${escapeHtml(kind)}</span>${today ? '<span class="notification-card__today-badge">Hoje</span>' : stateLabel}</div><p class="notification-card__text">${escapeHtml(text)}</p>${detailMarkup ? `<div class="notification-card__details">${detailMarkup}</div>` : ''}</div></article>`;
}
function group(id, title, icon, cards, extraClass = '') {
  if (!cards.length) return '';
  return `<section class="notifications-group ${extraClass}" aria-labelledby="${id}-title"><h2 class="notifications-group__title" id="${id}-title"><i class="fas ${icon}" aria-hidden="true"></i>${escapeHtml(title)}</h2>${cards.join('')}</section>`;
}
function setStatus(message, error = false) {
  status.className = `notifications-status${error ? ' is-error' : ''}`;
  status.innerHTML = error ? `<i class="fas fa-circle-exclamation" aria-hidden="true"></i> ${escapeHtml(message)}` : message;
}
function renderToggleableOtherItems(markup, count) {
  if (!markup) return '';
  return `<div class="notifications-others" data-notifications-others hidden>${markup}</div><button class="notifications-more" id="notifications-more" type="button" aria-expanded="false"><i class="fas fa-chevron-down" aria-hidden="true"></i><span>Ver próximos e já realizados (${count})</span></button>`;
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

    const agendaItems = (Array.isArray(agenda.eventos) ? agenda.eventos : [])
      .filter(event => event && event.ativo !== false)
      .map(event => {
        const start = dateValue(event.dataInicio || event.data);
        const end = dateValue(event.dataFim || event.dataInicio || event.data) || start;
        return { event, start, end };
      })
      .filter(({ start, end }) => start && end)
      .sort((a, b) => a.start - b.start);

    const todayAgendaCards = agendaItems.filter(({ start, end }) => start.getTime() <= todayStart() && end.getTime() >= todayStart()).map(({ event, start, end }) => {
      const congregation = congregationFor(event, congregations);
      const name = eventCongregationLabel(event, congregation);
      const address = eventAddress(event, congregation);
      const dateText = start.getTime() === end.getTime() ? dateLabel(event.dataInicio || event.data) : `${dateLabel(event.dataInicio || event.data)} – ${dateLabel(event.dataFim)}`;
      return card({ icon: 'fa-calendar-day', kind: 'Evento de hoje', text: event.titulo || 'Evento da igreja', today: true, details: [
        `<i class="fas fa-calendar" aria-hidden="true"></i>${escapeHtml(dateText)}`,
        timeLabel(event.hora) ? `<i class="fas fa-clock" aria-hidden="true"></i>${escapeHtml(timeLabel(event.hora))}` : '',
        `<span class="notification-card__congregation"><i class="fas fa-church" aria-hidden="true"></i><strong>Congregação: ${escapeHtml(name)}</strong></span>`,
        address ? `<i class="fas fa-location-dot" aria-hidden="true"></i>${escapeHtml(address)}` : ''
      ] });
    });
    const otherAgendaCards = agendaItems.filter(({ start, end }) => !(start.getTime() <= todayStart() && end.getTime() >= todayStart())).map(({ event, start, end }) => {
      const congregation = congregationFor(event, congregations);
      const name = eventCongregationLabel(event, congregation);
      const address = eventAddress(event, congregation);
      const dateText = start.getTime() === end.getTime() ? dateLabel(event.dataInicio || event.data) : `${dateLabel(event.dataInicio || event.data)} – ${dateLabel(event.dataFim)}`;
      const state = end.getTime() < todayStart() ? 'past' : 'upcoming';
      return { state, markup: card({ icon: 'fa-calendar-days', kind: state === 'past' ? 'Evento realizado' : 'Próximo evento', text: event.titulo || 'Evento da igreja', state, details: [
        `<i class="fas fa-calendar" aria-hidden="true"></i>${escapeHtml(dateText)}`,
        timeLabel(event.hora) ? `<i class="fas fa-clock" aria-hidden="true"></i>${escapeHtml(timeLabel(event.hora))}` : '',
        `<span class="notification-card__congregation"><i class="fas fa-church" aria-hidden="true"></i><strong>Congregação: ${escapeHtml(name)}</strong></span>`,
        address ? `<i class="fas fa-location-dot" aria-hidden="true"></i>${escapeHtml(address)}` : ''
      ] }) };
    });
    const upcomingAgendaCards = otherAgendaCards.filter(item => item.state === 'upcoming').map(item => item.markup);
    const pastAgendaCards = otherAgendaCards.filter(item => item.state === 'past').map(item => item.markup);

    const scheduleItems = congregations.flatMap(congregation => {
      const name = congregationName(congregation);
      const address = congregationAddress(congregation);
      return getWeeklySchedule(congregation).items.map(item => ({ item, name, address }));
    });
    const makeScheduleCard = ({ item, name, address }, today = false) => card({
      icon: today ? 'fa-calendar-day' : 'fa-clock', kind: today ? 'Culto hoje' : 'Culto e reunião', text: item.nome, today,
      details: [
        `<i class="fas fa-calendar-day" aria-hidden="true"></i>${escapeHtml(getWeekdayLabel(item.diaSemana))}`,
        `<i class="fas fa-clock" aria-hidden="true"></i>${escapeHtml(item.hora)}`,
        `<span class="notification-card__congregation"><i class="fas fa-church" aria-hidden="true"></i><strong>Congregação: ${escapeHtml(name)}</strong></span>`,
        address ? `<i class="fas fa-location-dot" aria-hidden="true"></i>${escapeHtml(address)}` : ''
      ]
    });
    const todayScheduleCards = scheduleItems.filter(({ item }) => item.diaSemana === todayKey()).map(item => makeScheduleCard(item, true));
    const otherScheduleCards = scheduleItems.filter(({ item }) => item.diaSemana !== todayKey()).map(item => makeScheduleCard(item));

    const todayMarkup = [group('today-events', 'Acontecem hoje', 'fa-star', [...todayAgendaCards, ...todayScheduleCards], 'notifications-group--today')].join('');
    const generalMarkup = group('general-notices', 'Avisos', 'fa-bullhorn', customCards);
    const otherMarkup = [group('upcoming-events', 'Ainda vão acontecer', 'fa-calendar-check', upcomingAgendaCards, 'notifications-group--upcoming'), group('upcoming-schedules', 'Próximos cultos e reuniões', 'fa-clock', otherScheduleCards), group('past-events', 'Já aconteceram', 'fa-clock-rotate-left', pastAgendaCards, 'notifications-group--past')].join('');
    const total = customCards.length + agendaItems.length + scheduleItems.length;
    list.innerHTML = `${todayMarkup || '<div class="notifications-no-today"><i class="fas fa-calendar-check" aria-hidden="true"></i><strong>Nenhum evento ou culto programado para hoje.</strong><span>Confira os demais avisos abaixo.</span></div>'}${generalMarkup}${renderToggleableOtherItems(otherMarkup, otherAgendaCards.length + otherScheduleCards.length)}`;
    setStatus(`${total} item(ns) disponível(is).`);

    document.getElementById('notifications-more')?.addEventListener('click', event => {
      const button = event.currentTarget;
      const others = document.querySelector('[data-notifications-others]');
      const expanded = button.getAttribute('aria-expanded') === 'true';
      button.setAttribute('aria-expanded', String(!expanded));
      others.hidden = expanded;
      button.querySelector('span').textContent = expanded ? `Ver próximos e já realizados (${otherAgendaCards.length + otherScheduleCards.length})` : 'Ocultar próximos e já realizados';
      button.querySelector('i').classList.toggle('fa-chevron-down', expanded);
      button.querySelector('i').classList.toggle('fa-chevron-up', !expanded);
    });
  } catch (error) {
    console.warn('Não foi possível carregar as notificações:', error);
    setStatus('Não foi possível carregar os avisos agora. Tente novamente em instantes.', true);
  }
}

loadNotifications();
