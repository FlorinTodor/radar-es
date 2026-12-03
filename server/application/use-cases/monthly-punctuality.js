// Caso de uso: la puntualidad de cada mes (las páginas /puntualidad y /puntualidad/AAAA-MM; domain/puntualidad-mes.js),
// a partir de lo que guarda la puntualidad de cada día (caso de uso record-punctuality).
// - El mes en curso se calcula con sus días ya acabados (hoy no cuenta) y se rehace como mucho cada CURRENT_TTL_MS.
// - Un mes acabado se calcula una sola vez, cuando han llegado los trenes que salieron su último día (CLOSE_AFTER_MS), y
//   se guarda en disco: así sigue cuando la puntualidad de sus días ya no se guarde (sólo los últimos KEEP_DAYS días).
// Sólo entran las fuentes de `sources` (las que se ha comprobado que dan un retraso que se puede medir): las demás que
// publican retraso se citan en la página como fuera de la clasificación (`excluded`).
import { KEEP_DAYS, RUN_END_MS, RUN_GAP_MS, dayIso, madridDay } from '../../domain/puntualidad.js';
import { isMonth, monthDays, monthOfDay, monthShare, monthSummary } from '../../domain/puntualidad-mes.js';

/** Cada cuánto se rehace el resumen del mes en curso (sólo cambia una vez al día, al acabar un día). */
export const CURRENT_TTL_MS = 30 * 60_000;
/**
 * Un día está cerrado cuando pasa esto de su medianoche: un recorrido que salió antes de las 24:00 cuenta en ese día, y
 * acaba como mucho RUN_GAP_MS después de su última lectura (más RUN_END_MS en darlo por acabado).
 */
export const CLOSE_AFTER_MS = RUN_GAP_MS + RUN_END_MS + 45 * 60_000;
const CLOSED_CACHE_MAX = 24;

/**
 * @param {{ punctuality: { period: (from: number, to: number) => { lines: object[], services: object[], since: number|null } },
 *           store: import('../ports.js').MonthStorePort, health: () => object[], clock: import('../ports.js').ClockPort,
 *           log: import('../ports.js').LoggerPort, sources: Iterable<string> }} deps
 *   punctuality: el caso de uso record-punctuality; health: el estado de las fuentes (su nombre y su licencia); sources: los
 *   ids de las fuentes que entran.
 */
