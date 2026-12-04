// La puntualidad de un mes: lo que se lee con el tren ya parado en su destino no cuenta (crece un minuto por minuto
// parado), lo guardado de un periodo sumado por línea y por servicio, y el resumen con sus clasificaciones. Sin reloj
// real: cada lectura lleva su hora.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deserialize, serialize } from 'node:v8';
import { RUN_END_MS, atDestination, createPunctualityBook, isoDay, madridDay } from '../../server/domain/puntualidad.js';
import {
  MIN_LINE_SAMPLES, MIN_TRAIN_DAYS, TOP, bestAndWorst, cardCredit, isMonth, lineScope, monthDays, monthOfDay, monthPath, monthShare, monthSummary,
  parseMonthPath, previousMonth,
} from '../../server/domain/puntualidad-mes.js';
import { readFile } from 'node:fs/promises';
import { EN as PAGE_EN } from '../../server/adapters/inbound/http/puntualidad-page.js';

const MIN = 60_000;
const DAY = 86_400_000;
const T0 = Date.parse('2026-11-10T07:00:00Z'); // 08:00 en Madrid

const cercanias = (delay, over = {}) => ({
  id: 'renfe-c:20104', source: 'renfe-cercanias', mode: 'cercanias', operator: 'Renfe', service: 'Cercanías', line: 'C3', label: '20104',
  origin: 'Madrid-Chamartín-Clara Campoamor', destination: 'Aranjuez', current: 'Pinto', stopped: false, delay,
  follow: ['s-renfe-20104', 'l-renfe-Madrid-C3'], ...over,
});

test('atDestination: sólo parado y en la estación de su destino', () => {
  assert.equal(atDestination(cercanias(0, { stopped: true, current: 'Aranjuez' })), true);
  assert.equal(atDestination(cercanias(0, { stopped: false, current: 'Aranjuez' })), false, 'en camino desde ella: sin su recorrido no se sabe si ya ha llegado');
  assert.equal(atDestination(cercanias(0, { stopped: true, current: 'Pinto' })), false);
  assert.equal(atDestination(cercanias(0, { stopped: true, current: null, destination: null })), false);
  assert.equal(atDestination(null), false);
});

test('un tren parado en su destino: su retraso de llegada es el de la primera lectura allí, y la espera no cuenta en su línea', () => {
  const book = createPunctualityBook();
  book.observe([cercanias(2)], T0);
  book.observe([cercanias(3, { current: 'Aranjuez', stopped: true })], T0 + MIN);
  // Renfe sigue sumando mientras espera: 4, 5, 6… minutos.
  for (let i = 2; i < 8; i++) book.observe([cercanias(2 + i, { current: 'Aranjuez', stopped: true })], T0 + i * MIN);
  book.closeRuns(T0 + 7 * MIN + RUN_END_MS);
  const r = book.report('s-renfe-20104', T0 + 30 * MIN);
  assert.equal(r.days.at(-1).delay, 3, 'llegó con 3 min');
  assert.equal(r.days.at(-1).status, 'a-tiempo');
  assert.equal(r.days.at(-1).max, 3, 'la espera tampoco sube su máximo');
  const d = book.report('l-renfe-Madrid-C3', T0 + 30 * MIN).days.at(-1);
  assert.deepEqual([d.samples, d.late, d.finished, d.finishedLate], [2, 0, 1, 0], 'sólo las dos lecturas hasta llegar');
});

test('esperando en su destino, el feed alterna «parado en» y «en camino desde» esa estación: ninguna de las dos cuenta', () => {
  const book = createPunctualityBook();
  book.observe([cercanias(2)], T0);
  book.observe([cercanias(3, { current: 'Aranjuez', stopped: true })], T0 + MIN);
  book.observe([cercanias(4, { current: 'Aranjuez', stopped: false })], T0 + 2 * MIN);
  book.observe([cercanias(5, { current: 'Aranjuez', stopped: true })], T0 + 3 * MIN);
  book.observe([cercanias(6, { current: 'Aranjuez', stopped: false })], T0 + 4 * MIN);
  book.closeRuns(T0 + 4 * MIN + RUN_END_MS);
  assert.equal(book.report('s-renfe-20104', T0 + 30 * MIN).days.at(-1).delay, 3);
  assert.equal(book.report('l-renfe-Madrid-C3', T0 + 30 * MIN).days.at(-1).samples, 2);
});

