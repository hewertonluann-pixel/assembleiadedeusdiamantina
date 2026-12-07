const test = require('node:test');
const assert = require('node:assert/strict');
const { buildActiveTickerItems, localDateKey, normalizeWeeklySchedule, parseLegacySchedule } = require('../ticker');

const MONDAY_EVENING = new Date('2026-12-07T18:00:00-03:00');

test('uses the configured São Paulo calendar date', () => {
  assert.equal(localDateKey(MONDAY_EVENING), '2026-12-07');
});

test('a disabled ticker produces no notifications, even when custom text exists', () => {
  const items = buildActiveTickerItems({
    home: { tarjaAvisosAtiva: false, avisosTarjaPersonalizados: ['Aviso urgente'] },
    agendaEvents: [{ id: 'event-1', dataInicio: '2026-12-07', titulo: 'Evento hoje' }]
  }, MONDAY_EVENING);
  assert.deepEqual(items, []);
});

test('respects the agenda toggle and deduplicates repeated custom notices', () => {
  const items = buildActiveTickerItems({
    home: {
      tarjaMostrarAgenda: false,
      avisosTarjaPersonalizados: ['Reunião hoje', 'Reunião hoje', '']
    },
    agendaEvents: [{ id: 'event-1', dataInicio: '2026-12-07', titulo: 'Evento hoje' }]
  }, MONDAY_EVENING);
  assert.deepEqual(items.map(item => item.text), ['Reunião hoje']);
  assert.equal(items[0].kind, 'custom');
});

test('includes only active agenda events for today, including multi-day events in progress', () => {
  const items = buildActiveTickerItems({
    home: { tarjaMostrarCultos: false, tarjaMostrarAgenda: true },
    agendaEvents: [
      { id: 'today', dataInicio: '2026-12-07', dataFim: '2026-12-07', hora: '20:00', titulo: 'Culto especial' },
      { id: 'tomorrow', dataInicio: '2026-12-08', titulo: 'Amanhã' },
      { id: 'past-time', dataInicio: '2026-12-07', dataFim: '2026-12-07', hora: '17:00', titulo: 'Já encerrado' },
      { id: 'ongoing', dataInicio: '2026-12-06', dataFim: '2026-12-07', hora: '10:00', titulo: 'Congresso' },
      { id: 'inactive', dataInicio: '2026-12-07', titulo: 'Rascunho', ativo: false }
    ]
  }, MONDAY_EVENING);
  assert.equal(items.length, 2);
  assert.ok(items.some(item => item.text.includes('Culto especial às 20:00')));
  assert.ok(items.some(item => item.text.startsWith('Em andamento · Congresso')));
});

test('includes only upcoming weekly services for the current weekday', () => {
  const items = buildActiveTickerItems({
    home: { tarjaMostrarAgenda: false },
    congregations: [{
      id: 'sede',
      badge: 'Sede',
      cidade: 'Diamantina',
      programacaoSemanal: [
        { diaSemana: 'segunda', hora: '19:30', nome: 'Culto de ensino' },
        { diaSemana: 'segunda', hora: '17:00', nome: 'Culto encerrado' },
        { diaSemana: 'terca', hora: '19:00', nome: 'Culto de oração' }
      ]
    }]
  }, MONDAY_EVENING);
  assert.deepEqual(items.map(item => item.text), ['Hoje · Culto de ensino às 19:30 · Sede, Diamantina']);
});

test('supports existing legacy schedule strings and home fallback for the Sede', () => {
  const parsed = parseLegacySchedule('Segunda-feira às 19h30 e quinta-feira às 20:00');
  assert.equal(parsed.complete, true);
  assert.deepEqual(parsed.items.map(item => `${item.diaSemana}-${item.hora}`), ['segunda-19:30', 'quinta-20:00']);
  assert.deepEqual(normalizeWeeklySchedule([{ dia: 'Segunda-feira', hora: '20:00', atividade: 'Estudo bíblico' }]), [
    { diaSemana: 'segunda', hora: '20:00', nome: 'Estudo bíblico' }
  ]);

  const items = buildActiveTickerItems({
    home: {
      tarjaMostrarAgenda: false,
      cultos: [{ label: 'Segunda - Culto de Ensino', hora: '20:00' }]
    },
    congregations: [{ id: 'sede', badge: 'Sede', programacaoSemanal: [] }]
  }, MONDAY_EVENING);
  assert.deepEqual(items.map(item => item.text), ['Hoje · Culto de Ensino às 20:00 · Sede']);
});

test('when a Sede schedule is structured, the home fallback does not duplicate it', () => {
  const items = buildActiveTickerItems({
    home: {
      tarjaMostrarAgenda: false,
      cultos: [{ label: 'Segunda - Culto de Ensino', hora: '20:00' }]
    },
    congregations: [{
      id: 'sede',
      badge: 'Sede',
      programacaoSemanal: [{ diaSemana: 'segunda', hora: '20:00', nome: 'Culto de Ensino' }]
    }]
  }, MONDAY_EVENING);
  assert.equal(items.length, 1);
  assert.equal(items[0].text, 'Hoje · Culto de Ensino às 20:00 · Sede');
});
