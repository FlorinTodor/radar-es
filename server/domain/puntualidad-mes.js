// El resumen de la puntualidad de un mes (las páginas /puntualidad y /puntualidad/AAAA-MM): lo guardado de cada línea y
// de cada servicio en sus días (domain/puntualidad.js, period), con sus clasificaciones. Puro: sin red, ni reloj, ni
// disco (el día de hoy, las fuentes que entran y sus atribuciones los pone el caso de uso monthly-punctuality).
//
// Sólo entran las fuentes cuyo retraso se ha comprobado que se puede medir (`sources`, que decide quien llama): un
// tiempo real que da 0 cuando no sabe el retraso, o uno con retrasos que no cuadran, haría una clasificación falsa.
// Y sólo los tipos de vehículo de `modes`.
//
// Qué se cuenta (lo mismo que la ficha de cada tren y de cada línea):
// - De una línea, la parte de sus lecturas (una por vehículo y minuto) con LATE_MIN minutos o más de retraso: la
//   medida que manda en las clasificaciones de líneas, porque tiene todas las líneas y no depende de cuándo deja de
//   verse un tren. Y sus cancelaciones, que publica su operador.
// - De un tren (un servicio que se repite cada día, con su número), cuántos de los días en que circuló llegó con
//   LATE_MIN minutos o más, según su último retraso antes de dejar de verse, y su retraso medio al llegar en todos
//   esos días (un adelanto cuenta como 0).
// Una línea o un tren con pocos datos no entra en las clasificaciones (MIN_*): un porcentaje de 3 lecturas no dice nada.

import { dayIso, isoDay, LATE_MIN } from './puntualidad.js';
import { describeFollow, parseFollowKey, shortHash } from './seguir.js';
import { modeNoun } from './modos.js';

export const SUMMARY_VERSION = 1;
/** Lecturas con dato de retraso en el mes para que una línea entre en las clasificaciones de líneas. */
export const MIN_LINE_SAMPLES = 3_000;
/** Días que circuló un tren en el mes para entrar en las clasificaciones de trenes. */
export const MIN_TRAIN_DAYS = 10;
/** Cuántos se enseñan en cada clasificación. */
export const TOP = 10;
/** Con menos recorridos acabados que esto, el porcentaje de llegadas tarde de un tipo de tren no se enseña. */
export const MIN_FINISHED_SHOWN = 30;
/** Los tipos de vehículo de larga y media distancia: sus «líneas» son productos (AVE, Alvia, Regional…). */
const DISTANCE_MODES = new Set(['av', 'ld', 'md']);