test('si vuelve a salir de su destino en el mismo recorrido, cuenta otra vez hasta que vuelve a llegar', () => {
  const circular = (delay, over) => cercanias(delay, { origin: 'Sevilla-Santa Justa', destination: 'Sevilla-Santa Justa', ...over });
  const book = createPunctualityBook();
  book.observe([circular(0, { current: 'San Bernardo' })], T0);
  book.observe([circular(1, { current: 'Sevilla-Santa Justa', stopped: true })], T0 + MIN); // llega: cuenta
  book.observe([circular(2, { current: 'Sevilla-Santa Justa', stopped: true })], T0 + 2 * MIN); // espera: no
  book.observe([circular(3, { current: 'San Bernardo' })], T0 + 10 * MIN); // otra vuelta: cuenta
  book.observe([circular(4, { current: 'Sevilla-Santa Justa', stopped: false })], T0 + 20 * MIN); // llega: cuenta
  book.observe([circular(9, { current: 'Sevilla-Santa Justa', stopped: true })], T0 + 21 * MIN); // espera: no
  book.closeRuns(T0 + 21 * MIN + RUN_END_MS);
  assert.equal(book.report('l-renfe-Madrid-C3', T0 + 50 * MIN).days.at(-1).samples, 4);
  assert.equal(book.report('s-renfe-20104', T0 + 50 * MIN).days.at(-1).delay, 4);
});

test('una línea circular sale de su destino: no ha llegado hasta que se ha movido', () => {
  const circular = (delay, over) => cercanias(delay, { origin: 'Sevilla-Santa Justa', destination: 'Sevilla-Santa Justa', ...over });
  const book = createPunctualityBook();
  book.observe([circular(0, { current: 'Sevilla-Santa Justa', stopped: true })], T0);
  book.observe([circular(1, { current: 'Sevilla-Santa Justa', stopped: true })], T0 + MIN);
  book.observe([circular(4, { current: 'San Bernardo', stopped: false })], T0 + 20 * MIN);
  book.observe([circular(6, { current: 'Sevilla-Santa Justa', stopped: true })], T0 + 40 * MIN);
  book.observe([circular(9, { current: 'Sevilla-Santa Justa', stopped: true })], T0 + 41 * MIN);
  book.closeRuns(T0 + 41 * MIN + RUN_END_MS);
  assert.equal(book.report('s-renfe-20104', T0 + 70 * MIN).days.at(-1).delay, 6);
  assert.equal(book.report('l-renfe-Madrid-C3', T0 + 70 * MIN).days.at(-1).samples, 4, 'las de antes de salir sí cuentan');
});

test('sin servicio (un autobús sin viaje reconocible): no cuenta parado en su destino, salvo en una circular', () => {
  const bus = (over) => ({ id: 'b1', source: 'x', mode: 'bus', operator: 'X', line: '1', delay: 8, origin: 'A', destination: 'B', follow: ['l-x-1'], ...over });
  const book = createPunctualityBook();
  book.observe([bus({ current: 'B', stopped: true })], T0);
  book.observe([bus({ current: 'A', stopped: true, destination: 'A' })], T0 + MIN);
  book.observe([bus({ current: 'C', stopped: false })], T0 + 2 * MIN);
  assert.equal(book.report('l-x-1', T0 + 3 * MIN).days.at(-1).samples, 2);
});

