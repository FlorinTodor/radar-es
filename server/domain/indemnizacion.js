// ¿Cuánto te devuelven? Lo que se podría pedir a Renfe del billete si un tren llega con un retraso, por su tipo de tren:
// sus compromisos de puntualidad y, por debajo de todos, el mínimo que obliga la ley europea. Puro: sin red, ni reloj, ni
// disco. Lo usan el servidor (la tarjeta de compartir, el bot) y el navegador (la ficha del tren y la página que lo
// explica, /indemnizacion-por-retraso), por eso sólo importa módulos que también se sirven al navegador.
//
// Fuentes, consultadas el 3-12-2026 (RULES_CHECKED; ver docs/indemnizaciones.md):
// - Reglamento (UE) 2021/782, art. 19: el 25 % del precio con 60 a 119 minutos y el 50 % con 120 o más. Es el suelo:
//   ninguna regla da menos.
// - renfe.com, «Compromiso de puntualidad». Renfe dice «igual o superior a 60 minutos» (≥ 60) y «superior a 90»,
//   «superior a 15»… (≥ 91, ≥ 16): con el retraso en minutos enteros, el escalón es el primer minuto que lo cumple.
// - Rodalies de Catalunya (Devolució Xpress) y Cercanías de Valencia (Devolución Exprés, renfe.com, «Normativa»): un
//   viaje gratis con más de 15 minutos, si el retraso es imputable a la operación. Es en lugar del dinero, no además:
//   quien lo elige renuncia a la devolución en metálico (Valencia) y no se acumula con otras indemnizaciones (Rodalies).
//
// Lo que cuenta es el retraso al llegar a la estación de destino del billete, no el de ahora: el radar sólo puede
// decir lo que pasaría si el tren llegara así (por eso siempre «aprox.»). Y no sabe la causa del retraso, que puede
// dejarlo fuera (art. 19.10 del reglamento, o las limitaciones de velocidad de Adif en el compromiso de Renfe): eso lo
// explica la página, no se deduce aquí.
import { parseFollowKey } from './seguir.js';

/** El día en que se comprobaron las reglas en sus fuentes. */
export const RULES_CHECKED = '2026-12-03';

/** La página que lo explica, en cada idioma. */
export const PAGE_PATH = Object.freeze({ es: '/indemnizacion-por-retraso', en: '/en/delay-compensation' });

/** La dirección de la página en un idioma, a partir de la web («https://radarespana.es»). */
export function pageUrl(webUrl, lang = 'es') {
  const path = PAGE_PATH[lang] ?? PAGE_PATH.es;
  try {
    return new URL(path, webUrl).href;
  } catch {
    return path;
  }
}

/** Un escalón: desde `min` minutos de retraso, el `share` % del billete o, con `free`, un viaje gratis (su nombre). */
const pct = (min, share) => Object.freeze({ min, share });
const free = (min, name) => Object.freeze({ min, share: 0, free: name });

/** El mínimo de la UE (Reglamento (UE) 2021/782, art. 19.1). */
const EU_STEPS = Object.freeze([pct(60, 25), pct(120, 50)]);

/**
 * Los escalones de una regla con el mínimo de la UE por debajo: un escalón de la UE sólo entra si da más que lo que ya
 * se tenía con ese retraso (con las reglas de Renfe de hoy nunca hace falta, pero si una cambiara no daría menos).
 */
function withEuFloor(steps) {
  const all = [...steps, ...EU_STEPS.map((s) => ({ ...s, eu: true }))].sort((a, b) => a.min - b.min || a.share - b.share);
  const out = [];
  let best = 0;
  for (const s of all) {
    if (s.free) {
      if (!best) out.push(s);
      continue;
    }
    if (s.share <= best) continue;
    best = s.share;
    const { eu, ...step } = s;
    out.push(Object.freeze(step));
  }
  // Dos escalones en el mismo minuto: el que da más.
  return Object.freeze(out.filter((s, i) => out[i + 1]?.min !== s.min));
}

const rule = (id, who, steps, { minimum = false } = {}) => Object.freeze({ id, who, minimum, steps: minimum ? steps : withEuFloor(steps) });

/**
 * Las reglas, por su id. `who`: a quien se pide; `minimum`: sólo el mínimo de la UE (el radar no puede saber más de ese
 * tren), así que puede ser más: se enseña como «al menos».
 */
