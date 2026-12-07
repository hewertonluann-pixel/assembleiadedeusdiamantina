import { doc, getDoc } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';
import { db } from './firebase-client.js';

const COMPONENT_URL = 'components/corpo-obreiros.html?v=3';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}

function safeImageUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, document.baseURI);
    if (url.protocol === 'data:') return /^data:image\//i.test(url.href) ? url.href : '';
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch (_) {
    return '';
  }
}

function activeCards(list) {
  return [...list.querySelectorAll('.corpo-obreiros__card')];
}

function clearActiveCards(list) {
  activeCards(list).forEach(card => card.classList.remove('is-active'));
}

function toggleCard(list, card) {
  const wasActive = card.classList.contains('is-active');
  clearActiveCards(list);
  if (!wasActive) card.classList.add('is-active');
}

const photoDialogState = { trigger: null, cards: [], index: -1 };

function cardHasPhoto(card) {
  return Boolean(card?.querySelector('.corpo-obreiros__photo img'));
}

function closePhotoDialog(restoreFocus = true) {
  const dialog = document.getElementById('obreiro-photo-dialog');
  if (!dialog) return;
  const image = document.getElementById('obreiro-photo-dialog-image');
  if (image) {
    image.removeAttribute('src');
    image.alt = '';
  }
  dialog.hidden = true;
  document.body.classList.remove('corpo-obreiros-dialog-open');
  const trigger = photoDialogState.trigger;
  photoDialogState.trigger = null;
  photoDialogState.cards = [];
  photoDialogState.index = -1;
  if (restoreFocus && trigger?.isConnected) trigger.focus();
}

function updatePhotoDialog(card) {
  const source = card?.querySelector('.corpo-obreiros__photo img');
  const dialog = document.getElementById('obreiro-photo-dialog');
  const image = document.getElementById('obreiro-photo-dialog-image');
  const title = document.getElementById('obreiro-photo-dialog-title');
  const role = document.getElementById('obreiro-photo-dialog-role');
  if (!source || !dialog || !image || !title || !role) return;

  const name = card.querySelector('.corpo-obreiros__info strong')?.textContent.trim() || 'Pastor';
  const details = card.querySelector('.corpo-obreiros__info span')?.textContent.trim() || 'Corpo de obreiros';
  image.src = source.currentSrc || source.src;
  image.alt = source.alt || `Foto de ${name}`;
  title.textContent = name;
  role.textContent = details;
  const hasNavigation = photoDialogState.cards.length > 1;
  dialog.querySelector('[data-obreiro-dialog-prev]')?.toggleAttribute('hidden', !hasNavigation);
  dialog.querySelector('[data-obreiro-dialog-next]')?.toggleAttribute('hidden', !hasNavigation);
}

function openPhotoDialog(card) {
  const dialog = document.getElementById('obreiro-photo-dialog');
  const close = dialog?.querySelector('[data-obreiro-dialog-close]');
  const list = card?.closest('.corpo-obreiros__rail') || document.getElementById('lideranca-list');
  if (!card || !dialog || !list) return;
  photoDialogState.cards = activeCards(list).filter(cardHasPhoto);
  photoDialogState.index = Math.max(0, photoDialogState.cards.indexOf(card));
  photoDialogState.trigger = card;
  updatePhotoDialog(photoDialogState.cards[photoDialogState.index]);
  dialog.hidden = false;
  document.body.classList.add('corpo-obreiros-dialog-open');
  close?.focus();
}

function navigatePhotoDialog(direction) {
  if (photoDialogState.cards.length < 2) return;
  photoDialogState.index = (photoDialogState.index + direction + photoDialogState.cards.length) % photoDialogState.cards.length;
  const card = photoDialogState.cards[photoDialogState.index];
  photoDialogState.trigger = card;
  updatePhotoDialog(card);
  document.querySelector(direction < 0 ? '[data-obreiro-dialog-prev]' : '[data-obreiro-dialog-next]')?.focus();
}