test('lo que ya iba por un recorrido se guarda y vuelve igual: al reiniciar sigue sabiendo que ya ha llegado', () => {
  const book = createPunctualityBook();
  book.observe([cercanias(2)], T0);
  book.observe([cercanias(3, { current: 'Aranjuez', stopped: true })], T0 + MIN);
  const again = createPunctualityBook();
  assert.ok(again.restore(deserialize(serialize(book.snapshot()))));
  again.observe([cercanias(9, { current: 'Aranjuez', stopped: true })], T0 + 2 * MIN);
  again.closeRuns(T0 + 2 * MIN + RUN_END_MS);
  assert.equal(again.report('s-renfe-20104', T0 + 30 * MIN).days.at(-1).delay, 3);
});

test('desde qué día se mide sin la espera en destino: el primero, o el siguiente al de una copia de antes', () => {
  const book = createPunctualityBook();
  book.observe([cercanias(2)], T0);
  assert.equal(book.period(madridDay(T0), madridDay(T0)).measured, madridDay(T0));
  const old = book.snapshot();
  delete old.measured; // una copia guardada por la versión anterior
  const again = createPunctualityBook();
  assert.ok(again.restore(deserialize(serialize(old))));
  assert.equal(again.period(madridDay(T0), madridDay(T0)).measured, madridDay(T0) + 1);
});

test('period: suma cada línea y cada servicio en los días pedidos; el recorrido en curso no cuenta', () => {
  const book = createPunctualityBook();
  for (let d = 0; d < 3; d++) {
    book.observe([cercanias(d === 1 ? 12 : 1)], T0 + d * DAY);
    book.closeRuns(T0 + d * DAY + RUN_END_MS);
  }
  book.observe([cercanias(20)], T0 + 3 * DAY); // hoy, aún en curso
  const first = madridDay(T0);
  const p = book.period(first, first + 3);
  const s = p.services.find((x) => x.key === 's-renfe-20104');
  assert.deepEqual([s.ran, s.late, s.delaySum, s.cancelled, s.max], [3, 1, 14, 0, 12]);
  assert.equal(s.origin, 'Madrid-Chamartín-Clara Campoamor');
  assert.equal(s.lineKey, 'l-renfe-Madrid-C3');
  const l = p.lines.find((x) => x.key === 'l-renfe-Madrid-C3');
  assert.deepEqual([l.samples, l.late, l.finished, l.finishedLate, l.days, l.max], [4, 2, 3, 1, 4, 20]);
  assert.equal(p.since, first);
  const two = book.period(first + 1, first + 1).services[0];
  assert.deepEqual([two.ran, two.late], [1, 1], 'sólo el día pedido');
  assert.deepEqual(book.period(first + 10, first + 12), { lines: [], services: [], since: first, measured: first });
});

test('meses: forma, primer y último día, el anterior y el de un día', () => {
  assert.ok(isMonth('2026-11'));
  assert.ok(!isMonth('2026-13'));
  assert.ok(!isMonth('2026-1'));
  assert.ok(!isMonth(null));
  const { from, to } = monthDays('2026-02');
  assert.equal(to - from + 1, 28);
  assert.equal(monthDays('2028-02').to - monthDays('2028-02').from + 1, 29, 'bisiesto');
  assert.equal(from, isoDay('2026-02-01'));
  assert.equal(previousMonth('2027-01'), '2026-12');
  assert.equal(monthOfDay(isoDay('2026-11-30')), '2026-11');
  assert.equal(monthDays('2026-00'), null);
});

test('lineScope: el núcleo de una línea de Cercanías por su clave', () => {
  assert.equal(lineScope('l-renfe-Madrid-C5'), 'Madrid');
  assert.equal(lineScope('l-renfe-San_20Sebasti_C3_A1n-C1'), 'San Sebastián');
  assert.equal(lineScope('l-renfe-AVE'), null);
  assert.equal(lineScope('s-renfe-8058'), null);
});

