// La puntualidad de cada mes (caso de uso monthly-punctuality): qué meses hay, el en curso con sus días acabados, el
// anterior las primeras horas del día 1 (sin guardar) y su cierre, que se guarda y sigue tras reiniciar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLOSE_AFTER_MS, makeMonthlyPunctuality } from '../../server/application/use-cases/monthly-punctuality.js';
import { isoDay } from '../../server/domain/puntualidad.js';
import { SUMMARY_VERSION } from '../../server/domain/puntualidad-mes.js';

const quiet = { info() {}, warn() {}, error() {} };
// Medianoche en Madrid (UTC+1 en invierno) de un día «AAAA-MM-DD», más unos minutos.
const madrid = (iso, minutes = 0) => Date.parse(`${iso}T00:00:00+01:00`) + minutes * 60_000;

const line = (o) => ({
  key: 'l-renfe-Madrid-C5', source: 'renfe-cercanias', operator: 'renfe', mode: 'cercanias', line: 'C5', service: null,
  samples: 5000, late: 1000, finished: 400, finishedLate: 80, cancelled: 3, max: 30, days: 10, vehicleDays: 100, ...o,
});

/** Una puntualidad de cada día de mentira: guarda desde `since` y apunta qué días se le piden. `empty`: sin lecturas. */
function fakePunctuality(since, { empty = false } = {}) {
  const asked = [];
  return {
    asked,
    since: () => since,
    period(from, to) {
      asked.push([from, to]);
      return {
        lines: empty ? [] : [line(), line({ key: 'l-amb-1', source: 'amb', operator: 'amb', mode: 'bus', line: '1' })],
        services: [], since, measured: since,
      };
    },
  };
}

/** Un almacén en memoria; con `fail`, no puede escribir (como el de disco: devuelve false sin rechazar). */
function memoryStore({ fail = false } = {}) {
  const files = new Map();
  const store = {
    files, fail, saves: 0,
    load: async (m) => structuredClone(files.get(m) ?? null),
    save: async (s) => {
      store.saves++;
      if (store.fail) return false;
      files.set(s.month, structuredClone(s));
      return true;
    },
    months: async () => [...files.keys()].sort(),
  };
  return store;
}

const health = () => [
  { id: 'renfe-cercanias', name: 'Renfe Cercanías', license: 'Origen de los datos: Renfe Operadora' },
  { id: 'amb', name: 'AMB Mobilitat' },
];

function setup({ now, since = isoDay('2026-11-10'), store = memoryStore(), empty = false }) {
  const clock = { now: () => clock.t, t: now };
  const punctuality = fakePunctuality(since, { empty });
  const monthly = makeMonthlyPunctuality({ punctuality, store, health, clock, log: quiet, sources: ['renfe-cercanias', 'renfe-ld'] });
  return { monthly, clock, punctuality, store };
}

test('el mes en curso: sus días acabados (hoy no), sólo las fuentes que entran, y sólo se rehace al cambiar de día', async () => {
  const { monthly, clock, punctuality } = setup({ now: madrid('2026-11-20', 600) });
  assert.deepEqual(monthly.months(), ['2026-11']);
  assert.equal(monthly.currentMonth(), '2026-11');
  assert.equal(monthly.today(), '2026-11-20');
  const s = await monthly.summary('2026-11');
  assert.deepEqual(punctuality.asked, [[isoDay('2026-11-10'), isoDay('2026-11-19')]]);
  assert.equal(s.from, '2026-11-10');
  assert.equal(s.to, '2026-11-19');
  assert.equal(s.complete, false);
  assert.deepEqual(s.credits, ['Origen de los datos: Renfe Operadora']);
  assert.deepEqual(s.excluded, [{ source: 'amb', name: 'AMB Mobilitat' }]);
  assert.equal(s.totals.lines, 1); // la de AMB no entra
  await monthly.summary('2026-11');
  assert.equal(punctuality.asked.length, 1); // del memo
  clock.t = madrid('2026-11-20', 23 * 60 + 50);
  await monthly.summary('2026-11');
  assert.equal(punctuality.asked.length, 1, 'el mismo día no cambia');
  clock.t = madrid('2026-11-21', 10);
  assert.equal((await monthly.summary('2026-11')).to, '2026-11-20');
  assert.equal(punctuality.asked.length, 2);
  assert.equal(monthly.isFinal('2026-11'), false);
});

test('lo que no es un mes, uno futuro o uno sin días guardados: null', async () => {
  const { monthly } = setup({ now: madrid('2026-11-20', 600) });
  for (const m of ['2026-13', 'noviembre', '2026-12', '2026-10', '', null]) assert.equal(await monthly.summary(m), null, String(m));
  assert.equal(await monthly.card('2026-12'), null);
});