export function makeMonthlyPunctuality({ punctuality, store, health, clock, log, sources }) {
  const allowed = new Set(sources);
  let saved = new Set(); // meses guardados en disco
  const closed = new Map(); // mes → resumen (de los guardados que se han pedido)
  let current = null; // { month, at, summary }

  // La atribución de una fuente, como en la ficha de puntualidad: la de su operador si agrupa a varios.
  const creditOf = (h, operator) => h?.operatorLicenses?.[operator] ?? h?.license ?? h?.name ?? null;

  /** El resumen de los días `from` a `to` de un mes (ya recortados a lo que hay guardado). */
  function compute(month, from, to) {
    const period = punctuality.period(from, to);
    const first = Math.max(from, period.since ?? from);
    const byId = new Map(health().map((h) => [h.id, h]));
    const credits = new Set();
    const excluded = new Map();
    for (const l of period.lines) {
      if (!l.samples) continue;
      if (allowed.has(l.source)) {
        const credit = creditOf(byId.get(l.source), l.operator);
        if (credit) credits.add(credit);
      } else if (l.source && !excluded.has(l.source)) {
        excluded.set(l.source, { source: l.source, name: byId.get(l.source)?.name ?? l.operator ?? l.source });
      }
    }
    return monthSummary(period, {
      month, from: first, to, sources: allowed, credits: [...credits].sort(),
      excluded: [...excluded.values()].sort((a, b) => a.name.localeCompare(b.name)),
    });
  }

  /** El primer día que la puntualidad de cada día aún guarda y del que tiene algo. */
  const firstKept = (today) => Math.max(today - KEEP_DAYS + 1, punctuality.since?.() ?? -Infinity);

  /** Lo que guarda la puntualidad de cada día de un mes: desde el primer día que aún se guarda. */
  function range(month, today) {
    const days = monthDays(month);
    return { from: Math.max(days.from, firstKept(today)), to: days.to };
  }

  const isClosable = (month, now) => monthDays(month).to < madridDay(now - CLOSE_AFTER_MS);

  function remember(summary) {
    closed.set(summary.month, summary);
    while (closed.size > CLOSED_CACHE_MAX) closed.delete(closed.keys().next().value);
  }

  /**
   * El resumen de un mes («AAAA-MM»): el en curso, con sus días acabados; uno acabado, el guardado (o, si no se guardó
   * pero sus días siguen guardados, calculado y guardado ahora). null si no es un mes o no hay nada de él.
   * @param {string} month
   */
  async function summary(month) {
    if (!isMonth(month)) return null;
    const now = clock.now();
    const today = madridDay(now);
    const thisMonth = monthOfDay(today);
    if (month > thisMonth) return null;
    if (month === thisMonth) {
      if (current?.month === month && now - current.at < CURRENT_TTL_MS) return current.summary;
      const { from } = range(month, today);
      // El día 1 aún no ha acabado ningún día del mes: no hay nada que enseñar.
      const result = from <= today - 1 ? compute(month, from, today - 1) : null;
      current = { month, at: now, summary: result };
      return result;
    }
    if (closed.has(month)) return closed.get(month);
    if (saved.has(month)) {
      const result = await store.load(month);
      if (result) remember(result);
      return result;
    }
    // Sin guardar, con sus días aún guardados: si ya se puede cerrar, se calcula y se guarda; si no (las primeras horas
    // del día 1, mientras llegan los trenes de su último día), se calcula como el en curso, sin guardarlo.
    const { from, to } = range(month, today);
    if (from > to) return null;
    if (!isClosable(month, now)) {
      if (current?.month === month && now - current.at < CURRENT_TTL_MS) return current.summary;
      current = { month, at: now, summary: compute(month, from, to) };
      return current.summary;
    }
    const result = compute(month, from, to);
    if (!result.totals.samples && !result.totals.cancelled) return null;
    await store.save(result);
    saved.add(month);
    remember(result);
    return result;
  }

  /** El mes en curso («AAAA-MM») en Madrid. */
  const currentMonth = () => monthOfDay(madridDay(clock.now()));

  return {
    summary,

    /**
     * La tarjeta para compartir de un mes (domain/puntualidad-mes.js, monthShare), o null si no tiene resumen.
     * @param {string} month
     * @param {'es'|'en'} [lang]
     */
    async card(month, lang = 'es') {
      const found = await summary(month);
      return monthShare(found, { lang, current: month === currentMonth() });
    },

    currentMonth,
    /** Hoy («AAAA-MM-DD») en Madrid. */
    today: () => dayIso(madridDay(clock.now())),

    /** Los meses que tienen resumen (guardados, los acabados cuyos días siguen guardados y el en curso si ya acabó algún día), en orden. */
    months() {
      const now = clock.now();
      const today = madridDay(now);
      const out = new Set(saved);
      const thisMonth = monthOfDay(today);
      const first = firstKept(today);
      if (!Number.isFinite(first) || first >= today) return [...out].sort();
      for (let m = monthOfDay(first); m <= thisMonth; m = monthOfDay(monthDays(m).to + 1)) {
        // El en curso, desde que ha acabado su primer día; los acabados, siempre (el anterior, aunque aún no se haya cerrado).
        if (m !== thisMonth || today > monthDays(m).from) out.add(m);
      }
      return [...out].sort();
    },

    /**
     * Cada hora: cierra y guarda los meses acabados que aún no lo están y cuyos días siguen guardados (normalmente, el
     * anterior, en la madrugada del día 1).
     */
    async tick() {
      const now = clock.now();
      const today = madridDay(now);
      const thisMonth = monthOfDay(today);
      const first = firstKept(today);
      if (!Number.isFinite(first)) return;
      for (let m = monthOfDay(first); m < thisMonth; m = monthOfDay(monthDays(m).to + 1)) {
        if (saved.has(m) || !isClosable(m, now)) continue;
        const done = await summary(m);
        if (done) log.info(`[puntualidad] resumen de ${m} guardado (del ${done.from} al ${done.to})`);
      }
    },

    /** Al arrancar: los meses ya guardados. */
    async restore() {
      saved = new Set(await store.months());
      if (saved.size) log.info(`[puntualidad] ${saved.size} meses guardados`);
    },
  };
}