/** Las direcciones de las páginas: la general (sin mes) y la de cada mes, en cada idioma. */
export const MONTH_PATHS = Object.freeze({ es: '/puntualidad', en: '/en/punctuality' });
/** La dirección de la página de un mes (o la general, sin mes) en un idioma. */
export const monthPath = (lang, month = null) => `${MONTH_PATHS[lang === 'en' ? 'en' : 'es']}${month ? `/${month}` : ''}`;
/** El idioma y el mes de una dirección de estas páginas ({ lang, month: null } la general); null si no es una de ellas. */
export function parseMonthPath(pathname) {
  for (const lang of ['es', 'en']) {
    const base = MONTH_PATHS[lang];
    if (pathname === base) return { lang, month: null };
    if (pathname.startsWith(`${base}/`)) {
      const month = pathname.slice(base.length + 1);
      return isMonth(month) ? { lang, month } : null;
    }
  }
  return null;
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
/** ¿Es «AAAA-MM»? */
export const isMonth = (s) => typeof s === 'string' && MONTH.test(s);
/** El mes («AAAA-MM») de un número de día. */
export const monthOfDay = (day) => dayIso(day).slice(0, 7);

/** El primer y el último día de un mes, como números de día; null si no es un mes. */
export function monthDays(month) {
  const m = MONTH.exec(month ?? '');
  if (!m) return null;
  const from = isoDay(`${m[1]}-${m[2]}-01`);
  const to = Date.UTC(Number(m[1]), Number(m[2]), 0) / 86_400_000; // día 0 del mes siguiente: el último de éste
  return { from, to };
}

/** El mes anterior a «AAAA-MM». */
export function previousMonth(month) {
  const { from } = monthDays(month);
  return monthOfDay(from - 1);
}

const share = (part, total) => (total ? Math.round((part / total) * 1000) / 1000 : null);
const round1 = (n) => Math.round(n * 10) / 10;

/** El núcleo de una línea de Cercanías por su clave («l-renfe-Madrid-C5» → «Madrid»); null si no tiene. */
export function lineScope(key) {
  const parsed = parseFollowKey(key);
  return parsed?.kind === 'linea' && parsed.parts.length > 1 ? parsed.parts[0] : null;
}

function lineRow(l) {
  return {
    key: l.key,
    name: describeFollow(l.key, { operator: l.operator ?? undefined, service: l.service ?? undefined, line: l.line ?? undefined }),
    operator: l.operator,
    mode: l.mode,
    line: l.line,
    scope: lineScope(l.key),
    samples: l.samples,
    late: l.late,
    lateShare: share(l.late, l.samples),
    finished: l.finished,
    finishedLate: l.finishedLate,
    cancelled: l.cancelled,
    days: l.days,
    max: l.max,
  };
}

function trainRow(s) {
  return {
    key: s.key,
    name: describeFollow(s.key, { operator: s.operator ?? undefined, service: s.service ?? undefined, line: s.line ?? undefined, number: s.number ?? undefined }),
    operator: s.operator,
    mode: s.mode,
    service: s.service,
    number: s.number,
    origin: s.origin,
    destination: s.destination,
    lineKey: s.lineKey,
    ran: s.ran,
    late: s.late,
    lateShare: share(s.late, s.ran),
    meanDelay: s.ran ? round1(s.delaySum / s.ran) : null,
    cancelled: s.cancelled,
    partial: s.partial,
    max: s.max,
  };
}

/** De menos a más retraso; a igual parte, la de más lecturas primero (y luego por nombre, para que el orden no baile). */
const byLineShare = (a, b) => a.lateShare - b.lateShare || b.samples - a.samples || a.key.localeCompare(b.key);
const byTrainShare = (a, b) => a.lateShare - b.lateShare || a.meanDelay - b.meanDelay || b.ran - a.ran || a.key.localeCompare(b.key);

/**
 * Los TOP mejores y los TOP peores de una lista ordenada de mejor a peor, sin que uno salga en las dos: con pocos, la
 * mitad (redondeada arriba) son los mejores y el resto los peores.
 */
export function bestAndWorst(list) {
  const best = list.slice(0, Math.min(TOP, Math.ceil(list.length / 2)));
  const worst = list.slice(Math.max(best.length, list.length - TOP)).reverse();
  return { best, worst, ranked: list.length };
}

/** Los totales de un grupo de líneas. */
function totals(rows) {
  const t = rows.reduce((a, r) => ({
    samples: a.samples + r.samples, late: a.late + r.late, finished: a.finished + r.finished,
    finishedLate: a.finishedLate + r.finishedLate, cancelled: a.cancelled + r.cancelled, lines: a.lines + 1,
  }), { samples: 0, late: 0, finished: 0, finishedLate: 0, cancelled: 0, lines: 0 });
  return { ...t, lateShare: share(t.late, t.samples) };
}

/**
 * El resumen de un mes, listo para guardarlo (JSON) y para la página.
 * @param {{ lines: object[], services: object[], since: number|null }} period  lo de book.period(desde, hasta)
 * @param {{ month: string, from: number, to: number, sources: Set<string>, modes?: Set<string>, credits?: string[],
 *           excluded?: { source: string, name: string }[] }} o
 *   from y to: los días que se han sumado (números de día); sources: las fuentes que entran; credits: sus atribuciones;
 *   excluded: las fuentes con retraso que no entran (para nombrarlas en la página).
 */
export function monthSummary(period, { month, from, to, sources, modes = new Set(['av', 'ld', 'md', 'cercanias']), credits = [], excluded = [] }) {
  const inScope = (x) => sources.has(x.source) && modes.has(x.mode);
  const lines = period.lines.filter(inScope).map(lineRow);
  const trains = period.services.filter(inScope).map(trainRow);
  const days = monthDays(month);

  // Larga y media distancia: un «producto» por línea (AVE, Alvia, Regional…), todos, de más puntual a menos.
  const products = lines.filter((l) => DISTANCE_MODES.has(l.mode) && l.samples).sort(byLineShare);
  // Cercanías y Rodalies, por núcleo; y las que más y menos se retrasan de toda España (con datos de sobra).
  const commuter = lines.filter((l) => l.mode === 'cercanias' && l.samples && l.scope); // sin núcleo: «toda la red», sin línea
  const scopes = new Map();
  for (const l of commuter) {
    const scope = l.scope ?? '';
    if (!scopes.has(scope)) scopes.set(scope, []);
    scopes.get(scope).push(l);
  }
  const nucleos = [...scopes].map(([scope, rows]) => ({ scope: scope || null, ...totals(rows), lines: rows.sort(byLineShare) }))
    .sort((a, b) => a.lateShare - b.lateShare || (a.scope ?? '').localeCompare(b.scope ?? ''));
  const ranked = commuter.filter((l) => l.samples >= MIN_LINE_SAMPLES).sort(byLineShare);

  // Trenes de larga y media distancia que circularon bastantes días: los que más y los que menos llegaron tarde.
  const rankedTrains = trains.filter((s) => DISTANCE_MODES.has(s.mode) && s.ran >= MIN_TRAIN_DAYS).sort(byTrainShare);
  const mostCancelled = lines.filter((l) => l.cancelled > 0).sort((a, b) => b.cancelled - a.cancelled || a.key.localeCompare(b.key)).slice(0, TOP);

  const byMode = [...new Set(lines.map((l) => l.mode))].map((mode) => ({ mode, noun: modeNoun(mode, true), ...totals(lines.filter((l) => l.mode === mode)) }));

  return {
    version: SUMMARY_VERSION,
    month,
    from: dayIso(from),
    to: dayIso(to),
    // El mes entero: desde su primer día hasta el último (si el radar empezó a guardar a mitad de mes, no lo es).
    complete: Boolean(days) && from <= days.from && to >= days.to,
    // Hasta este día (incluido) contaban las lecturas de los trenes parados en su destino (domain/puntualidad.js,
    // atDestination), que en Cercanías alargan el retraso: sus cifras de esos días son aproximadas. null si ninguno.
    approxUntil: period.measured && from < period.measured ? dayIso(Math.min(to, period.measured - 1)) : null,
    lateMinutes: LATE_MIN,
    minLineSamples: MIN_LINE_SAMPLES,
    minTrainDays: MIN_TRAIN_DAYS,
    totals: { ...totals(lines), trains: trains.filter((s) => s.ran).length },
    byMode,
    products,
    nucleos,
    lines: bestAndWorst(ranked),
    trains: bestAndWorst(rankedTrains),
    mostCancelled,
    credits,
    excluded,
  };
}

// ---------- La tarjeta para compartir ----------
// La de cada mes (/api/tarjeta/puntualidad/AAAA-MM.png), con la misma forma que las de domain/compartir.js (ShareCard),
// que dibuja el mismo adaptador: qué parte del tiempo iba con retraso cada tipo de tren.

const CARD_COLOR = '#6ea8fe';
const CARD_EN = {
  'Puntualidad de los trenes': 'Train punctuality',
  'Del {from} al {to}, según el tiempo real de Renfe': '{from} to {to}, from Renfe live data',
  'El {day}, según el tiempo real de Renfe': '{day}, from Renfe live data',
  'mes en curso': 'month in progress',
  'Parte del tiempo con {late} min o más de retraso:': 'Share of the time {late} min or more late:',
  '{mode}: {pct}': '{mode}: {pct}',
  'aprox.': 'approx.',
  'Alta velocidad': 'High speed',
  'Larga distancia': 'Long distance',
  'Media distancia': 'Medium distance',
  'Cercanías y Rodalies': 'Cercanías and Rodalies',
  'Tarjeta de Radar España: {title}': 'Radar España card: {title}',
  'Puntualidad de los trenes en {month}': 'Train punctuality in {month}',
  'Cálculo de Radar España: no es la puntualidad oficial': 'Calculated by Radar España: not the official punctuality',
};
const say = (lang, text, vars = {}) => (lang === 'en' ? CARD_EN[text] ?? text : text).replace(/\{(\w+)\}/g, (all, k) => (k in vars ? String(vars[k]) : all));
const CARD_MODES = [['av', 'Alta velocidad'], ['ld', 'Larga distancia'], ['md', 'Media distancia'], ['cercanias', 'Cercanías y Rodalies']];
// Los espacios que no se parten del formato de números («45,5 %») como espacios normales: la tarjeta parte las líneas ella.
const plain = (s) => s.replace(/[  ]/g, ' ');
/**
 * La atribución de la tarjeta: la de cada fuente sin lo que no toca a la puntualidad (su trazado, sus horarios), que no
 * cabe en el pie. «Origen de los datos: Renfe Operadora (CC BY 4.0; …) · trazado: …» de dos fuentes de Renfe →
 * «Origen de los datos: Renfe Operadora (CC BY 4.0; datos modificados)». La página da las atribuciones enteras.
 */
export function cardCredit(credits) {
  const list = (credits ?? []).filter((c) => typeof c === 'string' && c.trim());
  if (!list.length) return 'Origen de los datos: Renfe Operadora';
  const bases = [...new Set(list.map((c) => c.split(/ \(| · /)[0].trim()))];
  const licence = list.every((c) => c.includes('CC BY 4.0')) ? ' (CC BY 4.0; datos modificados)' : '';
  return bases.map((b) => b + licence).join(' · ');
}
const clipText = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

/**
 * La tarjeta de un mes, con la forma de una ShareCard (domain/compartir.js); null sin resumen o sin datos.
 * @param {ReturnType<typeof monthSummary>|null} summary
 * @param {{ lang?: 'es'|'en', current?: boolean }} [o]  current: es el mes en curso.
 */
export function monthShare(summary, { lang = 'es', current = false } = {}) {
  if (!summary || !(summary.totals?.samples > 0)) return null;
  const l = lang === 'en' ? 'en' : 'es';
  const locale = l === 'en' ? 'en-GB' : 'es-ES';
  const pct = new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const monthName = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.parse(`${summary.month}-15T12:00:00Z`));
  // «Del 10 al 30 de noviembre»: el mes sólo al final.
  const to = day.format(Date.parse(`${summary.to}T12:00:00Z`));
  let description = summary.from === summary.to
    ? say(l, 'El {day}, según el tiempo real de Renfe', { day: to })
    : say(l, 'Del {from} al {to}, según el tiempo real de Renfe', { from: Number(summary.from.slice(8)), to });
  if (current) description += ` (${say(l, 'mes en curso')})`;
  // Una línea corta por tipo, debajo de lo que se cuenta: la parte de las lecturas (una por tren y minuto) con retraso.
  const rows = [];
  for (const [mode, label] of CARD_MODES) {
    const m = summary.byMode.find((x) => x.mode === mode);
    if (!m?.samples || m.lateShare === null) continue;
    const approx = mode === 'cercanias' && summary.approxUntil ? ` (${say(l, 'aprox.')})` : '';
    rows.push(plain(say(l, '{mode}: {pct}', { mode: say(l, label), pct: pct.format(m.lateShare) })) + approx);
  }
  const details = rows.length ? [say(l, 'Parte del tiempo con {late} min o más de retraso:', { late: summary.lateMinutes }), ...rows] : [];
  const title = monthName[0].toUpperCase() + monthName.slice(1);
  const card = {
    kind: 'puntualidad',
    id: summary.month,
    kicker: say(l, 'Puntualidad de los trenes'),
    title,
    description: plain(description),
    details,
    color: CARD_COLOR,
    point: null,
    route: null,
    approx: false,
    // Lo que no es, en la línea de estado (gris): las cifras son un cálculo propio con datos de Renfe.
    status: { text: say(l, 'Cálculo de Radar España: no es la puntualidad oficial'), active: false },
    credit: clipText(cardCredit(summary.credits), 300),
    lang: l,
    path: monthPath(l, summary.month),
  };
  card.summary = clipText([card.description, ...details, card.status.text].join(' · '), 300);
  card.alt = clipText(say(l, 'Tarjeta de Radar España: {title}', { title: say(l, 'Puntualidad de los trenes en {month}', { month: monthName }) }), 200);
  card.version = shortHash(JSON.stringify([card.kicker, card.title, card.description, card.details, card.status, card.color, card.credit, card.lang]));
  return card;
}