export const RULES = Object.freeze({
  // AVE, Avlo, AVE Euromed (antes Euromed), Intercity y Alvia (que Renfe junta con Intercity desde el 13-11-2026).
  ave: rule('ave', 'Renfe', [pct(60, 50), pct(91, 100)]),
  avant: rule('avant', 'Renfe', [pct(16, 50), pct(31, 100)]),
  // Regional, y desde el 13-11-2026 también Media Distancia, Regional Exprés y Proximidad.
  regional: rule('regional', 'Renfe', [pct(31, 25), pct(46, 50), pct(61, 100)]),
  cercanias: rule('cercanias', 'Renfe', [pct(60, 50), pct(91, 100)]),
  // En el núcleo de Valencia, la Devolución Exprés: un billete sencillo gratis con más de 15 minutos, en lugar del dinero.
  'cercanias-valencia': rule('cercanias-valencia', 'Renfe', [free(16, 'Devolución Exprés'), pct(60, 50), pct(91, 100)]),
  // La Devolució Xpress (viaje gratis) o, con más retraso, el dinero: una de las dos.
  rodalies: rule('rodalies', 'Rodalies', [free(16, 'Devolució Xpress'), pct(31, 50), pct(61, 100)]),
  // Trencelta, Avant Exprés y cualquier otro: el mínimo de la UE. Y AVE Internacional (España-Francia): Renfe da
  // reglas por tramo (el interior español como AVE; el francés y el internacional, desde 30 minutos), pero el radar no
  // sabe en qué tramo se produjo el retraso, así que sólo enseña el mínimo de la UE, que puede ser más.
  ue: rule('ue', 'Renfe', EU_STEPS, { minimum: true }),
});

// Los productos de Renfe (como los nombra adapters/outbound/sources/renfe.js), sin tildes ni mayúsculas.
const PRODUCT_RULE = new Map([
  ['ave', 'ave'], ['avlo', 'ave'], ['ave euromed', 'ave'], ['euromed', 'ave'], ['intercity', 'ave'], ['alvia', 'ave'],
  ['avant', 'avant'],
  ['regional', 'regional'], ['media distancia', 'regional'], ['regional expres', 'regional'], ['proximidad', 'regional'],
]);
const plain = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Las fuentes y los tipos de tren a los que se aplica: los trenes de Renfe (no sus autobuses). */
const RENFE_SOURCES = new Set(['renfe-ld', 'renfe-cercanias']);
const TRAIN_MODES = new Set(['av', 'ld', 'md', 'cercanias']);

/** El núcleo de Cercanías de un vehículo, por la clave de su línea («l-renfe-Valencia-C1» → «Valencia»); null si no tiene. */
function scopeOf(v) {
  for (const key of Array.isArray(v.follow) ? v.follow : []) {
    const parsed = parseFollowKey(key);
    if (parsed?.kind === 'linea') return parsed.parts.length > 1 ? parsed.parts[0] : null;
  }
  return null;
}

/** La regla de un tren de Renfe (sin mirar su retraso). */
export function ruleFor(v) {
  if (v.mode === 'cercanias') {
    const service = plain(v.service);
    if (service === 'rodalies') return RULES.rodalies;
    if (service === 'cercanias') return scopeOf(v) === 'Valencia' ? RULES['cercanias-valencia'] : RULES.cercanias;
    return RULES.ue;
  }
  return RULES[PRODUCT_RULE.get(plain(v.service)) ?? 'ue'];
}

/**
 * Lo que se podría pedir a Renfe si el tren llegara a su destino con el retraso que lleva ahora, o null si no llega a ningún
 * escalón o no se puede saber: sólo trenes de Renfe (no sus autobuses), con el retraso que publica Renfe (no uno
 * estimado por su horario).
 * @param {object} v  un vehículo de /api/live (source, operator, mode, service, follow, delay, estimated, stopped, current,
 *   destination)
 * @returns {{ delay: number, rule: object, reached: { min: number, share: number, free?: string },
 *             next: { min: number, share: number, free?: string }|null, alternative: { min: number, free: string }|null }|null}
 *   delay: el retraso en minutos enteros; reached: el escalón al que llega; next: el siguiente, si hay; alternative: con
 *   un porcentaje, el viaje gratis que se puede pedir en su lugar (Valencia y Rodalies), si llega a él
 */
export function compensationFor(v) {
  if (!v || v.operator !== 'Renfe' || !RENFE_SOURCES.has(v.source) || !TRAIN_MODES.has(v.mode)) return null;
  if (v.estimated || !Number.isFinite(v.delay)) return null;
  // Ya parado en la estación de su destino: ha llegado, y su retraso de ahora ya no es el de su llegada (Renfe sigue
  // sumando un minuto por minuto a los Cercanías que esperan en su estación final; ver domain/puntualidad.js).
  if (v.stopped === true && typeof v.current === 'string' && v.current !== '' && v.current === v.destination) return null;
  const delay = Math.round(v.delay);
  const r = ruleFor(v);
  let at = -1;
  r.steps.forEach((s, i) => {
    if (delay >= s.min) at = i;
  });
  if (at < 0) return null;
  const reached = r.steps[at];
  const free = r.steps.find((s) => s.free);
  const alternative = !reached.free && free && delay >= free.min ? free : null;
  return { delay, rule: r, reached, next: r.steps[at + 1] ?? null, alternative };
}
