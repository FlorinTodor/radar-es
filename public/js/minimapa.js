// El mapa pequeño de «Explorar»: España con los trenes, metros y tranvías de ahora, que al pulsarlo vuelve al mapa en
// directo. No se mueve ni se acerca (interactive: false) y encima va un enlace que lo tapa entero. Sus atribuciones no
// van dentro (el control de MapLibre, desplegado, tapaba el mapa entero): van debajo, en una línea, y sólo las de lo que
// pinta, el mapa base y los vehículos (miniMapCredits). Si el navegador no puede dibujar el mapa (sin WebGL), queda el
// enlace con su fondo.
import { STATUS, delayClass } from './format.js';
import { t } from './i18n.js';
import { BASEMAP_CREDIT, STYLE, hideMissingBasemapImages, spanishLabels, vehicleAttribution } from './mapa-base.js';

/** Cada cuánto se vuelven a pedir los vehículos, con la página a la vista. */
export const REFRESH_MS = 30_000;
/** La península y Baleares, como al abrir el mapa en directo (Canarias queda fuera). */
export const BOUNDS = [[-9.6, 35.9], [4.4, 43.9]];
/** Margen al encuadrar: abajo, el sitio del letrero «Volver al mapa en directo», para que no tape el sur. */
const PADDING = { top: 8, right: 8, bottom: 44, left: 8 };

const EMPTY = { type: 'FeatureCollection', features: [] };

/**
 * Los vehículos de /api/live como puntos, con su clase de retraso (la misma que en el mapa en directo) y si su posición
 * es estimada (según su horario): esos van sin color de retraso y más apagados.
 */
export function vehiclePoints(live) {
  const features = [];
  for (const v of Array.isArray(live?.vehicles) ? live.vehicles : []) {
    if (!Number.isFinite(v?.lon) || !Number.isFinite(v?.lat)) continue;
    const est = v.estimated === true;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [v.lon, v.lat] },
      properties: { c: est ? 0 : delayClass(v), est },
    });
  }
  return { type: 'FeatureCollection', features };
}

/**
 * Las atribuciones del mapa pequeño, para la línea de debajo: la del mapa base y las de los datos de los vehículos, con
 * el enlace a todas las fuentes al final.
 */
export function miniMapCredits() {
  const [sourcesLink, ...vehicles] = vehicleAttribution();
  return [BASEMAP_CREDIT, ...vehicles, sourcesLink].join(' · ');
}

/**
 * Dibuja el mapa pequeño en `container`. Devuelve el mapa, o null si no se ha podido (sin WebGL o sin MapLibre).
 * @param {HTMLElement} container
 */
export async function miniMap(container) {
  if (!container) return null;
  let map;
  try {
    const maplibregl = await import('/vendor/maplibre/maplibre-gl.mjs');
    map = new maplibregl.Map({
      container,
      style: STYLE,
      bounds: BOUNDS,
      fitBoundsOptions: { padding: PADDING },
      interactive: false,
      attributionControl: false, // van debajo del mapa (miniMapCredits)
      locale: { 'Map.Title': t('Mapa') },
    });
  } catch {
    container.closest('.minimapa')?.classList.add('sin-mapa');
    return null;
  }
  hideMissingBasemapImages(map);
  // Con otro ancho (al girar el móvil) se vuelve a encuadrar España entera.
  map.on('resize', () => map.fitBounds(BOUNDS, { padding: PADDING, animate: false }));

  let timer = null;
  const load = async () => {
    clearTimeout(timer);
    try {
      const res = await fetch('/api/live');
      if (res.ok) map.getSource('vehicles')?.setData(vehiclePoints(await res.json()));
    } catch { /* sin red: se queda lo que había y se vuelve a probar */ }
    if (!document.hidden) timer = setTimeout(load, REFRESH_MS);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(timer);
    else load();
  });

  map.on('load', () => {
    spanishLabels(map);
    map.addSource('vehicles', { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: 'vehicles', type: 'circle', source: 'vehicles',
      paint: {
        'circle-radius': 2,
        'circle-color': ['match', ['get', 'c'], 1, STATUS.good, 2, STATUS.warning, 3, STATUS.serious, 4, STATUS.critical, STATUS.none],
        'circle-opacity': ['case', ['get', 'est'], 0.45, 0.95],
      },
    });
    load();
  });
  return map;
}