test('bestAndWorst: nunca el mismo en las dos listas', () => {
  const list = Array.from({ length: 13 }, (_, i) => i);
  const { best, worst, ranked } = bestAndWorst(list);
  assert.equal(ranked, 13);
  assert.deepEqual(best, [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(worst, [12, 11, 10, 9, 8, 7]);
  const many = bestAndWorst(Array.from({ length: 40 }, (_, i) => i));
  assert.equal(many.best.length, TOP);
  assert.equal(many.worst[0], 39);
  assert.deepEqual(bestAndWorst([]), { best: [], worst: [], ranked: 0 });
});

// Un periodo inventado: dos productos, dos núcleos y trenes con muchos y pocos días.
const line = (key, mode, source, samples, late, extra = {}) => ({
  key, operator: 'Renfe', mode, source, service: mode === 'cercanias' ? 'Cercanías' : key.split('-').at(-1), line: key.split('-').at(-1),
  samples, late, finished: 0, finishedLate: 0, cancelled: 0, max: 30, days: 20, vehicleDays: 100, ...extra,
});
const train = (number, ran, late, delaySum, extra = {}) => ({
  key: `s-renfe-${number}`, operator: 'Renfe', mode: 'av', source: 'renfe-ld', service: 'AVE', line: 'AVE', number: String(number).padStart(5, '0'),
  origin: 'Madrid', destination: 'Sevilla', lineKey: 'l-renfe-AVE', ran, late, delaySum, cancelled: 0, partial: 0, max: 40, ...extra,
});
const PERIOD = {
  since: isoDay('2026-11-10'),
  measured: isoDay('2026-12-04'),
  lines: [
    line('l-renfe-AVE', 'av', 'renfe-ld', 10_000, 4_000, { cancelled: 5 }),
    line('l-renfe-Avant', 'av', 'renfe-ld', 5_000, 1_000),
    line('l-renfe-Madrid-C5', 'cercanias', 'renfe-cercanias', 50_000, 15_000, { cancelled: 40 }),
    line('l-renfe-Madrid-C9', 'cercanias', 'renfe-cercanias', 100, 90), // pocas lecturas: no entra en la clasificación
    line('l-renfe-Bilbao-C1', 'cercanias', 'renfe-cercanias', 40_000, 1_000),
    line('l-renfe', 'cercanias', 'renfe-cercanias', 5_000, 2_500), // sin línea ni núcleo
    line('l-amb-M14', 'bus', 'amb-bus', 90_000, 50_000), // fuente que no entra
    line('l-renfe-Bus', 'bus', 'renfe-cercanias', 1_000, 900), // tipo que no entra
  ],
  services: [
    train(1, 20, 0, 10),
    train(2, 20, 20, 900),
    train(3, MIN_TRAIN_DAYS - 1, 9, 900), // pocos días: no entra
    train(4, 15, 3, 60),
    { ...train(5, 0, 0, 0), cancelled: 4 },
  ],
};
const summary = () => monthSummary(PERIOD, {
  month: '2026-11', from: isoDay('2026-11-10'), to: isoDay('2026-11-30'), sources: new Set(['renfe-ld', 'renfe-cercanias']),
  credits: ['Origen de los datos: Renfe Operadora'], excluded: [{ source: 'amb-bus', name: 'AMB' }],
});

test('monthSummary: sólo las fuentes y los tipos que entran; productos de más a menos puntual', () => {
  const s = summary();
  assert.equal(s.month, '2026-11');
  assert.equal(s.from, '2026-11-10');
  assert.equal(s.to, '2026-11-30');
  assert.equal(s.complete, false, 'el radar empezó a guardar el día 10');
  assert.equal(s.approxUntil, '2026-11-30', 'todo el mes con la espera en destino contando');
  assert.deepEqual(s.products.map((p) => p.key), ['l-renfe-Avant', 'l-renfe-AVE']);
  assert.equal(s.products[0].lateShare, 0.2);
  assert.ok(!JSON.stringify(s).includes('l-amb-M14'), 'AMB no entra');
  assert.ok(!JSON.stringify(s).includes('l-renfe-Bus'), 'los autobuses de Renfe no entran');
  assert.deepEqual(s.excluded, [{ source: 'amb-bus', name: 'AMB' }]);
  assert.deepEqual(s.credits, ['Origen de los datos: Renfe Operadora']);
  assert.equal(s.totals.lines, 6);
  assert.equal(s.totals.trains, 4, 'trenes que circularon algún día');
});

test('monthSummary: Cercanías por núcleo (sin la «toda la red») y la clasificación sólo con datos de sobra', () => {
  const s = summary();
  assert.deepEqual(s.nucleos.map((n) => n.scope), ['Bilbao', 'Madrid']);
  assert.deepEqual(s.nucleos[1].lines.map((l) => l.key), ['l-renfe-Madrid-C5', 'l-renfe-Madrid-C9']);
  assert.equal(s.nucleos[1].cancelled, 40);
  assert.ok(MIN_LINE_SAMPLES > 100);
  assert.equal(s.lines.ranked, 2);
  assert.deepEqual(s.lines.best.map((l) => l.key), ['l-renfe-Bilbao-C1']);
  assert.deepEqual(s.lines.worst.map((l) => l.key), ['l-renfe-Madrid-C5']);
  assert.equal(s.lines.best[0].name, 'Cercanías C1 · Renfe (Bilbao)');
});

test('monthSummary: trenes con bastantes días, de más a menos puntual, con su media de retraso', () => {
  const s = summary();
  assert.equal(s.trains.ranked, 3);
  assert.deepEqual(s.trains.best.map((t) => t.number), ['00001', '00004']);
  assert.deepEqual(s.trains.worst.map((t) => t.number), ['00002']);
  assert.equal(s.trains.worst[0].meanDelay, 45);
  assert.equal(s.trains.worst[0].lateShare, 1);
  assert.equal(s.trains.best[0].name, 'AVE 00001');
  assert.deepEqual(s.mostCancelled.map((l) => [l.key, l.cancelled]), [['l-renfe-Madrid-C5', 40], ['l-renfe-AVE', 5]]);
});

test('monthSummary: un mes medido entero ya sin la espera no es aproximado', () => {
  const s = monthSummary({ ...PERIOD, measured: isoDay('2026-11-01') }, {
    month: '2026-11', from: isoDay('2026-11-01'), to: isoDay('2026-11-30'), sources: new Set(['renfe-ld']),
  });
  assert.equal(s.approxUntil, null);
  assert.equal(s.complete, true);
});

test('direcciones: la general y la de cada mes, en las dos lenguas; lo demás no es una de ellas', () => {
  assert.equal(monthPath('es'), '/puntualidad');
  assert.equal(monthPath('en', '2026-11'), '/en/punctuality/2026-11');
  assert.deepEqual(parseMonthPath('/puntualidad'), { lang: 'es', month: null });
  assert.deepEqual(parseMonthPath('/en/punctuality/2026-11'), { lang: 'en', month: '2026-11' });
  for (const p of ['/puntualidad/2026-13', '/puntualidad/2026-11/x', '/puntualidadx', '/en/puntualidad', '/puntualidad/']) assert.equal(parseMonthPath(p), null, p);
});

test('monthShare: la tarjeta del mes con lo de cada tipo, «aprox.» en Cercanías mientras lo sea, y otra versión si cambia', () => {
  const card = monthShare(summary(), { lang: 'es' });
  assert.equal(card.kind, 'puntualidad');
  assert.equal(card.id, '2026-11');
  assert.equal(card.title, 'Noviembre de 2026');
  assert.equal(card.description, 'Del 10 al 30 de noviembre, según el tiempo real de Renfe');
  assert.equal(card.details[0], 'Parte del tiempo con 5 min o más de retraso:');
  assert.equal(card.details.length, 1 + summary().byMode.length); // y una por tipo
  assert.match(card.details[1], /^Alta velocidad: \d+,\d %$/);
  assert.match(card.details.at(-1), /^Cercanías y Rodalies: \d+,\d % \(aprox\.\)$/);
  assert.ok(card.details.every((d) => !/[\u00a0\u202f]/.test(d)), 'sin espacios que no se parten');
  assert.equal(card.credit, 'Origen de los datos: Renfe Operadora');
  assert.equal(card.path, '/puntualidad/2026-11');
  assert.equal(card.point, null);
  assert.match(card.version, /^[0-9a-z]{7}$/);
  const en = monthShare(summary(), { lang: 'en', current: true });
  assert.equal(en.title, 'November 2026');
  assert.equal(en.description, '10 to 30 November, from Renfe live data (month in progress)');
  assert.notEqual(en.version, card.version);
  const exact = monthShare({ ...summary(), approxUntil: null }, { lang: 'es' });
  assert.doesNotMatch(exact.details.join(), /aprox/);
  assert.notEqual(exact.version, card.version);
  assert.equal(monthShare(null), null);
  assert.equal(monthShare({ ...summary(), totals: { samples: 0 } }), null);
  const oneDay = monthShare({ ...summary(), from: '2026-12-01', to: '2026-12-01', month: '2026-12' }, { lang: 'es' });
  assert.equal(oneDay.description, 'El 1 de diciembre, según el tiempo real de Renfe');
});

// Cada frase que se escribe en español en la página del mes y en su tarjeta tiene su traducción.
const phrases = (code, fn) => [...code.matchAll(new RegExp(`\\b${fn}\\((?:lang|l|'es'|'en'), '((?:[^'\\\\]|\\\\.)*)'`, 'g'))].map((m) => m[1].replace(/\\'/g, "'"));
test('la página del mes y su tarjeta: ninguna frase sin traducir', async () => {
  const page = await readFile(new URL('../../server/adapters/inbound/http/puntualidad-page.js', import.meta.url), 'utf8');
  const used = [...phrases(page, 'tr'), ...[...page.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)].map((m) => m[1].replace(/\\'/g, "'"))];
  const labels = [...page.matchAll(/MODE_LABEL = \{([^}]*)\}/g)].flatMap((m) => [...m[1].matchAll(/'([^']+)'(?=,|\s*$)/g)].map((x) => x[1]));
  assert.ok(used.length > 40, `se han encontrado ${used.length}`);
  for (const p of [...used, ...labels]) assert.ok(Object.hasOwn(PAGE_EN, p), `sin traducir en la página: ${p}`);
  const domain = await readFile(new URL('../../server/domain/puntualidad-mes.js', import.meta.url), 'utf8');
  const cardEn = Function(`return ${/const CARD_EN = (\{[\s\S]*?\n\});/.exec(domain)[1]}`)();
  const modes = /const CARD_MODES = (\[.*\]);/.exec(domain)[1];
  const cardUsed = [...phrases(domain, 'say'), ...[...modes.matchAll(/\['\w+', '([^']+)'\]/g)].map((m) => m[1])];
  assert.ok(cardUsed.length >= 8);
  for (const p of cardUsed) assert.ok(Object.hasOwn(cardEn, p), `sin traducir en la tarjeta: ${p}`);
});

test('cardCredit: la atribución de la tarjeta, sin el trazado ni los horarios y sin repetir la de Renfe', () => {
  const cercanias = 'Origen de los datos: Renfe Operadora (CC BY 4.0; datos modificados: normalizados, depurados y combinados con sus horarios) · trazado: Powered by MITRAMS (dato explotado)';
  const ld = 'Origen de los datos: Renfe Operadora (CC BY 4.0; datos modificados: normalizados, depurados, combinados con sus horarios y dibujados sobre la red de Adif, © Administrador de infraestructuras ferroviarias)';
  assert.equal(cardCredit([cercanias, ld]), 'Origen de los datos: Renfe Operadora (CC BY 4.0; datos modificados)');
  assert.equal(cardCredit(['Origen de los datos: Renfe Operadora']), 'Origen de los datos: Renfe Operadora');
  assert.equal(cardCredit([]), 'Origen de los datos: Renfe Operadora');
  assert.equal(cardCredit([cercanias, 'Fuente: Otra (CC BY 4.0)']), 'Origen de los datos: Renfe Operadora (CC BY 4.0; datos modificados) · Fuente: Otra (CC BY 4.0; datos modificados)');
});
