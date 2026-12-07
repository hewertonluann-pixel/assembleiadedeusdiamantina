const { createHash } = require('node:crypto');

const TIME_ZONE = 'America/Sao_Paulo';
const WEEKDAYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
const VALID_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const AGENDA_MONTHS = ['', 'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function foldText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u00a0/g, ' ')
    .toLowerCase();
}

function normalizeDay(value) {
  const folded = foldText(value).trim().replace(/-feira$|\s+feira$/, '');
  const aliases = {
    'segunda-feira': 'segunda', segunda: 'segunda',
    'terca-feira': 'terca', terca: 'terca',
    'quarta-feira': 'quarta', quarta: 'quarta',
    'quinta-feira': 'quinta', quinta: 'quinta',
    'sexta-feira': 'sexta', sexta: 'sexta',
    sabado: 'sabado', domingo: 'domingo'
  };
  return aliases[folded] || '';
}

function normalizeWeeklySchedule(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.map(item => {
    const diaSemana = normalizeDay(item?.diaSemana || item?.dia || '');
    const hora = String(item?.hora || '').trim();
    const nome = String(item?.nome || item?.atividade || '').trim() || 'Culto';
    return { diaSemana, hora, nome };
  }).filter(item => {
    if (!item.diaSemana || !VALID_TIME.test(item.hora)) return false;
    const key = `${item.diaSemana}|${item.hora}|${item.nome.toLocaleLowerCase('pt-BR')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) =>
    WEEKDAYS.indexOf(a.diaSemana) - WEEKDAYS.indexOf(b.diaSemana)
      || a.hora.localeCompare(b.hora)
      || a.nome.localeCompare(b.nome, 'pt-BR')
  );
}

function parseLegacySchedule(value) {
  const source = foldText(value).trim();
  if (!source) return { items: [], complete: false };

  const tokens = [];
  const dayPattern = /\b(segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:\s*-?\s*feira)?\b/g;
  const timePattern = /\b([01]?\d|2[0-3]):([0-5]\d)\s*(?:h)?\b|\b([01]?\d|2[0-3])\s*h(?:([0-5]\d))?\b/g;
  let match;
  while ((match = dayPattern.exec(source))) {
    tokens.push({ type: 'day', value: match[1], index: match.index, end: match.index + match[0].length });
  }
  while ((match = timePattern.exec(source))) {
    const hour = match[1] || match[3];
    const minute = match[2] || match[4] || '00';
    tokens.push({ type: 'time', value: `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`, index: match.index, end: match.index + match[0].length });
  }
  tokens.sort((a, b) => a.index - b.index);

  const residue = source.split('');
  tokens.forEach(token => {
    for (let index = token.index; index < token.end; index += 1) residue[index] = ' ';
  });
  const allowedConnectors = new Set(['a', 'as', 'e', 'de', 'do', 'da', 'dos', 'das', 'h', 'hora', 'horas']);
  const unrecognized = (residue.join('').match(/[a-z0-9]+/g) || []).filter(word => !allowedConnectors.has(word));
  let issues = unrecognized.length ? 1 : 0;
  const rows = [];
  let days = [];
  let times = [];
  const flush = () => {
    if (!days.length && !times.length) return;
    if (!days.length || !times.length) issues += 1;
    else {
      for (const diaSemana of days) {
        for (const hora of times) rows.push({ diaSemana, hora, nome: 'Culto' });
      }
    }
    days = [];
    times = [];
  };

  for (const token of tokens) {
    if (token.type === 'day') {
      if (days.length && times.length) flush();
      const day = normalizeDay(token.value);
      if (day && !days.includes(day)) days.push(day);
    } else if (!days.length) {
      issues += 1;
    } else {
      times.push(token.value);
    }
  }
  flush();
  const items = normalizeWeeklySchedule(rows);
  return { items, complete: items.length > 0 && issues === 0 };
}

function getWeeklySchedule(congregation) {
  if (Array.isArray(congregation?.programacaoSemanal)) {
    return normalizeWeeklySchedule(congregation.programacaoSemanal);
  }
  const parsed = parseLegacySchedule(congregation?.horario);
  return parsed.complete ? parsed.items : [];
}

function getLocalClock(now = new Date()) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(now)).filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  const year = Number(values.year);
  const month = Number(values.month);
  const day = Number(values.day);
  const hour = Number(values.hour);
  const minute = Number(values.minute);
  const weekdayMap = {
    Sunday: 'domingo', Monday: 'segunda', Tuesday: 'terca', Wednesday: 'quarta',
    Thursday: 'quinta', Friday: 'sexta', Saturday: 'sabado'
  };
  return {
    year,
    month,
    day,
    iso: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    weekday: weekdayMap[values.weekday] || '',
    minutes: hour * 60 + minute
  };
}

function parseAgendaDate(value) {
  const raw = String(value || '');
  const parts = raw.split('-').map(Number);
  if (parts.length !== 3 || parts.some(number => !Number.isInteger(number))) return null;
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (!year || !month || !day || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { iso: raw, year, month, day };
}

function dateDistance(parsed, today) {
  if (!parsed) return null;
  const target = Date.UTC(parsed.year, parsed.month - 1, parsed.day);
  const base = Date.UTC(today.year, today.month - 1, today.day);
  return Math.round((target - base) / 86400000);
}

function validTime(value) {
  const time = String(value || '').trim();
  return VALID_TIME.test(time) ? time : '';
}

function timeMinutes(value, fallback = 1439) {
  const time = validTime(value);
  if (!time) return fallback;
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

function dateAtOffset(today, offset) {
  return new Date(Date.UTC(today.year, today.month - 1, today.day + offset, 12));
}

function dateLabel(date, today) {
  const distance = dateDistance({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }, today);
  if (distance <= 0) return 'Hoje';
  if (distance === 1) return 'Amanhã';
  return date.toLocaleDateString('pt-BR', { timeZone: 'UTC', day: '2-digit', month: 'short' }).replace('.', '');
}

function compactPlace(value) {
  const parts = String(value || '').split(',').map(part => part.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
}

function congregationPlace(congregation) {
  const badge = String(congregation?.badge || '').trim();
  const city = String(congregation?.cidade || '').trim();
  if (badge && city && !badge.toLocaleLowerCase('pt-BR').includes(city.toLocaleLowerCase('pt-BR'))) return `${badge}, ${city}`;
  return badge || city || compactPlace(congregation?.endereco) || 'Congregação';
}

function eventPlace(event, congregationsById) {
  const id = String(event?.congregacaoId || '').trim();
  const congregation = congregationsById.get(id) || {};
  const badge = String(congregation.badge || event?.congregacaoBadge || '').trim();
  if (badge) return congregationPlace({ ...congregation, badge });
  if (congregation.cidade) return String(congregation.cidade).trim();
  const address = [congregation.endereco, congregation.cidade].map(value => String(value || '').trim()).filter(Boolean).join(', ');
  return compactPlace(address || event?.local);
}

function makeTickerItem(kind, identity, text, sortAt = 0) {
  const digest = createHash('sha256').update(`${kind}\n${identity}\n${text}`).digest('hex');
  return { kind, key: `${kind}:${digest}`, text, sortAt };
}

function agendaTickerItems(events, congregationsById, today, now) {
  const currentMinutes = today.minutes;
  return (Array.isArray(events) ? events : []).flatMap(event => {
    if (!event || event.ativo === false) return [];
    const start = parseAgendaDate(event.dataInicio || event.data);
    const end = parseAgendaDate(event.dataFim || event.dataInicio || event.data) || start;
    if (!start || !end) return [];
    const startDistance = dateDistance(start, today);
    const endDistance = dateDistance(end, today);
    if (endDistance < 0 || startDistance > 0) return [];
    const time = validTime(event.hora);
    const sameDayEvent = start.iso === end.iso;
    if (startDistance === 0 && sameDayEvent && time && timeMinutes(time) < currentMinutes) return [];
    const ongoing = startDistance < 0;
    const displayTime = ongoing ? '' : time;
    const title = String(event.titulo || 'Evento da igreja').trim();
    const activity = `${title}${displayTime ? ` às ${displayTime}` : ''}`;
    const place = eventPlace(event, congregationsById);
    const text = [ongoing ? 'Em andamento' : dateLabel(dateAtOffset(today, 0), today), activity, place].filter(Boolean).join(' · ');
    const identity = String(event.id || `${start.iso}|${end.iso}|${time}|${title}`);
    const sortAt = ongoing ? new Date(now).getTime() : Date.UTC(today.year, today.month - 1, today.day, 0, timeMinutes(displayTime));
    return [makeTickerItem('agenda', identity, text, sortAt)];
  }).sort((a, b) => a.sortAt - b.sortAt).slice(0, 8);
}

function sedeFallbackItems(home, today, congregationsHaveSedeSchedule) {
  if (congregationsHaveSedeSchedule) return [];
  const currentMinutes = today.minutes;
  const cultos = Array.isArray(home?.cultos) ? home.cultos : [];
  return cultos.flatMap(culto => {
    const rawLabel = String(culto?.label || '').trim();
    const foldedLabel = foldText(rawLabel);
    const dayMatch = foldedLabel.match(/\b(segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:\s*-?\s*feira)?\b/);
    const timeMatch = String(culto?.hora || '').match(/\b([01]?\d|2[0-3])(?::([0-5]\d)|h([0-5]\d)?)\b/i);
    if (!dayMatch || !timeMatch) return [];
    const hour = `${String(timeMatch[1]).padStart(2, '0')}:${timeMatch[2] || timeMatch[3] || '00'}`;
    const parsed = parseLegacySchedule(`${dayMatch[0]} ${hour}`);
    if (!parsed.complete) return [];
    const name = `${rawLabel.slice(0, dayMatch.index)} ${rawLabel.slice(dayMatch.index + dayMatch[0].length)}`.replace(/[\s\-–—:|]+/g, ' ').trim();
    const normalizedName = foldText(name);
    const activity = /^(culto|cultos|manha|tarde|noite)$/.test(normalizedName) ? 'Culto' : name || 'Culto';
    return parsed.items.filter(item => item.diaSemana === today.weekday && timeMinutes(item.hora) >= currentMinutes).map(item => {
      const date = dateAtOffset(today, 0);
      const text = `${dateLabel(date, today)} · ${activity} às ${item.hora} · Sede`;
      return makeTickerItem('schedule', `sede-fallback|${today.iso}|${item.diaSemana}|${item.hora}|${activity}`, text, Date.UTC(today.year, today.month - 1, today.day, 0, timeMinutes(item.hora)));
    });
  });
}

function scheduleTickerItems(home, congregations, today) {
  const schedules = congregations.map(congregation => ({ congregation, items: getWeeklySchedule(congregation) }));
  const sedeHasSchedule = schedules.some(({ congregation, items }) =>
    /\bsede\b/i.test(`${congregation.badge || ''} ${congregation.nome || ''}`) && items.length > 0
  );
  const recurring = [];
  schedules.forEach(({ congregation, items }) => {
    const place = congregationPlace(congregation);
    items.filter(item => item.diaSemana === today.weekday && timeMinutes(item.hora) >= today.minutes).forEach(item => {
      const date = dateAtOffset(today, 0);
      const text = `${dateLabel(date, today)} · ${item.nome} às ${item.hora} · ${place}`;
      recurring.push(makeTickerItem('schedule', `${congregation.id || ''}|${today.iso}|${item.diaSemana}|${item.hora}|${item.nome}`, text, Date.UTC(today.year, today.month - 1, today.day, 0, timeMinutes(item.hora))));
    });
  });
  recurring.push(...sedeFallbackItems(home, today, sedeHasSchedule));
  return recurring.sort((a, b) => a.sortAt - b.sortAt).slice(0, 8);
}

function buildActiveTickerItems({ home = {}, agendaEvents = [], congregations = [] } = {}, now = new Date()) {
  if (home?.tarjaAvisosAtiva === false) return [];
  const today = getLocalClock(now);
  const congregationsById = new Map(congregations.map(congregation => [String(congregation.id || ''), congregation]));
  const automatic = [
    ...(home?.tarjaMostrarAgenda !== false ? agendaTickerItems(agendaEvents, congregationsById, today, now) : []),
    ...(home?.tarjaMostrarCultos !== false ? scheduleTickerItems(home, congregations, today) : [])
  ].sort((a, b) => a.sortAt - b.sortAt);
  const custom = (Array.isArray(home?.avisosTarjaPersonalizados) ? home.avisosTarjaPersonalizados : [])
    .map(value => String(value || '').trim())
    .filter(Boolean)
    .slice(0, 12)
    .map(text => makeTickerItem('custom', text, text));
  const seen = new Set();
  return [...automatic, ...custom].filter(item => {
    if (seen.has(item.key)) return false;
    seen.add(item.key);
    return true;
  }).map(({ kind, key, text }) => ({ kind, key, text }));
}

function localDateKey(now = new Date()) {
  return getLocalClock(now).iso;
}

function buildNotificationBody(items) {
  const visible = items.slice(0, 3).map(item => String(item.text || '').slice(0, 220));
  if (items.length > visible.length) visible.push(`+ ${items.length - visible.length} outro(s) aviso(s)`);
  return visible.join('\n').slice(0, 1000);
}

module.exports = {
  TIME_ZONE,
  buildActiveTickerItems,
  buildNotificationBody,
  getLocalClock,
  localDateKey,
  normalizeWeeklySchedule,
  parseLegacySchedule
};
