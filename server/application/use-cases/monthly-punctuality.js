// Caso de uso: la puntualidad de cada mes (las páginas /puntualidad y /puntualidad/AAAA-MM; domain/puntualidad-mes.js),
// a partir de lo que guarda la puntualidad de cada día (caso de uso record-punctuality).
// - El mes en curso se calcula con sus días ya acabados (hoy no cuenta). Sólo cambia al acabar un día, así que se rehace
//   como mucho dos veces al día: al cambiar de día y cuando ya han llegado los trenes que salieron el día anterior
//   (CLOSE_AFTER_MS después de la medianoche).
// - Un mes acabado se calcula y se guarda en disco una sola vez, cuando han llegado los trenes que salieron su último día
//   (CLOSE_AFTER_MS): así sigue cuando la puntualidad de sus días ya no se guarde (sólo los últimos KEEP_DAYS días).
//   Hasta entonces (las primeras horas del día 1) se calcula como el en curso, sin guardarlo.
// Sólo entran las fuentes de `sources` (las que se ha comprobado que dan un retraso que se puede medir): las demás que
// publican retraso se citan en la página como fuera de la clasificación (`excluded`).
import { KEEP_DAYS, RUN_END_MS, RUN_GAP_MS, dayIso, madridDay } from '../../domain/puntualidad.js';
import { SUMMARY_VERSION, isMonth, monthDays, monthOfDay, monthShare, monthSummary } from '../../domain/puntualidad-mes.js';

/**
 * Un día se da por cerrado cuando pasa esto de su medianoche: los recorridos que salieron antes de las 24:00 ya han
 * llegado (los de noche, de madrugada) y se han dado por acabados (RUN_END_MS sin verse). Un tren que se siguiera
 * viendo después contaría su retraso de hasta entonces.
 */
export const CLOSE_AFTER_MS = RUN_GAP_MS + RUN_END_MS + 45 * 60_000;
const CLOSED_CACHE_MAX = 24;
const LIVE_CACHE_MAX = 4;

/**
 * @param {{ punctuality: { period: (from: number, to: number) => { lines: object[], services: object[], since: number|null },
 *           since?: () => number|null },
 *           store: import('../ports.js').MonthStorePort, health: () => object[], clock: import('../ports.js').ClockPort,
 *           log: import('../ports.js').LoggerPort, sources: Iterable<string> }} deps
 *   punctuality: el caso de uso record-punctuality; health: el estado de las fuentes (su nombre y su licencia); sources: los
 *   ids de las fuentes que entran.
 */
export function makeMonthlyPunctuality({ punctuality, store, health, clock, log, sources }) {
  const allowed = new Set(sources);
  let saved = new Set(); // meses guardados en disco
  const closed = new Map(); // mes → resumen guardado (los que se han pedido)
  const live = new Map(); // mes → { stamp, summary }: el en curso y el anterior mientras no se cierra
  const closing = new Map(); // mes → promesa de su cierre (un cierre a la vez por mes)
  const empty = new Map(); // mes → stamp en que se vio sin datos (no se recalcula en cada petición)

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
  /** Lo que cambia el resumen de un mes sin guardar: el día, y si ya ha llegado lo que salió el día anterior. */
  const stampOf = (now) => `${madridDay(now)}|${madridDay(now - CLOSE_AFTER_MS)}`;
  const currentMonth = () => monthOfDay(madridDay(clock.now()));

  const keep = (map, max, key, value) => {
    map.delete(key);
    map.set(key, value);
    while (map.size > max) map.delete(map.keys().next().value);
  };

  /** El de un mes sin guardar (el en curso o el anterior aún sin cerrar), desde el memo mientras no cambie su día. */
  function liveSummary(month, from, to, now) {
    const stamp = `${stampOf(now)}|${from}|${to}`;
    const hit = live.get(month);
    if (hit?.stamp === stamp) return hit.summary;
    const summary = from <= to ? compute(month, from, to) : null; // el día 1 aún no ha acabado ningún día del mes
    keep(live, LIVE_CACHE_MAX, month, { stamp, summary });
    return summary;
  }

  /** El guardado de un mes, si se puede leer y es de esta versión. */
  async function loadSaved(month) {
    if (closed.has(month)) return closed.get(month);
    const summary = await store.load(month);
    if (summary?.version === SUMMARY_VERSION && summary.month === month) {
      keep(closed, CLOSED_CACHE_MAX, month, summary);
      return summary;
    }
    if (summary) log.warn(`[puntualidad] el resumen guardado de ${month} no es de esta versión: no se usa`);
    return null;
  }

  /** Calcula y guarda un mes acabado (un cierre a la vez por mes). null si no tiene datos. */
  function close(month, from, to, now) {
    if (closing.has(month)) return closing.get(month);
    const job = (async () => {
      const summary = compute(month, from, to);
      if (!summary.totals.samples && !summary.totals.cancelled) {
        empty.set(month, stampOf(now));
        return null;
      }
      // Si no se ha podido guardar, sigue en memoria y el tick de cada hora vuelve a intentarlo.
      if (await store.save(summary)) saved.add(month);
      keep(closed, CLOSED_CACHE_MAX, month, summary);
      live.delete(month);
      return summary;
    })().finally(() => closing.delete(month));
    closing.set(month, job);
    return job;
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
    if (month === thisMonth) return liveSummary(month, range(month, today).from, today - 1, now);
    if (saved.has(month)) {
      const found = await loadSaved(month);
      if (found) return found;
    }
    if (closed.has(month)) return closed.get(month);
    const { from, to } = range(month, today);
    if (from > to) return null;
    if (!isClosable(month, now)) return liveSummary(month, from, to, now);
    if (empty.get(month) === stampOf(now)) return null;
    return close(month, from, to, now);
  }

  return {
    summary,

    /**
     * La tarjeta para compartir de un mes (domain/puntualidad-mes.js, monthShare), o null si no tiene resumen.
     * @param {string} month
     * @param {'es'|'en'} [lang]
     */
    async card(month, lang = 'es') {
      return monthShare(await summary(month), { lang, current: month === currentMonth() });
    },

    currentMonth,
    /** Hoy («AAAA-MM-DD») en Madrid. */
    today: () => dayIso(madridDay(clock.now())),
    /** ¿Está ya guardado (no cambia más)? */
    isFinal: (month) => saved.has(month),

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
     * anterior, en la madrugada del día 1; o uno que no se pudo guardar).
     */
    async tick() {
      const now = clock.now();
      const today = madridDay(now);
      const thisMonth = monthOfDay(today);
      const first = firstKept(today);
      if (!Number.isFinite(first)) return;
      for (let m = monthOfDay(first); m < thisMonth; m = monthOfDay(monthDays(m).to + 1)) {
        if (saved.has(m) || !isClosable(m, now) || empty.get(m) === stampOf(now)) continue;
        const { from, to } = range(m, today);
        if (from > to) continue;
        const done = await close(m, from, to, now);
        if (done && saved.has(m)) log.info(`[puntualidad] resumen de ${m} guardado (del ${done.from} al ${done.to})`);
      }
    },

    /** Al arrancar: los meses ya guardados. */
    async restore() {
      saved = new Set(await store.months());
      if (saved.size) log.info(`[puntualidad] ${saved.size} meses guardados`);
    },
  };
}
