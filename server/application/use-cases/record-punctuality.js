// Caso de uso: la puntualidad histórica de cada servicio y de cada línea, de cualquier tipo de vehículo cuyo
// operador publique su retraso (domain/puntualidad.js). Cada minuto toma las lecturas de los vehículos y las
// cancelaciones del momento; cada cuarto de hora (y al apagar) guarda una copia, y al arrancar la recupera.
import { createPunctualityBook } from '../../domain/puntualidad.js';
import { inForce } from '../../domain/model.js';
import { describeFollow } from '../../domain/seguir.js';
import { modeNoun } from '../../domain/modos.js';

/** Una fuente cuenta si su última lectura buena es de hace menos de esto: la de una caída no es nueva. */
export const FRESH_MS = 5 * 60_000;

/**
 * Lo guardado de una fuente que resultó no valer se olvida una vez al arrancar (domain/puntualidad.js, forgetSource):
 * - Euskotren, hasta el 4-12-2026: de los viajes de los que no sabe nada, su tiempo real da la hora del horario, y se
 *   contaba como un retraso de 0 (adapters/outbound/sources/gtfs-horario.js): todas sus líneas salían puntuales.
 */
export const FORGET = Object.freeze([{ source: 'euskotren', tag: '2026-12-euskotren-horario-como-retraso' }]);
const capitalized = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * @param {{ situation: import('../ports.js').SituationRepositoryPort, store: import('../ports.js').PunctualityStorePort,
 *           clock: import('../ports.js').ClockPort, log: import('../ports.js').LoggerPort,
 *           book?: ReturnType<typeof createPunctualityBook>, forget?: readonly { source: string, tag: string }[] }} deps
 *   book: el libro (para los tests, con otros topes). forget: lo que se olvida al arrancar (FORGET).
 */
export function makeRecordPunctuality({ situation, store, clock, log, book = createPunctualityBook(), forget = FORGET }) {
  let warnedFull = false;
  return {
    /** Las lecturas de este minuto: vehículos de fuentes al día, cancelaciones en vigor y recorridos acabados. */
    tick() {
      const now = clock.now();
      const fresh = new Set();
      for (const h of situation.health()) if (h.enabled && Number.isFinite(h.lastOk) && now - h.lastOk <= FRESH_MS) fresh.add(h.id);
      book.observe(situation.vehicles().filter((v) => fresh.has(v.source)), now);
      book.cancellations(situation.events().filter((e) => e.category === 'cancelacion' && inForce(e, now)), now);
      book.closeRuns(now);
      const { full } = book.stats();
      if ((full.services || full.lines) && !warnedFull) {
        warnedFull = true;
        log.warn('[puntualidad] la tabla de servicios o de líneas está llena: lo nuevo no se guarda hasta que se libere sitio');
      }
    },

    /**
     * La puntualidad de un servicio o de una línea, con su nombre y la atribución de su fuente; null si el
     * radar no tiene nada de esa clave.
     * @param {string} key
     */
    report(key) {
      const r = book.report(key, clock.now());
      if (!r) return null;
      const source = situation.health().find((h) => h.id === r.source);
      const license = source ? source.operatorLicenses?.[r.operator] ?? source.license ?? source.name ?? null : null;
      return {
        ...r,
        // «Avant 08058», «Cercanías C5 · Renfe (Madrid)», «AVE · Renfe» (domain/seguir.js).
        name: describeFollow(key, { ...r, modeLabel: r.mode ? capitalized(modeNoun(r.mode)) : null }),
        credit: license,
        note: `Retrasos que publica ${r.operator ?? 'su operador'} en su tiempo real; datos modificados: el radar se queda con el último de cada `
          + `recorrido y los cuenta por día (${r.lateMinutes} min o más, tarde).`,
      };
    },

    /**
     * Lo guardado de los días `from` a `to` (números de día), sumado por línea y por servicio, y el primer día que se
     * guardó algo: para el resumen de un mes (caso de uso monthly-punctuality).
     */
    period: (from, to) => book.period(from, to),
    /** El primer día que se guardó algo (número de día), o null si aún nada. */
    since: () => book.stats().since || null,

    /** Guarda una copia (nunca rechaza: el almacén registra si no puede). */
    save: () => store.save(book.snapshot()),

    /**
     * Antes de la primera lectura: lo guardado, si vale, sin lo que haya que olvidar (FORGET). También sin copia: así
     * la primera que se guarde ya lleva lo olvidado y no se olvida lo nuevo.
     */
    async restore() {
      const saved = await store.load();
      const ok = saved ? book.restore(saved) : false;
      if (saved) {
        const s = book.stats();
        if (ok) log.info(`[puntualidad] recuperados ${s.services} servicios y ${s.lines} líneas`);
        else log.warn('[puntualidad] la copia guardada no vale (otra versión): se empieza de cero');
      }
      for (const { source, tag } of forget) {
        const n = book.forgetSource(source, tag);
        if (n) log.info(`[puntualidad] olvidado lo guardado de ${source} (${n} claves): ${tag}`);
      }
      return ok;
    },
  };
}