test('el día 1: el mes en curso aún no tiene nada; el anterior sigue, calculado sin guardar, hasta que se cierra', async () => {
  const { monthly, clock, store, punctuality } = setup({ now: madrid('2026-12-01', 30) });
  assert.deepEqual(monthly.months(), ['2026-11']);
  assert.equal(await monthly.summary('2026-12'), null);
  const nov = await monthly.summary('2026-11');
  assert.equal(nov.to, '2026-11-30');
  await monthly.tick();
  assert.equal(store.files.size, 0); // aún llegan los trenes del día 30
  // Ya pasado el cierre: tick lo guarda (una vez), y desde entonces se lee de ahí.
  clock.t = madrid('2026-12-01') + CLOSE_AFTER_MS + 60_000;
  await monthly.tick();
  assert.deepEqual([...store.files.keys()], ['2026-11']);
  const asked = punctuality.asked.length;
  await monthly.tick();
  assert.equal(punctuality.asked.length, asked);
  assert.equal((await monthly.summary('2026-11')).to, '2026-11-30');
  assert.equal(punctuality.asked.length, asked);
});

test('un mes guardado sigue tras reiniciar y cuando sus días ya no se guardan', async () => {
  const store = memoryStore();
  const first = setup({ now: madrid('2026-12-02', 600), store });
  await first.monthly.tick();
  assert.ok(store.files.has('2026-11'));
  // Meses después: la puntualidad de cada día ya no guarda noviembre.
  const later = setup({ now: madrid('2027-03-15', 600), since: isoDay('2027-01-14'), store });
  await later.monthly.restore();
  assert.deepEqual(later.monthly.months(), ['2026-11', '2027-01', '2027-02', '2027-03']);
  const nov = await later.monthly.summary('2026-11');
  assert.equal(nov.from, '2026-11-10');
  assert.equal(later.punctuality.asked.length, 0); // leído del disco, no calculado
});

test('la tarjeta del mes: su resumen, y si es el en curso lo dice', async () => {
  const { monthly } = setup({ now: madrid('2026-11-20', 600) });
  const card = await monthly.card('2026-11', 'es');
  assert.equal(card.kind, 'puntualidad');
  assert.equal(card.id, '2026-11');
  assert.equal(card.path, '/puntualidad/2026-11');
  assert.match(card.description, /mes en curso/);
  const en = await monthly.card('2026-11', 'en');
  assert.equal(en.path, '/en/punctuality/2026-11');
  assert.notEqual(en.version, card.version);
});

test('el día 1, pedir a la vez el mes en curso y el anterior no rehace ninguno: un memo por mes', async () => {
  const { monthly, punctuality } = setup({ now: madrid('2026-12-01', 30) });
  for (let i = 0; i < 5; i++) {
    await monthly.summary('2026-11');
    await monthly.summary('2026-12');
    await monthly.card('2026-11', i % 2 ? 'en' : 'es');
  }
  assert.equal(punctuality.asked.length, 1, 'noviembre una vez; diciembre aún no tiene días');
});

test('el anterior sin cerrar se rehace al llegar su cierre, se guarda y deja de cambiar', async () => {
  const { monthly, clock, store, punctuality } = setup({ now: madrid('2026-12-01', 30) });
  await monthly.summary('2026-11');
  assert.equal(monthly.isFinal('2026-11'), false);
  clock.t = madrid('2026-12-01') + CLOSE_AFTER_MS + 60_000;
  await monthly.summary('2026-11'); // ya se puede cerrar: se calcula de nuevo y se guarda
  assert.equal(punctuality.asked.length, 2);
  assert.equal(store.saves, 1);
  assert.equal(monthly.isFinal('2026-11'), true);
  await Promise.all([monthly.summary('2026-11'), monthly.tick(), monthly.card('2026-11')]);
  assert.equal(punctuality.asked.length, 2);
  assert.equal(store.saves, 1);
});

test('si no se puede guardar, se sirve igual, no se da por guardado y cada tick lo vuelve a intentar', async () => {
  const store = memoryStore({ fail: true });
  const { monthly } = setup({ now: madrid('2026-12-02', 600), store });
  await monthly.tick();
  assert.equal(store.saves, 1);
  assert.equal(monthly.isFinal('2026-11'), false);
  assert.equal((await monthly.summary('2026-11')).to, '2026-11-30');
  store.fail = false;
  await monthly.tick();
  assert.equal(store.saves, 2);
  assert.equal(monthly.isFinal('2026-11'), true);
  assert.ok(store.files.has('2026-11'));
});

test('un resumen guardado de otra versión (o de otro mes) no se usa', async () => {
  const store = memoryStore();
  store.files.set('2026-11', { version: SUMMARY_VERSION + 1, month: '2026-11', from: '2026-11-01', to: '2026-11-30' });
  store.files.set('2026-10', { version: SUMMARY_VERSION, month: '2026-09', from: '2026-09-01', to: '2026-09-30' });
  const { monthly } = setup({ now: madrid('2026-12-02', 600), store });
  await monthly.restore();
  const nov = await monthly.summary('2026-11');
  assert.equal(nov.version, SUMMARY_VERSION);
  assert.equal(nov.from, '2026-11-10', 'calculado otra vez con los días que siguen guardados');
  assert.equal(await monthly.summary('2026-10'), null);
});

test('un mes acabado sin lecturas: null, sin guardarlo ni recalcularlo en cada petición', async () => {
  const { monthly, punctuality, store } = setup({ now: madrid('2026-12-02', 600), empty: true });
  for (let i = 0; i < 4; i++) assert.equal(await monthly.summary('2026-11'), null);
  await monthly.tick();
  assert.equal(punctuality.asked.length, 1);
  assert.equal(store.saves, 0);
});