function initPhotoDialog() {
  const dialog = document.getElementById('obreiro-photo-dialog');
  const close = dialog?.querySelector('[data-obreiro-dialog-close]');
  if (!dialog || !close) return;
  close.addEventListener('click', () => closePhotoDialog());
  dialog.querySelector('[data-obreiro-dialog-prev]')?.addEventListener('click', () => navigatePhotoDialog(-1));
  dialog.querySelector('[data-obreiro-dialog-next]')?.addEventListener('click', () => navigatePhotoDialog(1));
  dialog.addEventListener('click', event => {
    if (event.target === dialog) closePhotoDialog();
  });
  document.addEventListener('keydown', event => {
    if (dialog.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closePhotoDialog();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      navigatePhotoDialog(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      navigatePhotoDialog(1);
    }
  });
}

function setScrollbarThumbImage(url) {
  const content = document.querySelector('[data-obreiro-scroll-thumb-content]');
  if (!content) return;
  const imageUrl = safeImageUrl(url);
  content.innerHTML = imageUrl
    ? `<img src="${escapeHtml(imageUrl)}" alt="" />`
    : '';
}

function initScrollbar(list) {
  const scrollbar = document.querySelector('[data-obreiro-scrollbar]');
  const track = scrollbar?.querySelector('[data-obreiro-scroll-track]');
  const fill = scrollbar?.querySelector('[data-obreiro-scroll-fill]');
  const thumb = scrollbar?.querySelector('[data-obreiro-scroll-thumb]');
  const hints = scrollbar?.querySelector('[data-obreiro-scroll-hints]');
  if (!scrollbar || !track || !fill || !thumb) return;

  let scrubSelectedCard = null;
  const clearScrubSelection = () => {
    scrubSelectedCard?.classList.remove('is-scrub-selected');
    scrubSelectedCard = null;
  };
  const updateScrubSelection = () => {
    if (!thumb.classList.contains('is-dragging')) { clearScrubSelection(); return; }
    const thumbRect = thumb.getBoundingClientRect();
    const railRect = list.getBoundingClientRect();
    if (!railRect.width || !railRect.height) { clearScrubSelection(); return; }
    const hit = document.elementFromPoint?.(thumbRect.left + thumbRect.width / 2, railRect.top + railRect.height / 2);
    const candidate = hit?.closest?.('.corpo-obreiros__card');
    const selected = candidate && list.contains(candidate) ? candidate : null;
    if (selected === scrubSelectedCard) return;
    scrubSelectedCard?.classList.remove('is-scrub-selected');
    scrubSelectedCard = selected;
    scrubSelectedCard?.classList.add('is-scrub-selected');
  };
  const maxScroll = () => Math.max(0, list.scrollWidth - list.clientWidth);
  const thumbRange = () => Math.max(0, track.clientWidth - thumb.offsetWidth);
  const scrollBehavior = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  let scrollingTimer;
  const showScrollFeedback = () => {
    scrollbar.classList.add('is-scrolling');
    window.clearTimeout(scrollingTimer);
    scrollingTimer = window.setTimeout(() => scrollbar.classList.remove('is-scrolling'), 180);
  };
  const sync = () => {
    const max = maxScroll();
    if (max <= 1) {
      scrollbar.hidden = true;
      thumb.setAttribute('aria-valuenow', '0');
      thumb.setAttribute('aria-valuetext', '0% da lista');
      updateScrubSelection();
      return;
    }
    scrollbar.hidden = false;
    const progress = max ? Math.min(1, Math.max(0, list.scrollLeft / max)) : 0;
    scrollbar.classList.toggle('is-at-start', progress <= .001);
    scrollbar.classList.toggle('is-at-end', progress >= .999);
    const position = progress * thumbRange();
    thumb.style.left = `${position}px`;
    fill.style.width = `${position + thumb.offsetWidth / 2}px`;
    if (hints) hints.style.left = `${position + thumb.offsetWidth / 2}px`;
    thumb.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
    thumb.setAttribute('aria-valuetext', `${Math.round(progress * 100)}% da lista`);
    updateScrubSelection();
  };
  const moveToClientX = (clientX, behavior = 'auto') => {
    const rect = track.getBoundingClientRect();
    const range = thumbRange();
    const x = clientX - rect.left - thumb.offsetWidth / 2;
    const progress = range ? Math.min(1, Math.max(0, x / range)) : 0;
    list.scrollTo({ left: progress * maxScroll(), behavior });
  };
  track.addEventListener('pointerdown', event => {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    scrollbar.classList.add('has-interacted');
    moveToClientX(event.clientX, scrollBehavior());
  });
  thumb.addEventListener('pointerdown', event => {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    thumb.setPointerCapture?.(event.pointerId);
    scrollbar.classList.add('has-interacted');
    thumb.classList.add('is-dragging');
    sync();
    const startX = event.clientX;
    const startProgress = maxScroll() ? list.scrollLeft / maxScroll() : 0;
    const range = thumbRange();
    const move = moveEvent => {
      const progress = range ? startProgress + (moveEvent.clientX - startX) / range : 0;
      list.scrollTo({ left: Math.min(1, Math.max(0, progress)) * maxScroll(), behavior: 'auto' });
      sync();
    };
    const stop = stopEvent => {
      if (thumb.hasPointerCapture?.(stopEvent.pointerId)) thumb.releasePointerCapture(stopEvent.pointerId);
      thumb.removeEventListener('pointermove', move);
      thumb.removeEventListener('pointerup', stop);
      thumb.removeEventListener('pointercancel', stop);
      thumb.classList.remove('is-dragging');
      clearScrubSelection();
    };
    thumb.addEventListener('pointermove', move);
    thumb.addEventListener('pointerup', stop);
    thumb.addEventListener('pointercancel', stop);
  });
  thumb.addEventListener('keydown', event => {
    const step = Math.max(80, list.clientWidth * .3);
    const behavior = scrollBehavior();
    if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) scrollbar.classList.add('has-interacted');
    if (event.key === 'ArrowRight') { list.scrollTo({ left: list.scrollLeft + step, behavior }); event.preventDefault(); }
    if (event.key === 'ArrowLeft') { list.scrollTo({ left: list.scrollLeft - step, behavior }); event.preventDefault(); }
    if (event.key === 'Home') { list.scrollTo({ left: 0, behavior }); event.preventDefault(); }
    if (event.key === 'End') { list.scrollTo({ left: maxScroll(), behavior }); event.preventDefault(); }
  });
  let dragging = false;
  let startX = 0;
  let startScroll = 0;
  list.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse' || event.target.closest('button')) return;
    dragging = true;
    startX = event.clientX;
    startScroll = list.scrollLeft;
    list.classList.add('is-dragging');
  });
  window.addEventListener('pointermove', event => {
    if (!dragging) return;
    const delta = event.clientX - startX;
    if (Math.abs(delta) > 4) list.dataset.dragged = 'true';
    list.scrollLeft = startScroll - delta;
  });
  window.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    list.classList.remove('is-dragging');
    if (list.dataset.dragged === 'true') window.setTimeout(() => { delete list.dataset.dragged; }, 0);
  });
  list.addEventListener('scroll', sync, { passive: true });
  list.addEventListener('scroll', () => {
    scrollbar.classList.add('has-interacted');
    showScrollFeedback();
  }, { passive: true });
  window.addEventListener('resize', sync);
  sync();
}

