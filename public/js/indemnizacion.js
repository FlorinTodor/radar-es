// La lista en directo de la página «Indemnización por retraso» (/indemnizacion-por-retraso y /en/delay-compensation):
// los trenes de Renfe que, si llegaran a su destino con el retraso que llevan ahora, ya llegarían a un escalón
// (server/domain/indemnizacion.js), del que más retraso lleva al que menos. Cada página está escrita en su idioma, y la
// lista va en el de la página (no en el guardado de la web: una página en inglés no sale con la lista en español).
import { compensationFor } from '../../server/domain/indemnizacion.js';
import { sharePath } from '../../server/domain/compartir.js';
import { esc, vehicleTitle } from './format.js';
import { locale, t, tn, useLang } from './i18n.js';
import { nextStepText, shareText } from './indemnizacion-texto.js';

/** Cada cuánto se vuelve a pedir el directo (con la página a la vista). */
export const REFRESH_MS = 60_000;
/** Cuántos trenes se enseñan como mucho. */
export const MAX_SHOWN = 50;
/**
 * La atribución de los retrasos, tal cual en los dos idiomas (como las demás atribuciones de la web): los datos son de
 * Renfe (CC BY 4.0) y el porcentaje lo calcula el radar con ellos.
 */
export const RENFE_CREDIT = 'Origen de los datos: Renfe Operadora (CC BY 4.0; datos modificados).';

/** Los trenes que llegarían a un escalón, con lo que les correspondería: del que más retraso lleva al que menos. */
export function compensationRows(vehicles) {
  return (Array.isArray(vehicles) ? vehicles : [])
    .map((v) => ({ v, c: compensationFor(v) }))
    .filter((x) => x.c)
    .sort((a, b) => b.c.delay - a.c.delay || String(a.v.id).localeCompare(String(b.v.id)));
}

/**
 * La lista, en HTML. Cada tren enlaza a su ficha en el mapa (/vehiculo/<id>; desde la página en inglés, con ?lang=en).
 * @param {object[]} vehicles  los de /api/live
 * @param {{ generatedAt?: number, max?: number, lang?: string }} [o]
 */
export function liveListHtml(vehicles, { generatedAt = null, max = MAX_SHOWN, lang = 'es' } = {}) {
  const rows = compensationRows(vehicles);
  const at = Number.isFinite(generatedAt)
    ? ` ${t('Actualizado a las {time}.', { time: new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid', hourCycle: 'h23' }).format(generatedAt) })}`
    : '';
  const credit = `<p class="muted">${esc(RENFE_CREDIT)} ${esc(t('El porcentaje lo calcula Radar España.'))}${esc(at)}</p>`;
  if (!rows.length) return `<p class="muted">${esc(t('Ahora mismo ningún tren de Renfe lleva retraso suficiente para llegar a un escalón.'))}</p>${credit}`;
  const items = rows.slice(0, max).map(({ v, c }) => {
    const href = sharePath('vehiculo', v.id);
    const name = esc(vehicleTitle(v) || v.id);
    const route = v.origin || v.destination ? ` · ${esc(`${v.origin ?? '?'} → ${v.destination ?? '?'}`)}` : '';
    const next = nextStepText(c);
    return `<li>${href ? `<a href="${esc(lang === 'en' ? `${href}?lang=en` : href)}">${name}</a>` : name}${route}`
      + ` · ${esc(t('{n} min de retraso', { n: c.delay }))}: <strong>${esc(shareText(c))}</strong>`
      + `${next ? ` <span class="muted">(${esc(next)})</span>` : ''}</li>`;
  });
  const more = rows.length - items.length;
  return `<p>${esc(tn('{n} tren llegaría a un escalón si llegara así a su destino.', '{n} trenes llegarían a un escalón si llegaran así a su destino.', rows.length))}`
    + ` ${esc(t('Lo que podrías pedir es aproximado: depende de la causa del retraso y del retraso al llegar a la estación de destino de tu billete.'))}</p>`
    + `<ul class="comp-list">${items.join('')}</ul>`
    + (more > 0 ? `<p class="muted">${esc(t('…y {n} más.', { n: more }))}</p>` : '')
    + credit;
}

// ---------- En la página ----------
const box = typeof document !== 'undefined' ? document.getElementById('comp-live') : null;
if (box) {
  // El idioma de la página por su dirección (i18n.js ya habrá cambiado <html lang> si la web se guardó en el otro).
  const pageLang = location.pathname.startsWith('/en/') ? 'en' : 'es';
  await useLang(pageLang);
  document.documentElement.lang = pageLang;

  let timer = null;
  const load = async () => {
    try {
      const res = await fetch('/api/live');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      box.innerHTML = liveListHtml(data.vehicles, { generatedAt: data.generatedAt, lang: pageLang });
    } catch {
      box.innerHTML = `<p class="muted">${esc(t('No se han podido cargar los trenes ahora. Prueba dentro de un rato.'))}</p>`;
    } finally {
      box.setAttribute('aria-busy', 'false');
    }
  };
  const schedule = () => {
    clearInterval(timer);
    timer = document.visibilityState === 'visible' ? setInterval(load, REFRESH_MS) : null;
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') load();
    schedule();
  });
  await load();
  schedule();
}
