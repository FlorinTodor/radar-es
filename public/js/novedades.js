// «Explorar» (/explorar y /en/explore) reúne todo lo que tiene Radar España además del mapa. El botón «Explorar» del
// mapa lleva un punto mientras haya una novedad que este navegador aún no ha visto: al abrir la página, se apunta.
//
// Al añadir una función nueva a «Explorar»: su tarjeta, con la marca «Nuevo», en las dos páginas, y su fecha aquí.

/** El día de la última novedad de «Explorar» (AAAA-MM-DD). */
export const LATEST = '2026-12-04';
export const SEEN_KEY = 'radar-es:explorar-visto';
export const EXPLORE_PATH = Object.freeze({ es: '/explorar', en: '/en/explore' });

const browserStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // almacenamiento bloqueado
  }
};

/**
 * ¿Hay algo en «Explorar» que este navegador no ha visto? Sin almacenamiento, no: el punto no se podría quitar nunca.
 * @param {Pick<Storage, 'getItem'> | null} [storage]
 */
export function hasUnseen(storage = browserStorage()) {
  if (!storage) return false;
  try {
    return (storage.getItem(SEEN_KEY) ?? '') < LATEST;
  } catch {
    return false;
  }
}

/** Apunta que este navegador ya ha visto «Explorar» tal y como está hoy. */
export function markSeen(storage = browserStorage()) {
  try {
    storage?.setItem(SEEN_KEY, LATEST);
  } catch { /* almacenamiento lleno o bloqueado: el punto volverá a salir */ }
}