function initInteractions(list) {
  initPhotoDialog();
  list.addEventListener('click', event => {
    if (list.dataset.dragged === 'true') { delete list.dataset.dragged; return; }
    const card = event.target.closest('.corpo-obreiros__card');
    if (!card) return;
    if (card.classList.contains('is-active') && cardHasPhoto(card)) openPhotoDialog(card);
    else toggleCard(list, card);
  });

  list.addEventListener('keydown', event => {
    const card = event.target.closest('.corpo-obreiros__card');
    if (!card) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (card.classList.contains('is-active') && cardHasPhoto(card)) openPhotoDialog(card);
      else toggleCard(list, card);
    } else if (event.key === 'Escape') {
      clearActiveCards(list);
    }
  });

  document.addEventListener('click', event => {
    if (!event.target.closest('.corpo-obreiros__card')) clearActiveCards(list);
  });
}

function renderPresident(presidente) {
  const heroPresident = document.getElementById('hero-president');
  if (!heroPresident) return false;
  const p = presidente || {};
  const hasPresident = Boolean(p.nome || p.funcao || p.bio || p.fotoUrl);
  heroPresident.hidden = !hasPresident;
  if (!hasPresident) return false;

  const name = document.getElementById('hero-president-name');
  const role = document.getElementById('hero-president-role');
  const photo = document.getElementById('hero-president-photo');
  if (name) name.textContent = p.nome || '';
  if (role) role.textContent = p.funcao || '';
  if (photo) {
    const alt = p.alt || p.nome || 'Foto do pastor presidente';
    const photoUrl = safeImageUrl(p.fotoUrl);
    photo.innerHTML = photoUrl
      ? `<img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(alt)}" />`
      : '<i class="fas fa-user-tie" aria-hidden="true"></i><span>Foto do pastor presidente</span>';
  }
  return true;
}

