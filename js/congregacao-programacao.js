export const WEEKDAY_OPTIONS = Object.freeze([
  { key: 'segunda', label: 'Segunda-feira' },
  { key: 'terca', label: 'Terça-feira' },
  { key: 'quarta', label: 'Quarta-feira' },
  { key: 'quinta', label: 'Quinta-feira' },
  { key: 'sexta', label: 'Sexta-feira' },
  { key: 'sabado', label: 'Sábado' },
  { key: 'domingo', label: 'Domingo' }
]);

const WEEKDAY_ORDER = new Map(WEEKDAY_OPTIONS.map((day, index) => [day.key, index]));
const WEEKDAY_LABELS = new Map(WEEKDAY_OPTIONS.map(day => [day.key, day.label]));
const VALID_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function foldText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\u00a0/g, ' ');
}

function normalizeDay(value) {
  const folded = foldText(value).trim().replace(/-feira$|\s+feira$/, '');
  const aliases = {
    'segunda-feira': 'segunda', segunda: 'segunda',
    'terca-feira': 'terca', terca: 'terca',
    'quarta-feira': 'quarta', quarta: 'quarta',
    'quinta-feira': 'quinta', quinta: 'quinta',
    'sexta-feira': 'sexta', sexta: 'sexta',
    'sabado': 'sabado', 'domingo': 'domingo'
  };
  return aliases[folded] || '';
}

export function getWeekdayLabel(dayKey) {
  return WEEKDAY_LABELS.get(normalizeDay(dayKey)) || '';
}

export function normalizeWeeklySchedule(value) {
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
    WEEKDAY_ORDER.get(a.diaSemana) - WEEKDAY_ORDER.get(b.diaSemana) || a.hora.localeCompare(b.hora) || a.nome.localeCompare(b.nome, 'pt-BR')
  );
}

export function parseLegacySchedule(value) {
  const source = foldText(value).trim();
  if (!source) return { items: [], complete: false, issues: [] };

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

  const rows = [];
  const issues = [];
  const residue = source.split('');
  tokens.forEach(token => { for (let index = token.index; index < token.end; index++) residue[index] = ' '; });
  const allowedConnectors = new Set(['a', 'as', 'e', 'de', 'do', 'da', 'dos', 'das', 'h', 'hora', 'horas']);
  const unrecognized = (residue.join('').match(/[a-z0-9]+/g) || []).filter(word => !allowedConnectors.has(word));
  if (unrecognized.length) issues.push(`Trecho não reconhecido: ${unrecognized.join(' ')}.`);
  let days = [];
  let times = [];
  const flush = () => {
    if (!days.length && !times.length) return;
    if (!days.length) {
      issues.push('Há horário sem dia da semana associado.');
    } else if (!times.length) {
      issues.push(`Falta horário para: ${days.map(day => WEEKDAY_LABELS.get(day)).join(', ')}.`);
    } else {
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
    } else {
      if (!days.length) {
        issues.push(`O horário ${token.value} não está associado a um dia.`);
      } else {
        times.push(token.value);
      }
    }
  }
  flush();

  const items = normalizeWeeklySchedule(rows);
  return { items, complete: items.length > 0 && issues.length === 0, issues };
}

export function getWeeklySchedule(congregation) {
  if (Array.isArray(congregation?.programacaoSemanal)) {
    return { items: normalizeWeeklySchedule(congregation.programacaoSemanal), source: 'structured', issues: [] };
  }
  const parsed = parseLegacySchedule(congregation?.horario);
  if (parsed.complete) return { ...parsed, source: 'legacy-parsed' };
  return { items: [], source: 'legacy-raw', issues: parsed.issues };
}

export function formatWeeklySchedule(value) {
  return normalizeWeeklySchedule(value)
    .map(item => `${getWeekdayLabel(item.diaSemana)} - ${item.hora} - ${item.nome}`)
    .join(' · ');
}
