// El mapa pequeño de «Explorar»: España con los trenes, metros y tranvías de ahora, que al pulsarlo vuelve al mapa en
// directo. No se mueve ni se acerca (interactive: false): encima va un enlace que lo tapa entero, y sólo el botón de
// las atribuciones queda por encima de él (style.css). Si el navegador no puede dibujar el mapa (sin WebGL), queda el
// enlace con su fondo.
import { STATUS, delayClass } from './format.js';
import { t } from './i18n.js';
import { STYLE, attribution, hideMissingBasemapImages, spanishLabels } from './mapa-base.js';

/** Cada cuánto se vuelven a pedir los vehículos, con la página a la vista. */
export const REFRESH_MS = 30_000;
/** La península y Baleares, como al abrir el mapa en directo (Canarias queda fuera). */
export const BOUNDS = [[-9.6, 35.9], [4.4, 43.9]];
/** Margen al encuadrar: abajo, el sitio del letrero «Volver al mapa en directo», para que no tape el sur. */
const PADDING = { top: 8, right: 8, bottom: 44, left: 8 };
/** Cuánto se ve desplegada la atribución al cargar, antes de plegarse en su botón (i). */
export const ATTRIBUTION_MS = 6_000;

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
      attributionControl: { compact: true, customAttribution: attribution() },
      locale: {
        'Map.Title': t('Mapa'),
        'AttributionControl.ToggleAttribution': t('Mostrar u ocultar las atribuciones'),
      },
    });
  } catch {
    container.closest('.minimapa')?.classList.add('sin-mapa');
    return null;
  }
  hideMissingBasemapImages(map);
  // La atribución sale desplegada al cargar, como en el mapa en directo en el móvil, que la pliega en su botón (i) al
  // mover el mapa. Este no se mueve, y desplegada taparía medio mapa: se pliega sola a los pocos segundos.
  setTimeout(() => container.querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show'), ATTRIBUTION_MS);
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