function renderObreiros(list, obreiros) {
  list.innerHTML = obreiros.map(obreiro => {
    const nome = String(obreiro.nome || 'Pastor').trim();
    const details = [obreiro.funcao, obreiro.local].filter(Boolean).join(' · ');
    const detailsLabel = details || 'Corpo de obreiros';
    const alt = obreiro.alt || nome || 'Foto do pastor';
    const photoUrl = safeImageUrl(obreiro.fotoUrl);
    const photo = photoUrl
      ? `<img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(alt)}" loading="lazy" />`
      : '<div class="corpo-obreiros__placeholder"><span>Foto em breve</span></div>';
    return `<article class="corpo-obreiros__card" tabindex="0" aria-label="${escapeHtml([nome, detailsLabel].filter(Boolean).join(' — '))}">
      <div class="corpo-obreiros__photo">${photo}<div class="corpo-obreiros__info"><strong>${escapeHtml(nome)}</strong><span>${escapeHtml(detailsLabel)}</span></div></div>
    </article>`;
  }).join('');
}

async function loadCorpoObreiros() {
  const section = document.getElementById('lideranca');
  const mount = document.getElementById('lideranca-mount');
  if (!section || !mount) return;

  try {
    const [templateResponse, snapshot] = await Promise.all([
      fetch(COMPONENT_URL),
      getDoc(doc(db, 'site', 'lideranca'))
    ]);
    if (!templateResponse.ok) throw new Error(`Componente não carregado (${templateResponse.status})`);

    mount.innerHTML = await templateResponse.text();
    const team = document.getElementById('lideranca-team');
    const list = document.getElementById('lideranca-list');
    if (!team || !list) throw new Error('Estrutura do componente incompleta');

    const data = snapshot.data() || {};
    const presidente = data.presidente || {};
    const obreiros = Array.isArray(data.obreiros)
      ? data.obreiros.filter(item => item && (item.nome || item.funcao || item.fotoUrl))
      : [];
    const hasPresident = renderPresident(presidente);

    section.hidden = !obreiros.length;
    team.hidden = !obreiros.length;
    if (!obreiros.length) return;

    renderObreiros(list, obreiros);
    setScrollbarThumbImage(data.scrollThumbUrl);
    initScrollbar(list);
    initInteractions(list);
    if (hasPresident) section.dataset.hasPresident = 'true';
  } catch (error) {
    section.hidden = true;
    console.warn('loadCorpoObreiros:', error);
  }
}

loadCorpoObreiros();
