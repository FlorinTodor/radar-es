import * as maplibregl from '/vendor/maplibre/maplibre-gl.mjs';
import { DELAY_CLASSES, MODE_LABEL, SEVERITY_LABEL, STATUS, esc, fmtDataTime, fmtDate, fmtDateTime, fmtDelay, fmtLocalHour, fmtTime, creditHtml, photoTitleOf, safeUrl, timeAgo, vehicleTitle } from './format.js';
import { PICTOS, pictoFor, vehicleImage } from './icons.js';
import { headingAlong, matchTrack, pathBetween } from './track-match.js';
import { STOP_SPACE_PX, stopLabelLayout, stopSpaceLayout, stopTipHtml, stopsCollection, stopsListHtml, tripFramePoints } from './trip-stops.js';
import { followControls } from './siguiendo.js';
import { modeNoun } from '../../server/domain/modos.js';
import { punctualitySlot } from './puntualidad.js';
import { telegramFollow, telegramRoad } from './avisar.js';
import { shareButton } from './compartir.js';
import { compensationFor } from '../../server/domain/indemnizacion.js';
import { compensationHtml } from './indemnizacion-texto.js';
import { locale, t, tn, tx } from './i18n.js';

const STYLE = 'https://tiles.openfreemap.org/styles/dark';
// Iconos que el estilo pide y su sprite no tiene (ver styleimagemissing en createMap). Sólo esos: uno de los
// nuestros que faltara es un error de verdad y tiene que verse.
const BASEMAP_IMAGE = /^(circle-11|wood-pattern)$/;
const FONT = ['Noto Sans Regular'];
const ANIM_MS = 1500;
const MAX_ANIM_DEG = 0.2; // saltos mayores (cambio de servicio, GPS erróneo) no se animan

const EMPTY = { type: 'FeatureCollection', features: [] };
// Fuentes cuyos vehículos traen su trazado (`shape`) y el final de su viaje (`end`) → red del catálogo de trazados.
const ROUTE_NETWORK = { 'renfe-cercanias': 'Cercanías Renfe', 'metro-bilbao': 'Metro Bilbao' };
// Fuentes que no dicen el trazado de su viaje, pero sí su línea y dónde acaba: vale el trazado de su
// línea que pase por el tren y por su final (en FGC, las líneas con ramales tienen varios).
const LINE_NETWORK = { fgc: 'FGC' };
// Posiciones reales cuya licencia pide no alterar el contenido (Open Data Euskadi): su recorrido reciente
// se dibuja con las posiciones tal y como llegan, sin llevarlas al trazado.
const AS_PUBLISHED = new Set(['metro-bilbao']);
const SEV_COLORS = { 'muy alta': STATUS.critical, alta: STATUS.serious, media: STATUS.warning, baja: STATUS.none };
const IS_EST = ['==', ['get', 'est'], 1];
const NOT_EST = ['!=', ['get', 'est'], 1];
// Las placas miden 32 px a tamaño 1: ~13 px a escala de país y ~27 px de cerca (autobuses, algo menos).
const ICON_SIZE = ['interpolate', ['linear'], ['zoom'],
  5, ['match', ['get', 'mode'], 'bus', 0.32, 0.42],
  8, ['match', ['get', 'mode'], 'bus', 0.48, 0.6],
  12, 0.85,
  15, 1];
// Anillos (alerta, selección) un poco más grandes que la placa.
const RING_RADIUS = ['interpolate', ['linear'], ['zoom'], 5, 10, 8, 14, 12, 18, 15, 21];
// Lo elegido (el anillo de los vehículos y las estaciones, el de las incidencias y su zona): el azul de la web.
const SELECTED = '#6ea8fe';
// Algo más grande que el de los vehículos: rodea el icono de la incidencia (y el de un terremoto grande).
const EVENT_RING_RADIUS = ['interpolate', ['linear'], ['zoom'], 5, 14, 8, 17, 12, 21, 15, 24];
const UNKNOWN_DELAY_RING = '#c3c2b7';
// Al encuadrar el viaje del vehículo seleccionado, margen de más para que quepan los nombres de las
// paradas de los extremos: van centrados debajo de su punto (a los lados, la mitad de un nombre largo).
const STOP_LABEL_MARGIN = { left: 80, right: 80, top: 20, bottom: 30 };

// Capas del mapa agrupadas por interruptor del panel "Capas".
export const LAYER_GROUPS = {
  rail: ['rail-network'],
  lines: ['net-lines'],
  trails: ['trails-line'],
  stations: ['stations-hit', 'stations-dots', 'stations-sel', 'stations-labels', 'netst-hit', 'netst-dots', 'netst-labels'],
  meteo: ['meteo-fill', 'meteo-outline'],
  dgt: ['ev-road', 'ev-road-major'],
  incendios: ['ev-fire-glow', 'ev-fire-core'],
  sismos: ['ev-quake'],
  'renfe-avisos': ['ev-rail'],
  cancelaciones: ['ev-cancel'],
  'sin-datos': ['ev-sin-datos'],
  gdacs: ['ev-gdacs'],
  emergencias: ['ev-emerg'],
  effis: ['effis-burnt', 'burnt-sel-line'],
};

// Las teselas de IGN y EFFIS salen de nuestro servidor (/tiles), que las guarda y deja que Cloudflare
// las sirva: con mucha gente, sus servicios reciben cada tesela una vez y no una por visitante.
// El servidor sólo sirve las que tocan España y hasta un zoom por capa (server/domain/tiles.js):
// con los mismos `bounds` y `maxzoom` el mapa no pide otras y, más cerca, amplía la última.
const TILES_BOUNDS = [-18.5, 27.4, 4.6, 44.0];
const RAIL_TILES = `${location.origin}/tiles/ign-rail/{z}/{x}/{y}.png`;

// Áreas quemadas de los últimos 30 días (Copernicus EFFIS): sus teselas también salen de /tiles.
const EFFIS_TILES = `${location.origin}/tiles/effis/{z}/{x}/{y}.png`;
const EFFIS_ATTRIBUTION = '© European Union, 1995-2025 · <a href="https://forest-fire.emergency.copernicus.eu/about-effis/data-license" '
  + 'target="_blank" rel="noopener">EFFIS – Copernicus Emergency Management Service</a> · CC BY 4.0';

const LEVEL_COLOR = ['match', ['get', 'level'], 'rojo', STATUS.critical, 'naranja', STATUS.serious, STATUS.warning];
const LEVEL_ORDER = { amarillo: 0, naranja: 1, rojo: 2 };

// La fecha va dentro de la fórmula del IGN, que se queda en español en los dos idiomas: también su fecha.
const today = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short' }).format(new Date());
// Textos que exigen las licencias (el resto de atribuciones están en /legal#fuentes). Van tal cual en los
// dos idiomas: son las fórmulas que pide cada licencia. Sólo se traduce el enlace a /legal.
const ATTRIBUTION = [
  `<a href="/legal#fuentes">${t('Fuentes y licencias')}</a>`,
  'Powered by <a href="https://www.transportes.gob.es/" target="_blank" rel="noopener">MITRAMS</a>',
  'Powered by <a href="https://www.crtm.es/" target="_blank" rel="noopener">CRTM</a>',
  'Powered by <a href="https://www.tram.cat/" target="_blank" rel="noopener">TRAM Barcelona</a>',
  'Fuente: TMB',
  'Fuente: AUVASA',
  'Origen de los datos: Renfe Operadora',
  '© Administrador de infraestructuras ferroviarias',
  `Obra derivada de Catálogo de terremotos IGN ${today} · CC-BY 4.0 <a href="https://www.ign.es" target="_blank" rel="noopener">ign.es</a>`,
  // Los terremotos pequeños (menos de magnitud 2,6), que el RSS del IGN no trae.
  'Credit: <a href="https://www.seismicportal.eu" target="_blank" rel="noopener">EMSC-CSEM SeismicPortal</a>',
  // Los avisos oficiales que sólo nombran un municipio se sitúan con CartoCiudad (licencia del IGN).
  'Obra derivada de CartoCiudad 2026 CC-BY 4.0 <a href="https://www.scne.es" target="_blank" rel="noopener">scne.es</a>',
  // Las vías del IGN: la capa «Red ferroviaria» (con sus colores invertidos) y los tramos de las líneas y de
  // los vehículos según horario que se rehacen por ellas. Siempre a la vista: las líneas se ven sin la capa.
  // Fórmula de la licencia con el producto y año de la tabla de productos del SCNE (scne.es/tablaProductos.php).
  'Red ferroviaria y trazados por la vía: Obra derivada de IGR-RT 2026 CC-BY 4.0 <a href="https://www.scne.es" target="_blank" rel="noopener">scne.es</a>',
  '© AEMET',
  'Fuente: DGT',
  '<a href="https://www.gdacs.org" target="_blank" rel="noopener">GDACS</a>',
  // La licencia del portal de la Junta pide esta fórmula «en un lugar visible».
  'Información obtenida del Portal de la Junta de Andalucía',
  'NASA FIRMS',
];

// El estilo de OpenFreeMap rotula en inglés (name_en: «Spain», «Castile and León»). Sus teselas traen
// el nombre en español (name:es); si un lugar no lo tiene, el nombre en alfabeto latino y, si no, el local.
const NAME_ES = ['coalesce', ['get', 'name:es'], ['get', 'name:latin'], ['get', 'name']];

export function spanishLabels(map) {
  for (const layer of map.getStyle().layers) {
    const field = layer.type === 'symbol' && layer.layout?.['text-field'];
    if (field && JSON.stringify(field).includes('name_en')) map.setLayoutProperty(layer.id, 'text-field', NAME_ES);
  }
}

export function createMap(container, { onVehicleClick, onEventClick, onStationClick }) {
  const map = new maplibregl.Map({
    container,
    style: STYLE,
    center: [-3.7, 40.0],
    zoom: 5.4,
    minZoom: 3,
    maxPitch: 0,
    // Desplegada en pantallas anchas. En el móvil (≤ 640 px) MapLibre la muestra al cargar y la
    // pliega en un botón (i) al mover el mapa, como permiten las normas de atribución de OSM;
    // además todas las atribuciones están en /legal.
    attributionControl: { customAttribution: ATTRIBUTION },
    // Los textos de los botones de MapLibre (vienen en inglés), en el idioma de la web.
    locale: {
      'Map.Title': t('Mapa'),
      'NavigationControl.ZoomIn': t('Acercar'),
      'NavigationControl.ZoomOut': t('Alejar'),
      'AttributionControl.ToggleAttribution': t('Mostrar u ocultar las atribuciones'),
      'Popup.Close': t('Cerrar'),
    },
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
  // El estilo de OpenFreeMap pide iconos que su sprite no trae («circle-11», el punto de los pueblos y
  // ciudades, que en su sprite se llama «circle_11», y «wood-pattern», la trama de los bosques) y MapLibre
  // avisa en la consola de cada uno. Nunca se han dibujado: se ponen transparentes para que el mapa se vea
  // igual y sin avisos. MapLibre pregunta aquí antes de darlos por perdidos (el evento styleimagemissing
  // llega tarde para los iconos). Los nuestros se añaden al cargar, antes que sus capas: no se tocan.
  map.setMissingStyleImageResolver((id) => {
    if (BASEMAP_IMAGE.test(id) && !map.hasImage(id)) map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
  });

  let anims = new Map(); // id → { from, to, t0, props }
  let raf = null;
  let selectedId = null;  // tren seleccionado: lleva anillo y su recorrido reciente
  let selectedVehicle = null; // sus últimos datos, para repintar la ficha al llegar sus paradas
  let tripStops = null;   // paradas de su viaje (/api/stops), si se saben
  // Vehículo cuyo viaje ya se ha encuadrado en esta selección: se encuadra al llegar sus paradas tras
  // cada selección (en el mapa, en la lista o desde una alerta), no en las recargas de cada 15 s.
  let stopsFramedFor = null;
  let selectedStation = null; // código de la estación cuya ficha está abierta
  let selectedEvent = null; // la incidencia cuya ficha está abierta: se marca en el mapa (setEventSel)
  let clicks = 0;         // contador de clics en el mapa, para descartar respuestas tardías de EFFIS
  let trackFetchedAt = 0;
  let lastRoute = null; // lo que le queda, si se dibuja aquí (drawRoute)
  let eventList = [];     // últimos sucesos: la ficha de un aviso oficial lista los demás del mismo sitio
  let lineFeatures = [];  // trazados de las líneas: el recorrido del tren seleccionado se pega a la suya
  let byShape = new Map(); // «red|shape_id» → trazado, para lo que le queda y la flecha de cada tren
  let byNetwork = new Map(); // red → sus trazados de línea (LineString), para LINE_NETWORK
  const lineShapes = new Map(); // id del vehículo → { key, shape }: el trazado elegido, hasta que se mueva
  const shapeOf = (v) => (ROUTE_NETWORK[v.source] && v.shape && v.end ? byShape.get(`${ROUTE_NETWORK[v.source]}|${v.shape}`) : undefined);
  const routeShapeOf = (v) => {
    const trip = shapeOf(v);
    // Una línea que no es un texto (la de FGC sale tal cual de su API) no tiene trazado: con ella,
    // v.line.startsWith lanzaría y dejaría sin pintar los vehículos de todas las fuentes.
    if (trip || !LINE_NETWORK[v.source] || typeof v.line !== 'string' || !v.line || !v.end) return trip;
    // Se elige otra vez sólo cuando el tren se mueve o cambia su final: la flecha lo pide en cada lectura.
    const key = `${v.lon},${v.lat},${v.end},${v.line}`;
    const memo = lineShapes.get(v.id);
    if (memo?.key === key) return memo.shape;
    const network = byNetwork.get(LINE_NETWORK[v.source]) ?? [];
    const fits = (f) => pathBetween(f.geometry.coordinates, [v.lon, v.lat], v.end);
    // Su línea; si no, la línea de la que es refuerzo (R5R → R5); si no, cualquiera de su red que pase
    // por el tren y por su final (la cremallera de Montserrat sale en las posiciones como M1/M2 y su
    // trazado es MM). Entre el tren y su final, todas las que pasan por los dos van por la misma vía.
    const shape = network.find((f) => f.properties.line === v.line && fits(f))
      ?? network.find((f) => v.line.startsWith(f.properties.line) && fits(f))
      ?? network.find(fits);
    lineShapes.set(v.id, { key, shape });
    return shape;
  };
  /** Lo que le queda hasta el final de su viaje, por su vía; null si no se sabe. */
  const routeAhead = (v) => {
    const shape = routeShapeOf(v);
    return shape ? pathBetween(shape.geometry.coordinates, [v.lon, v.lat], v.end) : null;
  };
  const card = createDetailCard(map.getContainer().parentElement, (id) => onVehicleClick(id), (id) => {
    const e = eventList.find((x) => x.id === id);
    if (!e) return;
    setStation(null); // desde la ficha de una estación: que su repintado no tape la del suceso
    showEventCard(e);
  });
  /** Ficha de un suceso; si es una cancelación o un tren sin datos, con las paradas de su viaje en el mapa (las
   * suprimidas, o las que ya debería haber pasado, en gris). */
  function showEventCard(e) {
    setEventSel(e);
    const stops = e.category === 'cancelacion' || e.category === 'sin-datos' ? e.trip?.stops : null;
    setTripStops(stops?.length > 1 ? { stops: stops.map((s) => ({ ...s, lon: s.lon ?? null, lat: s.lat ?? null, eta: null })), cancelled: e.type === 'cancelado' } : null);
    card.show(eventDetail(e, samePlace(e)));
  }
  // Otros avisos oficiales del mismo sitio (en el mapa quedan unos encima de otros).
  const samePlace = (e) => (e.category === 'emergencia' && e.area
    ? eventList.filter((x) => x.category === 'emergencia' && x.id !== e.id && x.area === e.area) : []);
  let loaded = false;
  let modeFilter = null;
  let showObras = false;
  let focus = null; // { vehicleIds, eventIds } mientras hay alertas seleccionadas

  // Filtro base de cada capa de trenes y de sucesos. El modo foco le añade "y sólo estos ids";
  // qué capas se ven lo siguen decidiendo las casillas del panel.
  const category = (c) => ['==', ['get', 'category'], c];
  const VEHICLE_FILTERS = {
    'veh-halo': ['==', ['get', 'alert'], 1],
    'veh-heading': ['has', 'heading'],
    'veh-est': IS_EST,
    vehicles: NOT_EST,
    'veh-labels': null,
  };
  const EVENT_FILTERS = {
    'ev-road': () => roadFilter(false),
    'ev-road-major': () => roadFilter(true),
    'ev-works': ['all', category('carretera'), ['==', ['get', 'type'], 'roadMaintenance']],
    'ev-gdacs': category('catastrofe'),
    'ev-emerg': category('emergencia'),
    'ev-fire-glow': category('incendio'),
    'ev-fire-core': category('incendio'),
    'ev-quake': category('sismo'),
    'ev-rail': category('ferroviario'),
    'ev-cancel': category('cancelacion'),
    'ev-sin-datos': category('sin-datos'),
    'meteo-fill': null,
    'meteo-outline': null,
  };

  function applyFilters() {
    if (!loaded) return;
    const only = (ids, base) => ['all', base ?? true, ['in', ['get', 'id'], ['literal', ids]]];
    for (const [id, base] of Object.entries(VEHICLE_FILTERS)) {
      map.setFilter(id, focus ? only(focus.vehicleIds, vehicleFilter(base)) : vehicleFilter(base));
    }
    for (const [id, entry] of Object.entries(EVENT_FILTERS)) {
      const base = typeof entry === 'function' ? entry() : entry;
      map.setFilter(id, focus ? only(focus.eventIds, base) : base);
    }
  }

  const ready = new Promise((resolve) => map.on('load', resolve)).then(() => {
    const firstSymbol = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    spanishLabels(map);

    // Red ferroviaria del IGN: se ve entera a cualquier zoom (las vías de OpenStreetMap del mapa
    // base sólo aparecen muy de cerca). Viene en gris oscuro: se invierte para que destaque.
    map.addSource('rail-ign', {
      type: 'raster', tiles: [RAIL_TILES], tileSize: 256, bounds: TILES_BOUNDS, minzoom: 4, maxzoom: 14,
    });
    map.addLayer({
      id: 'rail-network', type: 'raster', source: 'rail-ign',
      paint: {
        'raster-brightness-min': 1, 'raster-brightness-max': 0, 'raster-saturation': -1,
        'raster-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.4, 9, 0.5, 13, 0.6],
      },
    }, firstSymbol);

    for (const id of ['lines', 'areas', 'stations', 'events', 'event-sel', 'trails', 'route', 'track', 'stops', 'vehicles']) map.addSource(id, { type: 'geojson', data: EMPTY });

    // Avisos meteorológicos debajo de todo lo demás, para no tapar trenes ni incidencias.
    map.addLayer({ id: 'meteo-fill', type: 'fill', source: 'areas', paint: { 'fill-color': LEVEL_COLOR, 'fill-opacity': 0.13 } }, firstSymbol);
    map.addLayer({ id: 'meteo-outline', type: 'line', source: 'areas', paint: { 'line-color': LEVEL_COLOR, 'line-width': 1.2, 'line-opacity': 0.75 } }, firstSymbol);
    // Líneas de metro, tranvía y Cercanías con su color oficial, atenuado para que destaquen los trenes.
    map.addLayer({
      id: 'net-lines', type: 'line', source: 'lines',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.1, 10, 2.2, 14, 3.5],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 11, 0.75],
      },
    });
    map.addSource('effis', {
      type: 'raster', tiles: [EFFIS_TILES], tileSize: 256, bounds: TILES_BOUNDS, minzoom: 4, maxzoom: 12, attribution: EFFIS_ATTRIBUTION,
    });
    map.addLayer({ id: 'effis-burnt', type: 'raster', source: 'effis', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.75 } });
    // Contorno del área quemada que se ha pulsado (la capa de EFFIS es una imagen y no se puede resaltar).
    map.addSource('burnt-sel', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'burnt-sel-line', type: 'line', source: 'burnt-sel', layout: { visibility: 'none' }, paint: { 'line-color': '#f0efec', 'line-width': 2.5 } });

    // Las incidencias usan forma propia (rombo DGT, triángulo Renfe) para no confundirse
    // con los trenes, que son círculos con la misma paleta de estado.
    for (const [sev, color] of Object.entries(SEV_COLORS)) {
      map.addImage(`diamond-${sev}`, icon('diamond', color, '#0d0d0d'), { pixelRatio: 2 });
      map.addImage(`triangle-${sev}`, icon('triangle', color, '#f0efec'), { pixelRatio: 2 });
      map.addImage(`square-${sev}`, icon('square', color, '#0d0d0d'), { pixelRatio: 2 });
      map.addImage(`emerg-plan-${sev}`, emergencyIcon('plan', color), { pixelRatio: 2 });
      map.addImage(`cancel-${sev}`, cancelIcon(color), { pixelRatio: 2 });
    }
    map.addImage('cancel-retirada', cancelIcon(SEV_COLORS.baja, { faded: true }), { pixelRatio: 2 });
    map.addImage('sin-datos', missingIcon(), { pixelRatio: 2 });
    map.addImage('emerg-luz', emergencyIcon('luz'), { pixelRatio: 2 });

    // Estaciones: punto blanco con borde oscuro, como en los planos de transporte, más grande al
    // acercar. Debajo, un círculo invisible más grande para poder pulsarlas con el dedo; de lejos,
    // más pequeño, para no tapar lo que hay alrededor.
    map.addLayer({
      id: 'stations-hit', type: 'circle', source: 'stations', minzoom: 6.5, filter: ['!', ['has', 'net']],
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6.5, 7, 9, 12, 12, 14], 'circle-color': 'rgba(0, 0, 0, 0)' },
    });
    map.addLayer({
      id: 'stations-dots', type: 'circle', source: 'stations', minzoom: 5.5, filter: ['!', ['has', 'net']],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 5.5, 1.5, 7, 2.3, 9, 3.2, 12, 5, 15, 7],
        'circle-color': '#f0efec', 'circle-stroke-color': '#0d0d0d',
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5.5, 0.5, 9, 1.2, 13, 2],
      },
    });
    map.addLayer({
      id: 'stations-sel', type: 'circle', source: 'stations', filter: ['==', ['get', 'code'], ''],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 6.5, 6, 12, 10, 15, 13],
        'circle-color': 'transparent', 'circle-stroke-color': '#6ea8fe', 'circle-stroke-width': 2.5,
      },
    });
    map.addLayer({
      // Desde 8,5 el mapa sólo pone los nombres que caben sin montarse; al acercar salen todos.
      id: 'stations-labels', type: 'symbol', source: 'stations', minzoom: 8.5, filter: ['!', ['has', 'net']],
      layout: {
        'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': ['interpolate', ['linear'], ['zoom'], 8.5, 10, 15, 13],
        'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true,
      },
      paint: { 'text-color': '#c3c2b7', 'text-halo-color': '#0d0d0d', 'text-halo-width': 1.4 },
    });
    // Estaciones de metro, tranvía y las demás redes: cientos en pocas ciudades, así que sólo salen
    // al acercar a una ciudad y algo más pequeñas que las de Renfe; sus nombres, más cerca todavía.
    map.addLayer({
      id: 'netst-hit', type: 'circle', source: 'stations', minzoom: 11, filter: ['has', 'net'],
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 7, 15, 13], 'circle-color': 'rgba(0, 0, 0, 0)' },
    });
    map.addLayer({
      id: 'netst-dots', type: 'circle', source: 'stations', minzoom: 11, filter: ['has', 'net'],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2, 13, 3.5, 15, 5.5],
        'circle-color': '#f0efec', 'circle-stroke-color': '#0d0d0d',
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 15, 1.6],
      },
    });
    map.addLayer({
      id: 'netst-labels', type: 'symbol', source: 'stations', minzoom: 13, filter: ['has', 'net'],
      layout: {
        'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10, 16, 12],
        'text-offset': [0, 1], 'text-anchor': 'top', 'text-optional': true,
      },
      paint: { 'text-color': '#a9a89e', 'text-halo-color': '#0d0d0d', 'text-halo-width': 1.3 },
    });
    // Estelas de todos los trenes (capa opcional) y recorrido del tren seleccionado, más visible.
    map.addLayer({
      id: 'trails-line', type: 'line', source: 'trails', layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#9db4d8', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.8, 11, 1.6], 'line-opacity': 0.45 },
    });
    // Lo que le queda al tren seleccionado hasta su destino, por su trazado: continua, frente a su
    // recorrido ya hecho (discontinuo). Con un borde oscuro, para que se vea encima del color de
    // su propia línea.
    map.addLayer({
      id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#0d0d0d', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 4, 12, 7], 'line-opacity': 0.8 },
    });
    map.addLayer({
      id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#a9c9ff', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 2, 12, 3.5] },
    });
    map.addLayer({
      id: 'track-line', type: 'line', source: 'track', layout: { 'line-cap': 'round' },
      paint: { 'line-color': '#6ea8fe', 'line-width': 3, 'line-dasharray': [1.6, 1.2], 'line-opacity': 0.95 },
    });
    // A escala de país sólo las incidencias graves o cortes; el resto aparece al acercarse.
    const roadLayout = {
      'icon-image': ['concat', 'diamond-', ['get', 'severity']],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.7, 7, 0.75, 10, 1],
      'icon-allow-overlap': true, 'icon-ignore-placement': true,
    };
    // La incidencia elegida (su ficha abierta, también la de un enlace compartido), debajo de los iconos: su zona si
    // la trae (los avisos de AEMET), un anillo en su sitio o, si el sitio es aproximado (el centro de la isla, de la
    // provincia…), un anillo discontinuo; y un punto gris si ya no está en el directo (no tiene icono en el mapa).
    const POLY = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false];
    const POINT = ['==', ['geometry-type'], 'Point'];
    map.addImage('ring-approx', dashedRing(SELECTED), { pixelRatio: 2 });
    map.addLayer({ id: 'evsel-fill', type: 'fill', source: 'event-sel', filter: POLY, paint: { 'fill-color': SELECTED, 'fill-opacity': 0.12 } });
    map.addLayer({ id: 'evsel-line', type: 'line', source: 'event-sel', filter: POLY, paint: { 'line-color': SELECTED, 'line-width': 3 } });
    map.addLayer({
      id: 'evsel-ring', type: 'circle', source: 'event-sel', filter: ['all', POINT, ['!', ['get', 'approx']]],
      paint: { 'circle-radius': EVENT_RING_RADIUS, 'circle-color': SELECTED, 'circle-opacity': 0.16, 'circle-stroke-color': SELECTED, 'circle-stroke-width': 3 },
    });
    map.addLayer({
      id: 'evsel-approx', type: 'symbol', source: 'event-sel', filter: ['all', POINT, ['get', 'approx']],
      layout: { 'icon-image': 'ring-approx', 'icon-allow-overlap': true, 'icon-ignore-placement': true },
    });
    map.addLayer({
      id: 'evsel-gone', type: 'circle', source: 'event-sel', filter: ['all', POINT, ['get', 'gone']],
      paint: { 'circle-radius': 6, 'circle-color': '#898781', 'circle-stroke-color': '#f0efec', 'circle-stroke-width': 2 },
    });
    map.addLayer({ id: 'ev-road', type: 'symbol', source: 'events', minzoom: 6.5, layout: roadLayout });
    map.addLayer({ id: 'ev-road-major', type: 'symbol', source: 'events', layout: roadLayout });
    // Obras: capa propia (cuadrado), independiente de la de tráfico y, si se activa, a cualquier zoom.
    map.addLayer({
      id: 'ev-works', type: 'symbol', source: 'events',
      layout: {
        visibility: showObras ? 'visible' : 'none',
        'icon-image': ['concat', 'square-', ['get', 'severity']],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 8, 0.7, 11, 0.95],
        'icon-allow-overlap': true, 'icon-ignore-placement': true,
      },
    });
    map.addLayer({
      id: 'ev-gdacs', type: 'circle', source: 'events',
      paint: {
        'circle-radius': 11, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': 3,
        'circle-stroke-color': ['match', ['get', 'severity'], 'muy alta', STATUS.critical, 'alta', STATUS.serious, '#6b6b66'],
      },
    });
    // Avisos oficiales (protección civil, 112): los cortes de luz, un rayo amarillo sobre fondo oscuro;
    // los planes activados, un escudo con «!» del color de su nivel. Van al centro de su isla,
    // municipio, provincia o comunidad: si en un mismo sitio hay corte de luz y plan, el rayo va a la
    // izquierda y el escudo a la derecha, y entre varios planes queda encima el de más nivel.
    const isPowerCut = ['==', ['get', 'type'], 'apagon'];
    map.addLayer({
      id: 'ev-emerg', type: 'symbol', source: 'events',
      layout: {
        'icon-image': ['case', isPowerCut, 'emerg-luz', ['concat', 'emerg-plan-', ['get', 'severity']]],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.85, 9, 1, 13, 1.2],
        'icon-offset': ['case', isPowerCut, ['literal', [-9, 0]], ['literal', [9, 0]]],
        'icon-allow-overlap': true, 'icon-ignore-placement': true,
        'symbol-sort-key': ['case', isPowerCut, 10, ['match', ['get', 'severity'], 'muy alta', 3, 'alta', 2, 1]],
      },
    });
    // Focos de calor: halo difuminado + núcleo, para distinguirlos de los trenes (círculos nítidos).
    map.addLayer({
      id: 'ev-fire-glow', type: 'circle', source: 'events',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['get', 'frp'], 0, 5, 10, 8, 50, 13, 200, 20],
        'circle-color': '#ff5a1f', 'circle-blur': 0.9, 'circle-opacity': 0.55,
      },
    });
    map.addLayer({
      id: 'ev-fire-core', type: 'circle', source: 'events',
      paint: { 'circle-radius': 2, 'circle-color': '#ffd27a' },
    });
    map.addLayer({
      id: 'ev-quake', type: 'circle', source: 'events',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['get', 'magnitude'], 1, 3, 3, 7, 5, 18, 7, 34],
        'circle-color': '#b48cff', 'circle-opacity': 0.25, 'circle-stroke-color': '#b48cff', 'circle-stroke-width': 1.5,
      },
    });
    map.addLayer({
      id: 'ev-rail', type: 'symbol', source: 'events',
      layout: {
        'icon-image': ['concat', 'triangle-', ['get', 'severity']],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 1, 10, 1.4],
        'icon-allow-overlap': true, 'icon-ignore-placement': true,
      },
    });
    // Trenes y autobuses cancelados (en su origen) o con paradas suprimidas (en la primera): un círculo
    // con un aspa, del color de su gravedad; los que su fuente ya no publica (hasta medianoche), desvaídos.
    map.addLayer({
      id: 'ev-cancel', type: 'symbol', source: 'events',
      layout: {
        'icon-image': ['case', ['has', 'withdrawn'], 'cancel-retirada', ['concat', 'cancel-', ['get', 'severity']]],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 1, 10, 1.4],
        'icon-allow-overlap': true, 'icon-ignore-placement': true,
        'symbol-sort-key': ['case', ['has', 'withdrawn'], 0, 1], // las vigentes, encima
      },
    });
    // Trenes que según su horario deberían estar circulando y de los que su operador no publica nada: un
    // círculo gris con una interrogación, en la última estación por la que deberían haber pasado.
    map.addLayer({
      id: 'ev-sin-datos', type: 'symbol', source: 'events',
      layout: {
        'icon-image': 'sin-datos',
        'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.85, 10, 1.25],
        'icon-allow-overlap': true, 'icon-ignore-placement': true,
      },
    });
    // Paradas del viaje del vehículo seleccionado, todas, de la primera a la última y con su nombre: blancas
    // con borde azul las que le quedan, grises las que ya ha pasado; el origen, el destino y la próxima (o
    // en la que está parado), más grandes. Debajo de los vehículos, para no tapar ninguno.
    const END = ['==', ['get', 'end'], 1];
    const PASSED = ['==', ['get', 'passed'], 1];
    const NOW = ['any', ['==', ['get', 'next'], 1], ['==', ['get', 'here'], 1]]; // la próxima o en la que está
    const KEY = ['any', END, NOW];
    map.addLayer({
      id: 'stops-dot', type: 'circle', source: 'stops',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, ['case', KEY, 5.5, 4], 8, ['case', KEY, 7, 5], 12, ['case', KEY, 8.5, 6.5]],
        'circle-color': ['case', PASSED, '#b4b8be', '#ffffff'],
        'circle-stroke-color': ['case', PASSED, '#3a3e45', '#3d7fe0'],
        'circle-stroke-width': ['case', KEY, 3.5, 2.5],
      },
    });
    // Nombres con borde oscuro: se leen sobre el mapa, las líneas y las placas. Por debajo de la placa y su
    // anillo: si el vehículo está en la parada, su nombre no lo tapa.
    const stopLabelPaint = { 'text-color': ['case', PASSED, '#c3c6cb', '#ffffff'], 'text-halo-color': '#0d0d0d', 'text-halo-width': 1.8 };
    // Las demás, a cualquier escala: MapLibre oculta las que chocan con otras.
    map.addLayer({
      id: 'stops-label', type: 'symbol', source: 'stops', filter: ['!', KEY],
      layout: stopLabelLayout({ key: false, font: FONT }), paint: stopLabelPaint,
    });
    // Origen, destino y la próxima (o en la que está parado): siempre. Va encima de la anterior para que
    // MapLibre las coloque primero (ver trip-stops.js): así no pisan los nombres de las demás.
    map.addLayer({
      id: 'stops-label-key', type: 'symbol', source: 'stops', filter: KEY,
      layout: stopLabelLayout({ key: true, font: FONT }), paint: stopLabelPaint,
    });
    // Encima de los nombres, el hueco (invisible) del punto de cada parada: se coloca antes que ellos y así
    // ningún nombre cae sobre el punto de otra parada.
    if (!map.hasImage('stop-space')) {
      map.addImage('stop-space', { width: STOP_SPACE_PX, height: STOP_SPACE_PX, data: new Uint8Array(STOP_SPACE_PX * STOP_SPACE_PX * 4) });
    }
    map.addLayer({ id: 'stops-space', type: 'symbol', source: 'stops', layout: stopSpaceLayout(KEY) });
    map.addLayer({
      id: 'veh-halo', type: 'circle', source: 'vehicles',
      paint: {
        'circle-radius': RING_RADIUS,
        'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': STATUS.critical, 'circle-stroke-width': 2, 'circle-stroke-opacity': 0.9,
      },
    });
    // Placa con el pictograma del vehículo (tren, AV, metro, tranvía, autobús), del color de su
    // retraso. Las posiciones estimadas por horario usan la placa hueca, para que nunca se
    // confundan con un GPS real. Las de más retraso se dibujan encima.
    DELAY_CLASSES.forEach(([color], cls) => {
      for (const picto of PICTOS) {
        map.addImage(`v-${picto}-${cls}`, vehicleImage(picto, color), { pixelRatio: 2 });
        // Si el operador publica el retraso real (Euskotren), la placa hueca lleva su color; si no, gris.
        map.addImage(`ve-${picto}-${cls}`, vehicleImage(picto, cls ? color : UNKNOWN_DELAY_RING, true), { pixelRatio: 2 });
      }
    });
    const vehicleLayout = (prefix) => ({
      'icon-image': ['concat', prefix, ['get', 'picto'], '-', ['to-string', ['get', 'cls']]],
      'icon-size': ICON_SIZE,
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'symbol-sort-key': ['get', 'cls'],
    });
    // Flecha de hacia dónde va, pegada a la placa: el desplazamiento «hacia arriba» gira con ella.
    // Debajo de las placas, para que no tape ninguna; de cerca, donde se distingue.
    // Blanca con borde oscuro: destaca sobre la línea azul de «lo que le queda» y sobre los colores de retraso.
    map.addImage('heading-arrow', icon('arrow', '#ffffff', '#0d0d0d'), { pixelRatio: 2 });
    map.addLayer({
      id: 'veh-heading', type: 'symbol', source: 'vehicles', minzoom: 9,
      layout: {
        // Separada de la placa, por fuera del anillo de selección, para que se distinga bien.
        'icon-image': 'heading-arrow', 'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 1.15, 12, 1.5, 15, 1.7], 'icon-offset': [0, -25],
        'icon-rotate': ['get', 'heading'], 'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true, 'icon-ignore-placement': true,
      },
    });
    map.addLayer({ id: 'veh-est', type: 'symbol', source: 'vehicles', layout: vehicleLayout('ve-') });
    map.addLayer({ id: 'vehicles', type: 'symbol', source: 'vehicles', layout: vehicleLayout('v-') });
    map.addLayer({
      id: 'veh-selected', type: 'circle', source: 'vehicles', filter: ['==', ['get', 'id'], ''],
      paint: {
        'circle-radius': RING_RADIUS,
        'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#6ea8fe', 'circle-stroke-width': 3,
      },
    });
    map.addLayer({
      id: 'veh-labels', type: 'symbol', source: 'vehicles', minzoom: 9,
      // Las posiciones estimadas lo dicen también en la etiqueta, no sólo con la placa hueca.
      layout: {
        'text-field': ['case', IS_EST, ['concat', ['get', 'line'], ` · ${t('estimada')}`], ['get', 'line']],
        'text-font': FONT, 'text-size': 11, 'text-offset': [0, -1.9], 'text-optional': true,
      },
      paint: { 'text-color': '#f0efec', 'text-halo-color': '#0d0d0d', 'text-halo-width': 1.5 },
    });

    // Por orden de prioridad: si un tren está encima de su estación, se pulsa el tren.
    const clickable = ['vehicles', 'veh-est', 'stops-dot', 'ev-rail', 'ev-cancel', 'ev-sin-datos', 'ev-quake', 'ev-emerg', 'ev-gdacs', 'ev-road', 'ev-road-major', 'ev-works', 'stations-hit', 'netst-hit', 'ev-fire-glow', 'meteo-fill'];
    for (const id of clickable) {
      map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
    }
    map.on('click', (e) => {
      clicks++;
      const hits = map.queryRenderedFeatures(e.point, { layers: clickable });
      const f = clickable.map((id) => hits.find((h) => h.layer.id === id)).find(Boolean);
      if (!f) {
        clearSelection(); // clic en una zona vacía: se quitan el anillo, el recorrido y la ficha…
        // …pero las áreas quemadas son una imagen (WMS): se pregunta a EFFIS si hay una en ese punto.
        if (map.getLayoutProperty('effis-burnt', 'visibility') === 'visible') showBurntAreaAt(e.point);
        return;
      }
      if (['vehicles', 'veh-est'].includes(f.layer.id)) onVehicleClick(f.properties.id);
      else if (f.layer.id === 'stops-dot') showStopTip(f); // su nombre y su hora; el vehículo sigue seleccionado
      else if (['stations-hit', 'netst-hit'].includes(f.layer.id)) onStationClick?.(f.properties.code);
      else onEventClick(f.properties.id, e.lngLat);
    });

    // El nombre y la hora de cada parada al pasar el ratón por encima; con el dedo, al tocarla (clic).
    map.on('mousemove', 'stops-dot', (e) => { if (e.features?.[0]) showStopTip(e.features[0]); });
    map.on('mouseleave', 'stops-dot', () => stopTip.remove());

    loaded = true;
    applyFilters();
    setEventSel(selectedEvent); // la de un enlace compartido puede abrirse antes de que cargue el mapa
    kick();
  });

  const stopTip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: 'stop-tip', maxWidth: '240px' });
  function showStopTip(f) {
    stopTip.setLngLat(f.geometry.coordinates).setHTML(stopTipHtml(f.properties, tripStops?.stops?.length ?? 0)).addTo(map);
  }
  /** Paradas del vehículo seleccionado en el mapa (null las quita). */
  function setTripStops(data) {
    tripStops = data;
    map.getSource('stops')?.setData(data ? stopsCollection(data) : EMPTY);
    if (!data) stopTip.remove();
  }

  function vehicleFilter(extra) {
    const parts = ['all'];
    if (modeFilter) parts.push(['in', ['get', 'mode'], ['literal', modeFilter]]);
    if (extra) parts.push(extra);
    return parts.length > 1 ? parts : ['all', true];
  }

  // Incidencias de tráfico sin obras (las obras tienen su propia capa, 'ev-works').
  function roadFilter(major) {
    const isMajor = ['any', ['in', ['get', 'severity'], ['literal', ['alta', 'muy alta']]], ['==', ['get', 'closed'], true]];
    return ['all',
      ['==', ['get', 'category'], 'carretera'],
      ['!=', ['get', 'type'], 'roadMaintenance'],
      major ? isMajor : ['!', isMajor],
    ];
  }

  function position(a, now) {
    const k = Math.min(1, (now - a.t0) / ANIM_MS);
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    return [a.from[0] + (a.to[0] - a.from[0]) * e, a.from[1] + (a.to[1] - a.from[1]) * e];
  }

  function frame() {
    raf = null;
    if (!loaded) return;
    const now = performance.now();
    let moving = false;
    const features = [];
    for (const a of anims.values()) {
      if (now - a.t0 < ANIM_MS) moving = true;
      features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: position(a, now) }, properties: a.props });
    }
    map.getSource('vehicles').setData({ type: 'FeatureCollection', features });
    if (moving) raf = requestAnimationFrame(frame);
  }

  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

  function setSelected(id) {
    if (id !== selectedId) { // otro vehículo o ninguno: las paradas del anterior se quitan
      setTripStops(null);
      selectedVehicle = null;
      stopsFramedFor = null;
    }
    selectedId = id;
    if (id) {
      setStation(null);
      setEventSel(null);
    }
    if (loaded) map.setFilter('veh-selected', ['==', ['get', 'id'], id ?? '']);
    if (!id) {
      map.getSource('track')?.setData(EMPTY);
      map.getSource('route')?.setData(EMPTY);
    }
    map.getSource('burnt-sel')?.setData(EMPTY);
  }

  /** Pregunta a EFFIS por el área quemada bajo un punto de la pantalla y, si hay, muestra su ficha. */
  async function showBurntAreaAt(point) {
    const click = clicks; // si se pulsa otra cosa antes de que EFFIS responda, gana el último clic
    const at = map.unproject(point);
    const sw = map.unproject([point.x - 4, point.y + 4]);
    const ne = map.unproject([point.x + 4, point.y - 4]);
    // Ampliada a la rejilla de 0,05° del servidor (BURNT_GRID_DEG en server/domain/tiles.js): los clics
    // cercanos piden la misma caja y Cloudflare la sirve de su copia sin preguntar a EFFIS.
    const grid = (v, round) => Math.round(round(v / 0.05) * 5) / 100;
    const box = [grid(sw.lng, Math.floor), grid(sw.lat, Math.floor), grid(ne.lng, Math.ceil), grid(ne.lat, Math.ceil)];
    try {
      const res = await fetch(`/api/burnt-areas?bbox=${box.join(',')}`);
      const { features = [] } = res.ok ? await res.json() : {};
      if (click !== clicks) return;
      const areas = features.map((f) => lonLatFeature(f, at));
      const hit = areas.find((a) => containsPoint(a.geometry, [at.lng, at.lat])) ?? areas[0];
      if (!hit) return;
      map.getSource('burnt-sel').setData(hit);
      setEventSel(null);
      card.show(burntAreaDetail(hit.properties));
    } catch { /* EFFIS no responde: no se muestra nada */ }
  }

  function setStation(code) {
    selectedStation = code;
    if (code) setEventSel(null);
    if (loaded) map.setFilter('stations-sel', ['==', ['get', 'code'], code ?? '']);
  }

  /**
   * Marca en el mapa la incidencia de la ficha abierta (null: ninguna). Las cancelaciones y los trenes sin datos no:
   * ya enseñan las paradas de su viaje.
   */
  function setEventSel(e) {
    selectedEvent = e ?? null;
    if (!loaded) return;
    const trip = e && (e.category === 'cancelacion' || e.category === 'sin-datos');
    const geometry = !e || trip ? null
      : e.geometry ?? (Number.isFinite(e.lon) && Number.isFinite(e.lat) ? { type: 'Point', coordinates: [e.lon, e.lat] } : null);
    map.getSource('event-sel').setData(geometry
      ? { type: 'Feature', geometry, properties: { approx: Boolean(e.approx), gone: Number.isFinite(e.endedAt) } } : EMPTY);
  }

  function clearSelection() {
    setSelected(null);
    setStation(null);
    setEventSel(null);
    setTripStops(null); // las de una cancelación (las de un vehículo ya las quita setSelected)
    card.hide();
  }

  /**
   * Recorrido que le queda hasta el final de su viaje. Metro Bilbao y FGC: el trazado de su viaje o de
   * su línea entre donde está y donde acaba, aquí mismo. Cercanías de Renfe (pasando por sus paradas,
   * porque su trazado no siempre es el de su viaje) y posiciones estimadas (con su horario): lo
   * calcula el servidor.
   */
  const setRoute = (coords) => map.getSource('route')?.setData(coords?.length > 1 ? { type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} } : EMPTY);
  /** Dibuja lo que le queda si se calcula aquí, y lo devuelve (null si no se sabe o lo calcula el servidor). */
  function drawRoute(v) {
    if (v.estimated || v.ahead) return null; // lo calcula el servidor: llega con loadTrack
    const route = routeAhead(v);
    setRoute(route);
    return route;
  }

  /**
   * Recorrido o lo que le queda de un vehículo. Si el servidor tiene demasiados cálculos a la vez (503),
   * lo vuelve a pedir pasado el tiempo que indica (Retry-After), mientras el vehículo siga seleccionado.
   */
  async function fetchTrain(url, id, tries = 3) {
    const r = await fetch(url);
    if (r.status === 503 && tries > 1 && selectedId === id) {
      const wait = Math.min(Number(r.headers.get('Retry-After')) || 2, 10) * 1000 * (1 + Math.random() / 2);
      await new Promise((resolve) => setTimeout(resolve, wait));
      return selectedId === id ? fetchTrain(url, id, tries - 1) : null;
    }
    return r.ok ? r.json() : null;
  }

  function loadTrack(v) {
    trackFetchedAt = Date.now();
    if (v.stops) {
      fetchTrain(`/api/stops/${encodeURIComponent(v.id)}`, v.id)
        .then((data) => {
          if (selectedId !== v.id) return;
          setTripStops(data?.stops?.length > 1 ? data : null);
          // Tras seleccionarlo, el mapa encuadra todo su viaje, del origen al destino, con el vehículo. Llega
          // después del vuelo hasta el vehículo de app.js (selectVehicle) y lo sustituye.
          if (tripStops && stopsFramedFor !== v.id) {
            stopsFramedFor = v.id;
            fitPoints(tripFramePoints(tripStops, v), STOP_LABEL_MARGIN);
          }
          if (card.open && selectedVehicle) card.show(vehicleDetail(selectedVehicle, !!lastRoute, tripStops));
        })
        .catch(() => {});
    } else setTripStops(null);
    // Dónde se pinta ahora el vehículo: su recorrido acaba y lo que le queda empieza ahí, aunque el servidor ya tenga una
    // lectura más nueva (si no, cada minuto, la línea podía empezar a 1 km del autobús).
    const en = `en=${v.lon.toFixed(5)},${v.lat.toFixed(5)}`;
    if (v.ahead) {
      fetchTrain(`/api/ahead/${encodeURIComponent(v.id)}?${en}`, v.id)
        .then((ahead) => { if (selectedId === v.id) setRoute(ahead); })
        .catch(() => {});
    }
    fetchTrain(`/api/tracks/${encodeURIComponent(v.id)}?${en}`, v.id)
      .then((track) => {
        if (selectedId !== v.id) return;
        track ??= [];
        // Los trazados de su línea y el de su propio viaje, salvo si su licencia pide no alterar el contenido.
        const asPublished = AS_PUBLISHED.has(v.source);
        const own = v.line && !asPublished ? lineFeatures.filter((f) => f.properties.line === v.line && f.properties.mode === v.mode) : [];
        const trip = asPublished ? null : routeShapeOf(v);
        if (trip && !own.includes(trip)) own.push(trip);
        const parts = matchTrack(trackParts(track), own).filter((part) => part.length > 1);
        map.getSource('track').setData(parts.length ? { type: 'Feature', geometry: { type: 'MultiLineString', coordinates: parts }, properties: {} } : EMPTY);
      })
      .catch(() => {});
  }

  // La ficha ocupa la derecha del mapa (abajo en el móvil, junto al aviso de selección): se
  // encuadra dejando ese hueco libre. El corte coincide con el de la vista móvil del CSS.
  const narrow = window.matchMedia('(max-width: 860px)');
  const bottomOverlays = () => {
    const box = map.getContainer().getBoundingClientRect();
    let top = box.bottom;
    for (const el of map.getContainer().parentElement.querySelectorAll('.detail, .focus-banner')) {
      if (el.hidden) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom > box.top + box.height / 2) top = Math.min(top, r.top); // sólo lo que está abajo
    }
    return box.bottom - top;
  };
  const sidePadding = () => (narrow.matches
    ? { top: 60, bottom: 40 + bottomOverlays(), left: 30, right: 30 }
    : { top: 70, bottom: 50, left: 260, right: card.open ? 360 : 70 });
  // Para centrar un punto se usa un desplazamiento y no `padding`: en MapLibre el padding de
  // flyTo se queda guardado en el mapa y se sumaría al de encuadres posteriores (fitBounds).
  const centerOffset = () => {
    const p = sidePadding();
    return [(p.left - p.right) / 2, (p.top - p.bottom) / 2];
  };

  /**
   * Encuadra una lista de puntos [lon, lat], dejando libre el hueco de la ficha y del panel de capas y, con
   * `margin`, unos píxeles más por cada lado (el nombre de las paradas de los extremos).
   * @param {number[][]} points  @param {{ left: number, right: number, top: number, bottom: number }} [margin]
   */
  function fitPoints(points, margin = null) {
    if (!points.length) return;
    if (points.length === 1) return map.flyTo({ center: points[0], zoom: Math.max(map.getZoom(), 10), speed: 1.6, offset: centerOffset() });
    const lons = points.map((p) => p[0]);
    const lats = points.map((p) => p[1]);
    const pad = sidePadding();
    const padding = margin ? Object.fromEntries(Object.entries(pad).map(([k, v]) => [k, v + (margin[k] ?? 0)])) : pad;
    map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding, maxZoom: 11, duration: 900 });
  }

  return {
    ready,
    raw: map, // acceso directo para depuración (?debug) y pruebas automáticas

    /** @param {object[]} list vehículos  @param {Set<string>} alertIds */
    setVehicles(list, alertIds) {
      const now = performance.now();
      const next = new Map();
      for (const v of list) {
        const to = [v.lon, v.lat];
        const prev = anims.get(v.id);
        // Con su trazado, la flecha va por la vía hacia donde acaba; si no, la del servidor (su movimiento).
        // Si lo que le queda lo calcula el servidor (Cercanías, con sus paradas), su flecha también.
        const shape = v.ahead ? null : routeShapeOf(v);
        const heading = (shape && headingAlong(shape.geometry.coordinates, to, v.end)) ?? v.heading;
        const props = {
          id: v.id, mode: v.mode, cls: v.cls, line: v.line ?? '', alert: alertIds.has(v.id) ? 1 : 0, est: v.estimated ? 1 : 0, picto: pictoFor(v.mode),
          ...(Number.isFinite(heading) ? { heading } : {}),
        };
        if (prev && prev.to[0] === to[0] && prev.to[1] === to[1]) {
          next.set(v.id, { ...prev, props });
          continue;
        }
        const from = prev ? position(prev, now) : to;
        // Las posiciones estimadas cambian a saltos de una lectura a otra (a veces cientos de metros por
        // la calle): deslizarlas en línea recta las haría cruzar manzanas, así que saltan.
        const jump = v.estimated || Math.abs(from[0] - to[0]) > MAX_ANIM_DEG || Math.abs(from[1] - to[1]) > MAX_ANIM_DEG;
        next.set(v.id, { from: jump ? to : from, to, t0: now, props });
      }
      anims = next;
      for (const id of lineShapes.keys()) if (!next.has(id)) lineShapes.delete(id); // trenes que ya no están
      kick();
    },

    setEvents(list) {
      eventList = list;
      if (!loaded) return;
      // La elegida, con sus datos nuevos (puede haber cambiado de sitio o de zona); si ya no está, se queda donde estaba.
      if (selectedEvent && !Number.isFinite(selectedEvent.endedAt)) {
        const fresh = list.find((e) => e.id === selectedEvent.id);
        if (fresh) setEventSel(fresh);
      }
      const areas = list.filter((e) => e.geometry);
      map.getSource('areas').setData({
        type: 'FeatureCollection',
        // Los rojos al final para que se dibujen por encima de los amarillos.
        features: areas.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]).map((e) => ({
          type: 'Feature', geometry: e.geometry, properties: { id: e.id, level: e.level },
        })),
      });
      map.getSource('events').setData({
        type: 'FeatureCollection',
        features: list.filter((e) => !e.geometry && e.lat !== null && e.lon !== null && e.lat !== undefined).map((e) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [e.lon, e.lat] },
          properties: { id: e.id, category: e.category, type: e.type, severity: e.severity, closed: !!e.closed, magnitude: e.magnitude ?? 0, frp: e.frp ?? 0 },
        })),
      });
    },

    setLines(collection) {
      lineFeatures = collection.features ?? [];
      byShape = new Map();
      byNetwork = new Map();
      lineShapes.clear();
      for (const f of lineFeatures) {
        for (const id of f.properties.shapes ?? []) byShape.set(`${f.properties.network}|${id}`, f);
        if (f.geometry?.type !== 'LineString') continue;
        if (!byNetwork.has(f.properties.network)) byNetwork.set(f.properties.network, []);
        byNetwork.get(f.properties.network).push(f);
      }
      if (loaded) map.getSource('lines').setData(collection);
    },

    setStations(list) {
      if (!loaded) return;
      map.getSource('stations').setData({
        type: 'FeatureCollection',
        features: list.map((s) => ({
          type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
          properties: { code: s.code, name: s.name, ...(s.networkId ? { net: s.networkId } : {}) },
        })),
      });
    },

    setModes(modes) {
      modeFilter = modes;
      applyFilters();
    },

    /**
     * Muestra sólo los trenes y sucesos indicados (alertas seleccionadas) de las capas que estén
     * encendidas; quien llama enciende antes las que hagan falta. Con null se vuelve a los
     * filtros normales.
     * @param {{ vehicleIds: string[], eventIds: string[] } | null} f
     */
    setFocus(f) {
      focus = f;
      applyFilters();
    },

    /** Encuadra una lista de puntos [lon, lat]. */
    fitTo: (points) => fitPoints(points),

    setObras(on) {
      showObras = on;
      if (loaded) map.setLayoutProperty('ev-works', 'visibility', on ? 'visible' : 'none');
    },

    setGroupVisible(group, visible) {
      if (!loaded) return;
      for (const id of LAYER_GROUPS[group] ?? []) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
    },

    /** Centra un punto dejando libre el hueco de la ficha y del panel de capas. */
    flyTo(lon, lat, zoom = 11) {
      map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), zoom), speed: 1.6, offset: centerOffset() });
    },

    /** Selecciona un tren: anillo, recorrido reciente, sus paradas y ficha. La × de la ficha sólo la cierra. */
    showVehicle(v) {
      setSelected(v.id);
      stopsFramedFor = null; // también si ya estaba seleccionado: se vuelve a encuadrar su viaje
      selectedVehicle = v;
      const route = drawRoute(v);
      lastRoute = route;
      card.show(vehicleDetail(v, !!route, tripStops));
      loadTrack(v);
    },

    /** Actualiza la ficha y, cada 15 s, el recorrido del tren seleccionado cuando llegan datos. */
    refreshVehicle(v) {
      if (selectedId !== v.id) return;
      const was = selectedVehicle;
      selectedVehicle = v;
      const route = drawRoute(v);
      lastRoute = route;
      if (card.open) card.show(vehicleDetail(v, !!route, tripStops));
      // Un autobús que esperaba su carretera y ya la tiene: su recorrido y lo que le queda, ya (no a los 15 s).
      const gotRoad = was?.id === v.id && was.roadPending && !v.roadPending;
      if (gotRoad || Date.now() - trackFetchedAt > 15_000) loadTrack(v);
    },

    selectedVehicleId: () => selectedId,

    showEvent(e) {
      setSelected(null);
      setStation(null);
      showEventCard(e);
    },

    /** Ficha de una estación con sus trenes (ver station-board.js); se repinta al llegar datos. */
    showStation(station, board) {
      setSelected(null);
      setTripStops(null); // las de una cancelación abierta antes
      setStation(station.code);
      card.show(stationDetail(station, board));
    },

    refreshStation(station, board) {
      if (selectedStation === station.code && card.open) card.show(stationDetail(station, board));
    },

    selectedStationCode: () => selectedStation,

    /** Un aviso corto en el sitio de la ficha (un enlace compartido de algo que ya no está en el directo). */
    showMessage(title, text) {
      setSelected(null);
      setStation(null);
      setEventSel(null);
      setTripStops(null);
      card.show(`<div class="pop"><h3>${esc(title)}</h3><p>${esc(text)}</p></div>`);
    },

    /** Estado de las fuentes (/api/health): de ahí salen la atribución y la fecha de cada ficha. */
    setSources(health) {
      sourcesById = new Map(health.map((s) => [s.id, s]));
    },

    setTrails(collection) {
      if (loaded) map.getSource('trails').setData(collection ?? EMPTY);
    },
  };
}

// Más de esto entre dos posiciones seguidas es un rato largo sin datos: el camino real no se conoce
// y una recta cruzaría el mapa por donde no hay vía. Los huecos más cortos se unen: suelen ser
// túneles (el más largo de España, Guadarrama, tiene 28 km), y por dentro la recta se parece a la vía.
const TRACK_GAP_KM = 30;

/** Recorrido [{lat, lon}] → tramos [[lon, lat], …] partidos donde faltan datos. */
export function trackParts(track) {
  const parts = [];
  let part = [];
  for (const [i, p] of track.entries()) {
    const prev = track[i - 1];
    if (prev) {
      const km = Math.hypot((p.lat - prev.lat) * 111.2, (p.lon - prev.lon) * 111.2 * Math.cos((p.lat * Math.PI) / 180));
      if (km > TRACK_GAP_KM) {
        parts.push(part);
        part = [];
      }
    }
    part.push([p.lon, p.lat]);
  }
  if (part.length) parts.push(part);
  return parts;
}

/** Icono rasterizado para MapLibre (rombo, cuadrado o triángulo de 14 px a doble resolución). */
/** Anillo discontinuo (un sitio aproximado), a doble resolución: 31 px de radio en pantalla. */
export function dashedRing(color) {
  const size = 72 * 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.strokeStyle = color;
  g.lineWidth = 6;
  g.setLineDash([14, 10]);
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2 - 10, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = color;
  g.globalAlpha = 0.12;
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2 - 13, 0, Math.PI * 2);
  g.fill();
  return { width: size, height: size, data: g.getImageData(0, 0, size, size).data };
}

export function icon(shape, fill, stroke) {
  const size = 28;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.scale(2, 2);
  g.beginPath();
  if (shape === 'diamond') {
    g.moveTo(7, 1.2); g.lineTo(12.8, 7); g.lineTo(7, 12.8); g.lineTo(1.2, 7);
  } else if (shape === 'square') {
    g.rect(2.2, 2.2, 9.6, 9.6);
  } else if (shape === 'arrow') {
    g.moveTo(7, 2); g.lineTo(12, 11); g.lineTo(7, 8.6); g.lineTo(2, 11);
  } else {
    g.moveTo(7, 1.5); g.lineTo(12.8, 12.3); g.lineTo(1.2, 12.3);
  }
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = 1.4;
  g.strokeStyle = stroke;
  g.stroke();
  return { width: size, height: size, data: g.getImageData(0, 0, size, size).data };
}

/** Icono de las cancelaciones: un círculo del color de su gravedad con un aspa oscura (`faded`: desvaído,
 * las que su fuente ya no publica). */
export function cancelIcon(fill, { faded = false } = {}) {
  const size = 28;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.scale(2, 2);
  if (faded) g.globalAlpha = 0.5;
  g.beginPath();
  g.arc(7, 7, 5.9, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = 1.2;
  g.strokeStyle = '#0d0d0d';
  g.stroke();
  g.beginPath();
  g.moveTo(4.6, 4.6); g.lineTo(9.4, 9.4); g.moveTo(9.4, 4.6); g.lineTo(4.6, 9.4);
  g.lineWidth = 1.7;
  g.lineCap = 'round';
  g.stroke();
  return { width: size, height: size, data: g.getImageData(0, 0, size, size).data };
}

/** Icono de los trenes sin datos: un círculo gris claro con una interrogación oscura. */
export function missingIcon() {
  const size = 28;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.scale(2, 2);
  g.beginPath();
  g.arc(7, 7, 5.9, 0, Math.PI * 2);
  g.fillStyle = '#b9b8b2';
  g.fill();
  g.lineWidth = 1.2;
  g.strokeStyle = '#0d0d0d';
  g.stroke();
  g.fillStyle = '#0d0d0d';
  g.font = 'bold 9px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('?', 7, 7.6);
  return { width: size, height: size, data: g.getImageData(0, 0, size, size).data };
}

/**
 * Iconos de los avisos oficiales: 'luz' (corte de luz), un rayo amarillo sobre un círculo oscuro;
 * 'plan' (plan de emergencias), un escudo con «!» del color de su nivel.
 */
export function emergencyIcon(kind, color = '#ec835a') {
  const size = 36;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.scale(2, 2);
  g.lineJoin = 'round';
  if (kind === 'luz') {
    g.beginPath(); g.arc(9, 9, 7.9, 0, Math.PI * 2);
    g.fillStyle = '#0d0d0d'; g.fill();
    g.lineWidth = 1.4; g.strokeStyle = '#ffd23f'; g.stroke();
    g.beginPath();
    g.moveTo(10.4, 3.2); g.lineTo(5.6, 10); g.lineTo(8.7, 10); g.lineTo(7.6, 14.8); g.lineTo(12.4, 7.7); g.lineTo(9.3, 7.7);
    g.closePath(); g.fillStyle = '#ffd23f'; g.fill();
  } else {
    g.beginPath();
    g.moveTo(9, 1.4); g.lineTo(15.6, 3.9); g.lineTo(15.6, 8.6);
    g.bezierCurveTo(15.6, 12.6, 12.8, 15.4, 9, 16.7); g.bezierCurveTo(5.2, 15.4, 2.4, 12.6, 2.4, 8.6);
    g.lineTo(2.4, 3.9); g.closePath();
    g.fillStyle = color; g.fill();
    g.lineWidth = 1.4; g.strokeStyle = '#0d0d0d'; g.stroke();
    g.fillStyle = '#0d0d0d';
    g.beginPath(); g.roundRect(8.05, 4.6, 1.9, 6, 0.9); g.fill();
    g.beginPath(); g.arc(9, 12.7, 1.1, 0, Math.PI * 2); g.fill();
  }
  return { width: size, height: size, data: g.getImageData(0, 0, size, size).data };
}

/** Ficha fija sobre el mapa (sustituye a las ventanas emergentes, que tapaban el recorrido). */
function createDetailCard(host, onVehicle, onEvent) {
  const el = document.createElement('div');
  el.className = 'card detail';
  el.hidden = true;
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', t('Detalle del elemento seleccionado'));
  el.innerHTML = `<button type="button" class="detail-close" aria-label="${esc(t('Cerrar ficha'))}">×</button><div class="detail-body"></div>`;
  el.querySelector('.detail-close').addEventListener('click', () => { el.hidden = true; });
  // Si se abre o se cierra la lista de paradas, se queda así al repintar la ficha ('toggle' no sube: captura).
  el.addEventListener('toggle', (ev) => {
    if (ev.target.dataset?.keep === 'stops') stopsListOpen = ev.target.open;
  }, true);
  // Los trenes de la ficha de una estación abren la del tren.
  el.addEventListener('click', (ev) => {
    const train = ev.target.closest('[data-vehicle]');
    if (train) onVehicle(train.dataset.vehicle);
    const other = ev.target.closest('[data-event]');
    if (other) onEvent?.(other.dataset.event);
  });
  host.appendChild(el);
  return {
    show(html) {
      el.querySelector('.detail-body').innerHTML = html;
      el.hidden = false;
    },
    hide() { el.hidden = true; },
    get open() { return !el.hidden; },
  };
}


function stationDetail(st, { stopped, arriving, notices, lines, connections = [], cancellations = [], missing = [] }) {
  const train = (v, when) => `<li><button type="button" class="link" data-vehicle="${esc(v.id)}">${esc(vehicleTitle(v))}</button>
    ${v.destination ? ` → ${esc(v.destination)}` : ''}${v.platform ? ` · ${esc(t('vía {platform}', { platform: v.platform }))}` : ''}${when ? ` · ${esc(when)}` : ''}
    <span class="st-delay">${esc(fmtDelay(v))}</span></li>`;
  const when = (v) => (v.nextEta ? fmtLocalHour(v.nextEta) : Number.isFinite(v.nextInMinutes) ? t('en {n} min', { n: v.nextInMinutes }) : '');
  const list = (items, empty) => (items.length ? `<ul class="st-list">${items.join('')}</ul>` : `<p class="st-empty">${empty}</p>`);
  const chips = (ls) => `<div class="st-lines">${ls.map((l) => `<span class="st-line" style="--line:${esc(l.color ?? '#898781')}" title="${esc(l.network ?? '')}">${esc(l.line)}</span>`).join('')}</div>`;
  const link = (url, label) => (safeUrl(url) ? `<a href="${esc(safeUrl(url))}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>` : '');
  const meta = [st.network, st.place, st.province && st.province !== st.place ? st.province : null, st.cercanias ? 'Cercanías / Rodalies' : null].filter(Boolean);
  const address = [st.address, [st.postalCode, st.place].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const accessible = { true: t('Sí'), false: t('No'), partial: t('En parte') }[st.accessible] ?? t('Sin datos');
  const rows = [
    address && [t('Dirección'), address],
    [t('Accesible en silla de ruedas'), st.accessibleSource ? t('{value} (según {source})', { value: accessible, source: st.accessibleSource }) : accessible],
    st.opened && [t('Inaugurada'), String(st.opened)],
    st.tracks && [t('Vías'), String(st.tracks)],
    st.metricGauge && [t('Ancho de vía'), t('Métrico (antigua FEVE)')],
    !st.networkId && [t('Código'), st.code],
  ].filter(Boolean);
  // Las de otras redes salen del GTFS de su operador en el NAP: su atribución y la fecha de sus datos.
  // «Powered by MITRAMS», «Powered by CRTM» y «Powered by TRAM Barcelona» van con su enlace, como pide
  // su licencia (igual que en el pie del mapa).
  // Las de Renfe, de sus datos abiertos: «Origen de los datos: Renfe Operadora» y el día en que se descargaron.
  // La atribución va tal cual en los dos idiomas: es la fórmula que pide cada licencia.
  const day = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso ?? '') ? iso.slice(0, 10).split('-').reverse().join('/') : null);
  const updated = day(st.source?.updated);
  const downloaded = day(st.source?.downloaded);
  const creditText = st.source?.credit ?? (st.networkId ? null : 'Origen de los datos: Renfe Operadora');
  const dated = updated ? ` · ${esc(t('actualizados el {date}', { date: updated }))}`
    : downloaded ? ` · ${esc(t('descargados el {date}', { date: downloaded }))}` : '';
  const source = creditText ? `<p class="st-source">${t('Datos de la estación: {credit}', { credit: creditHtml(creditText) })}${dated}</p>` : '';
  // La foto viene de Wikimedia Commons: su licencia pide citar título, autor y licencia junto a ella.
  // El título es el nombre del fichero, que enlaza a su página en Commons.
  const photoTitle = st.photo ? photoTitleOf(st.photo.page) : null;
  const photoBy = photoTitle ? t('Foto: {title}, de {author}', { title: link(st.photo?.page, photoTitle), author: esc(st.photo?.author) })
    : t('Foto: {author}', { author: esc(st.photo?.author) });
  const photo = st.photo && safeUrl(st.photo.url) ? `<figure class="st-photo"><img src="${esc(safeUrl(st.photo.url))}" alt="${esc(t('Estación de {name}', { name: st.name }))}" loading="lazy">
    <figcaption>${photoBy} · ${st.photo.licenseUrl ? link(st.photo.licenseUrl, st.photo.license) : esc(st.photo.license)} · ${photoTitle ? 'Wikimedia Commons' : link(st.photo.page, 'Wikimedia Commons')}</figcaption></figure>` : '';
  // Sólo enlaces: no se carga nada de esas webs hasta que se pulsan. El de Google Maps usa su
  // formato público de enlaces (Maps URLs): en el móvil abre la app con la ruta hasta la estación.
  const links = [
    link(`https://www.google.com/maps/dir/?api=1&destination=${st.lat},${st.lon}`, t('Cómo llegar (Google Maps)')),
    link(st.wikipedia, 'Wikipedia'),
    link(st.sheet, t('Ficha técnica de Renfe (PDF, 2019)')),
    link(`https://www.openstreetmap.org/?mlat=${st.lat}&mlon=${st.lon}#map=17/${st.lat}/${st.lon}`, 'OpenStreetMap'),
  ].filter(Boolean);
  // Hora de una cancelación en esta estación: la del horario, que ya no se cumple.
  const cancelledAt = (c) => (c.first ? t('salía a las {time}', { time: c.time }) : c.last ? t('llegaba a las {time}', { time: c.time }) : t('pasaba a las {time}', { time: c.time }));
  const missingAt = (c) => (c.passed
    ? (c.first ? t('salía a las {time} según su horario', { time: c.time }) : t('pasaba a las {time} según su horario', { time: c.time }))
    : c.first ? t('sale a las {time} según su horario', { time: c.time })
      : c.last ? t('llega a las {time} según su horario', { time: c.time }) : t('pasa a las {time} según su horario', { time: c.time }));
  return `<div class="pop">${photo}<h3>${esc(st.name)}</h3>${shareButton('estacion', st.code, st.name)}${followControls(st)}${telegramFollow(st.follow)}${meta.length ? `<p class="st-meta">${esc(meta.join(' · '))}</p>` : ''}
    ${lines.length ? chips(lines) : ''}
    <h4>${t('En la estación ahora')}</h4>${list(stopped.map((v) => train(v)), t('Ningún tren parado ahora mismo.'))}
    <h4>${t('Próximos trenes')}</h4>${list(arriving.map((v) => train(v, when(v))), t('Ningún tren en camino con datos en directo.'))}
    ${notices.length ? `<h4>${t('Avisos de Renfe')}</h4><ul class="st-list">${notices.map((e) => `<li>${esc(tx(e.description ?? e.title))}</li>`).join('')}</ul>` : ''}
    ${cancellations.length ? `<h4>${t('Cancelaciones que pasan por aquí')}</h4><ul class="st-list">${cancellations.map((c) => `<li><button type="button" class="link" data-event="${esc(c.id)}">${esc(tx(c.title))}</button>${c.time ? ` · ${esc(cancelledAt(c))}` : ''}${c.skipped ? ` · <strong>${t('no para aquí')}</strong>` : ''}${c.withdrawn ? ` · ${t('ya no se publica')}` : ''}</li>`).join('')}</ul>` : ''}
    ${missing.length ? `<h4>${t('Trenes sin datos que pasan por aquí')}</h4><ul class="st-list">${missing.map((c) => `<li><button type="button" class="link" data-event="${esc(c.id)}">${esc(tx(c.title))}</button>${c.time ? ` · ${esc(missingAt(c))}` : ''}</li>`).join('')}</ul>` : ''}
    ${connections.length ? `<h4>${t('Conexiones a pie')}</h4>${chips(connections)}` : ''}
    <dl>${rows.map(([k, val]) => `<dt>${esc(k)}</dt><dd>${val?.html ?? esc(val)}</dd>`).join('')}</dl>
    <p class="st-links">${links.join(' · ')}</p>${source}
    <div class="note">${st.networkId
    ? t('Salen los trenes con posición en directo o estimada a partir del horario; los horarios completos están en la web del operador. Pulsa un tren para ver su ficha.')
    : t('Sólo salen los trenes que publican su posición en directo; los horarios completos están en la web del operador. Pulsa un tren para ver su ficha.')}</div></div>`;
}

// Fuentes por id, de /api/health. Las licencias (TMB, AMB, TRAM, Renfe…) piden citar la fuente y la
// fecha de actualización donde se ven sus datos: en la ficha de cada tren y de cada suceso.
let sourcesById = new Map();

// Nombre de la fila con la atribución: las fichas la cambian por la del suceso (ver cancellationDetail).
const ATTRIBUTION_ROW = t('Atribución');

/**
 * Filas «Atribución» y «Actualizado» de una ficha: el texto que pide la licencia (en un grupo de
 * operadores, la del suyo) y la fecha del horario o la hora del dato según la fuente. Si aún no se
 * conoce, la hora a la que se leyó.
 */
function sourceRows(id, operator) {
  const s = sourcesById.get(id);
  if (!s) return [[t('Fuente'), id]]; // todavía sin el estado de las fuentes
  const schedule = s.datasetUpdatedBy?.[operator] ?? s.datasetUpdated;
  const dates = [
    schedule && t('horario del {date}', { date: fmtDate(schedule) }),
    s.sourceTime ? t('datos {when}', { when: fmtDataTime(s.sourceTime) }) : !schedule && s.lastOk && t('leídos {when}', { when: fmtDataTime(s.lastOk) }),
  ].filter(Boolean);
  // «Atribución» y no «Fuente»: muchas ya empiezan por «Fuente: …» u «Origen de los datos: …».
  // La atribución va como HTML: las que lo piden llevan su enlace (ver creditHtml). Tal cual en los dos idiomas.
  return [[ATTRIBUTION_ROW, { html: creditHtml(s.operatorLicenses?.[operator] ?? s.license ?? s.name) }], dates.length && [t('Actualizado'), dates.join(' · ')]];
}

/** Las filas de la fuente, con la atribución del propio suceso si la trae (la de su tiempo real). */
const eventSourceRows = (e) => sourceRows(e.source).map((r) => (r && r[0] === ATTRIBUTION_ROW && e.credit ? [ATTRIBUTION_ROW, { html: creditHtml(e.credit) }] : r));

/**
 * Ficha de una cancelación: qué tren, de dónde a dónde y a qué hora, qué paradas se suprimen, quién lo
 * publica, en qué fichero y desde cuándo lo ve el radar (las fuentes no dicen cuándo lo publicaron).
 */
export function cancellationDetail(e, now = Date.now()) {
  const trip = e.trip;
  const bus = trip.mode === 'bus';
  const skippedWhere = trip.skipped?.length === 1 ? trip.skipped[0]
    : bus ? tn('{n} parada', '{n} paradas', trip.skipped?.length ?? 0) : tn('{n} estación', '{n} estaciones', trip.skipped?.length ?? 0);
  const was = e.type === 'cancelado' ? t('Cancelado: no circula')
    : trip.endsAt ? t('Circula, pero termina en {stop}', { stop: trip.endsAt })
      : trip.startsAt ? t('Circula, pero empieza en {stop}', { stop: trip.startsAt })
        : t('Circula sin parar en {stop}', { stop: skippedWhere });
  // Una que su fuente ya no publica: lo que decía y cuándo lo retiró.
  const state = e.withdrawn
    ? t('Ya no lo publica (desde las {time}). Lo que decía: {was}', { time: fmtTime(e.withdrawn), was: `${was.charAt(0).toLowerCase()}${was.slice(1)}` })
    : was;
  // El texto del aviso es el de la fuente: tal cual.
  const link = (n) => {
    const url = safeUrl(n.url && !/^https?:/i.test(n.url) ? `https://${n.url}` : n.url);
    return { html: `${esc(n.text)}${url ? ` <a href="${esc(url)}" target="_blank" rel="noopener">${t('Más información')}</a>` : ''}` };
  };
  const who = [trip.service, trip.line, trip.number].filter((x, i, all) => x && all.indexOf(x) === i).join(' ');
  const feedLink = (name, url) => {
    const safe = safeUrl(url);
    return safe ? `<a href="${esc(safe)}" target="_blank" rel="noopener">${esc(tx(name))}</a>` : esc(tx(name));
  };
  // El mismo tren en otro feed del operador (los regionales de Rodalies también van en el de AV/LD/MD).
  const also = (trip.alsoIn ?? []).map((o) => ` ${o.withdrawn
    ? t('y en su {feed} (como {as}; ahí dejó de publicarlo a las {time})', { feed: feedLink(o.feed, o.feedUrl), as: esc(o.as), time: fmtTime(o.withdrawn) })
    : t('y en su {feed} (como {as})', { feed: feedLink(o.feed, o.feedUrl), as: esc(o.as) })}`).join('');
  const published = { html: `${t('{publisher}, en su {feed}', { publisher: esc(trip.publisher), feed: feedLink(trip.feed, trip.feedUrl) })}${also}` };
  const today = fmtDate(e.seen) === fmtDate(now);
  const at = today ? t('a las {time}', { time: fmtTime(e.seen) }) : t('el {date} a las {time}', { date: fmtDate(e.seen), time: fmtTime(e.seen) });
  const seen = e.seen ? t('{publisher} no dice cuándo lo publicó. El radar lo vio por primera vez {at} ({ago})', { publisher: trip.publisher, at, ago: timeAgo(e.seen, now) })
    + (e.seenAtStart ? t('; ya estaba publicado cuando el radar empezó a leer esta fuente, así que pudo publicarse antes') : '') : null;
  const until = e.withdrawn && t('{publisher} dejó de publicarlo a las {time}', { publisher: trip.publisher, time: fmtTime(e.withdrawn) })
    + (trip.withdrawnAfterArrival === true ? t(', después de su hora de llegada: lo normal con los viajes que ya han pasado')
      : trip.withdrawnAfterArrival === false ? t(', antes de su hora de llegada: puede que al final circule') : '')
    + t('. Se ve aquí hasta medianoche');
  const rows = [
    [t('Estado'), state],
    [t('Gravedad'), SEVERITY_LABEL[e.severity] ?? e.severity],
    [bus ? t('Línea') : t('Tren'), who || null],
    [t('Operador'), trip.operator],
    trip.origin && trip.destination && [t('Recorrido'), `${trip.origin} → ${trip.destination}`],
    trip.departure && [t('Salida según el horario'), t('{time}, de {stop}', { time: trip.departure, stop: trip.origin })],
    trip.arrival && [t('Llegada según el horario'), t('{time}, a {stop}', { time: trip.arrival, stop: trip.destination })],
    [t('Día'), trip.date ? fmtDate(Date.parse(`${trip.date}T12:00:00Z`)) : t('{publisher} no lo dice en su tiempo real', { publisher: trip.publisher })],
    trip.trips > 1 && [t('Expediciones afectadas'), String(trip.trips)],
    trip.skipped?.length && [t('Paradas suprimidas'), trip.skipped.join('; ')],
    trip.reason && [t('Motivo'), trip.reason], // el motivo que da el operador: tal cual
    trip.notice && [t('Aviso de {publisher}', { publisher: trip.publisher }), link(trip.notice)],
    ...(trip.lineNotices ?? []).map((n, i) => [i === 0 ? (trip.line ? t('Avisos de la {line}', { line: trip.line }) : t('Avisos de la línea')) : '', link(n)]),
    [t('Lo publica'), published],
    seen && [t('Desde cuándo'), seen],
    e.withdrawn && [t('Hasta cuándo'), until],
    trip.cancelled && trip.running && [t('Ojo'), t('{publisher} lo da a la vez como cancelado y en servicio (con su retraso, su posición o paradas suprimidas)', { publisher: trip.publisher })],
    // La atribución de su tiempo real (la de la fuente puede hablar de la posición estimada: Euskotren, AMB).
    ...eventSourceRows(e),
  ].filter((r) => r && r[1]);
  const list = trip.stops?.length > 1 ? cancelledStopsHtml(trip.stops, e.type === 'cancelado') : '';
  return `<div class="pop"><h3>${esc(tx(e.title, e.source))}</h3>${shareButton('incidencia', e.id, tx(e.title, e.source))}${followControls(trip)}${telegramFollow(trip.follow, trip.mode, { line: trip.line, service: trip.service, operator: trip.operator })}${e.description ? `<p>${esc(tx(e.description, e.source))}</p>` : ''}
    <dl>${rows.map(([k, val]) => `<dt>${esc(k)}</dt><dd>${val?.html ?? esc(val)}</dd>`).join('')}</dl>
    ${punctualitySlot(trip.follow)}${list}
    <div class="note">${t('Las horas son las del horario del operador. Si el operador deja de publicarlo, sigue aquí hasta medianoche como «ya no lo publica»; si su fuente deja de responder, se muestra como mucho una hora más.')}</div></div>`;
}

/**
 * Ficha de un tren sin datos: según su horario debería estar circulando y su operador no publica nada de él.
 * No es una cancelación: no se sabe si circula.
 */
export function missingTrainDetail(e, now = Date.now()) {
  const trip = e.trip;
  const who = [trip.service, trip.number].filter(Boolean).join(' ');
  const feed = safeUrl(trip.feedUrl);
  const looked = feed
    ? { html: t('{feed} de {publisher}', { feed: `<a href="${esc(feed)}" target="_blank" rel="noopener">${esc(tx(trip.feed))}</a>`, publisher: esc(trip.publisher) }) }
    : t('{feed} de {publisher}', { feed: tx(trip.feed), publisher: trip.publisher });
  const today = fmtDate(e.seen) === fmtDate(now);
  const rows = [
    [t('Estado'), t('Sin datos: {publisher} no publica nada de este tren. No se sabe si circula', { publisher: trip.publisher })],
    [t('Tren'), who || null],
    [t('Operador'), trip.operator],
    trip.origin && trip.destination && [t('Recorrido'), `${trip.origin} → ${trip.destination}`],
    trip.departure && [t('Salida según el horario'), t('{time}, de {stop}', { time: trip.departure, stop: trip.origin })],
    trip.arrival && [t('Llegada según el horario'), t('{time}, a {stop}', { time: trip.arrival, stop: trip.destination })],
    trip.between && [t('Ahora iría'), t('entre {from} y {to}, según su horario', { from: trip.between[0], to: trip.between[1] })],
    trip.date && [t('Día'), fmtDate(Date.parse(`${trip.date}T12:00:00Z`))],
    [t('Qué se ha mirado'), looked],
    [t('Qué falta'), t('Su posición, su retraso y su cancelación: no sale en ninguno de los dos ficheros')],
    e.seen && [t('Desde cuándo'), t('El radar lo echa en falta desde las {when} ({ago})', { when: `${today ? '' : `${fmtDate(e.seen)} `}${fmtTime(e.seen)}`, ago: timeAgo(e.seen, now) })],
    ...eventSourceRows(e),
  ].filter((r) => r && r[1]);
  const list = trip.stops?.length > 1 ? missingStopsHtml(trip.stops) : '';
  return `<div class="pop"><h3>${esc(tx(e.title, e.source))}</h3>${shareButton('incidencia', e.id, tx(e.title, e.source))}${followControls(trip)}${telegramFollow(trip.follow, trip.mode, { line: trip.line, service: trip.service, operator: trip.operator })}${e.description ? `<p>${esc(tx(e.description, e.source))}</p>` : ''}
    <dl>${rows.map(([k, val]) => `<dt>${esc(k)}</dt><dd>${val?.html ?? esc(val)}</dd>`).join('')}</dl>
    ${punctualitySlot(trip.follow)}${list}
    <div class="note">${t('Sale si, según el horario publicado, debería llevar más de 10 minutos circulando y le quedan más de 5 para llegar, y su operador no publica ni su posición ni su retraso ni su cancelación. Puede circular sin que se publique, o no circular sin que se haya publicado su cancelación.')}</div></div>`;
}

/** Paradas del tren sin datos, con su hora del horario; en gris, las que ya debería haber pasado. */
function missingStopsHtml(stops) {
  const items = stops.map((s, i) => {
    const cls = [s.passed && 'passed', (i === 0 || i === stops.length - 1) && 'end'].filter(Boolean).join(' ');
    return `<li${cls ? ` class="${cls}"` : ''}><span class="ts-name">${esc(s.name)}</span>${s.time ? `<span class="ts-time">${esc(s.time)}</span>` : ''}</li>`;
  }).join('');
  return `<details class="trip-stops" open><summary>${t('Paradas según su horario · {n}', { n: stops.length })}</summary><ol>${items}</ol></details>`;
}

/** Paradas del viaje cancelado, con su hora del horario y las suprimidas tachadas. */
function cancelledStopsHtml(stops, whole) {
  const skipped = stops.filter((s) => s.skipped).length;
  const summary = whole ? t('Paradas del viaje cancelado · {n}', { n: stops.length })
    : tn('Paradas · {n} suprimida de {total}', 'Paradas · {n} suprimidas de {total}', skipped, { total: stops.length });
  const items = stops.map((s, i) => {
    const cls = [s.skipped && 'skipped', (i === 0 || i === stops.length - 1) && 'end'].filter(Boolean).join(' ');
    const when = [s.time, s.skipped && t('suprimida')].filter(Boolean).join(' · ');
    return `<li${cls ? ` class="${cls}"` : ''}><span class="ts-name">${esc(s.name)}</span>${when ? `<span class="ts-time">${esc(when)}</span>` : ''}</li>`;
  }).join('');
  return `<details class="trip-stops cancelled-stops" open><summary>${summary}</summary><ol>${items}</ol></details>`;
}

// La lista de paradas de la ficha se queda abierta o cerrada como la deje cada uno (la ficha se repinta
// con cada lectura); hasta entonces, abierta en pantallas anchas y cerrada en el móvil.
let stopsListOpen = null;

// Cómo se llama un vehículo de cada tipo en la nota de su recorrido (modeNoun da el nombre en español).
const NOUN = { tren: t('tren'), metro: t('metro'), tranvía: t('tranvía'), autobús: t('autobús'), vehículo: t('vehículo') };
const kmFmt = new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 });

/**
 * @param {object} v  @param {boolean} [onRoute] se dibuja lo que le queda hasta su final
 * @param {import('./trip-stops.js').TripStops|null} [stops] paradas de su viaje
 */
function vehicleDetail(v, onRoute = false, stops = null) {
  // La vía es la de una estación (en la que está parado o a la que llega), nunca la del trayecto:
  // va pegada a esa estación para que no se lea como la vía por la que circula.
  const via = v.platform ? ` · ${t('vía {platform}', { platform: v.platform })}` : '';
  const nextIn = v.nextEta ? ` (${fmtLocalHour(v.nextEta)})` : v.nextInMinutes !== undefined && v.nextInMinutes !== null ? ` (${t('en {n} min', { n: v.nextInMinutes })})` : '';
  // Lo que devolvería Renfe si llegara así a su destino: sólo si el retraso que publica ya llega a un escalón.
  const compensation = compensationFor(v);
  const rows = [
    [t('Tipo'), MODE_LABEL[v.mode] ?? v.mode],
    (v.origin || v.destination) && [t('Recorrido'), `${v.origin ?? '?'} → ${v.destination ?? '?'}`],
    [t('Retraso'), fmtDelay(v)],
    compensation && [t('Indemnización'), { html: compensationHtml(compensation) }],
    v.current && [v.stopped ? t('Parado en') : v.mode === 'bus' ? t('Última parada') : t('Última estación'), `${v.current}${v.stopped ? via : ''}`],
    // El operador lo da parado en una estación lejos de su posición: la del mapa no está al día.
    v.farFromStop && v.current && [t('Posición'), t('{who} la da a {km} km de {stop}: puede que no esté al día', {
      who: v.source?.startsWith('renfe') ? 'Renfe' : t('El operador'), km: kmFmt.format(v.farFromStop), stop: v.current,
    })],
    v.next && [t('Próxima'), `${v.next}${nextIn}${v.stopped ? '' : via}`],
    v.area && [t('Localidad'), v.area], // la población de la estación en la que está o por la que acaba de pasar
    v.rollingStock && [t('Material'), v.rollingStock],
    v.fixTime && ['GPS', timeAgo(v.fixTime)],
    ...sourceRows(v.source, v.operator),
    // Su horario no trae el trazado: su recorrido va por la carretera entre sus paradas, de CartoCiudad (su atribución,
    // tal cual en los dos idiomas).
    v.byRoad && [t('Por carretera'), { html: `${creditHtml('Obra derivada de CartoCiudad 2026 CC-BY 4.0 scne.es')} · ${esc(t('aproximado: no tiene en cuenta el sentido de las calles'))}` }],
  ].filter(Boolean);
  const aheadText = (how) => t('La <strong>línea azul clara continua</strong> (con borde oscuro) es lo que le queda hasta {destination}{how}. ', {
    destination: esc(v.destination ?? t('su destino')), how,
  });
  const ahead = onRoute || v.ahead ? aheadText('') : '';
  const noun = NOUN[modeNoun(v.mode)] ?? modeNoun(v.mode);
  const note = !v.estimated
    ? `${ahead}${t('La <strong>línea azul discontinua</strong> es el recorrido de este {vehicle} en los últimos 45 min (desde que el radar lo sigue). ', { vehicle: esc(noun) })}`
      + t('La × sólo cierra esta ficha; pulsa en una zona vacía del mapa para quitar el recorrido y «Ver todo» para volver a verlo todo.')
    : (v.delay !== null && v.delay !== undefined
      ? t('<strong>Posición estimada</strong> a partir del horario y del retraso real que publica el operador: no es GPS. ')
      : t('<strong>Posición estimada</strong> a partir del horario publicado: no es GPS y no refleja retrasos. '))
      + (v.byRoad
        ? t('Su operador no publica el recorrido entre paradas: va por la carretera más corta entre ellas (CartoCiudad), así que el recorrido es aproximado. ')
        : v.roadPending
          ? t('Su operador no publica el recorrido entre paradas: se está calculando por carretera (CartoCiudad) y en unos segundos se dibuja. ')
          : '')
      + (v.atLastStop
        ? t('El operador no publica el recorrido entre paradas, así que se muestra en la última parada por la que ha pasado.')
        : t('Se mueve a saltos, en cada actualización. Si su ruta tiene trazado publicado, la <strong>línea azul discontinua</strong> es el tramo que habría recorrido en los últimos 45 min según el horario.'))
      + (v.ahead ? ` ${aheadText(t(', según el horario')).trim()}` : '');
  const badge = v.estimated ? `<div class="est-badge">${t('Posición estimada · no es GPS')}</div>` : '';
  const open = stopsListOpen ?? !window.matchMedia('(max-width: 860px)').matches;
  const list = stops ? stopsListHtml(stops, { open }) : '';
  const stopsNote = list ? ` ${t('Los <strong>puntos</strong> son sus paradas: blancos los que le quedan y grises por los que ya ha pasado.')}`
    + (v.estimated ? ` ${t('Sus horas son las del horario.')}` : '') : '';
  return `<div class="pop"><h3>${esc(vehicleTitle(v))}</h3>${badge}${shareButton('vehiculo', v.id, vehicleTitle(v))}${followControls(v)}${telegramFollow(v.follow, v.mode, { line: v.line, service: v.service, operator: v.operator })}<dl>${rows.map(([k, val]) => `<dt>${esc(k)}</dt><dd>${val?.html ?? esc(val)}</dd>`).join('')}</dl>
    ${punctualitySlot(v.follow, { delayKnown: Number.isFinite(v.delay) || typeof v.late === 'boolean' })}
    ${list}<div class="note">${note}${stopsNote}</div></div>`;
}

/**
 * EFFIS devuelve las coordenadas en orden [lat, lon] aunque GeoJSON pide [lon, lat]. Como se pide
 * el área que hay bajo el clic, su primer vértice tiene que estar cerca de él: se mira qué orden
 * encaja y sólo se dan la vuelta si hace falta (así no se rompe si un día EFFIS lo corrige).
 */
function lonLatFeature(f, near) {
  const g = f.geometry;
  const rings = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  const [a, b] = rings[0]?.[0]?.[0] ?? [near.lng, near.lat];
  const swapped = Math.abs(b - near.lng) + Math.abs(a - near.lat) < Math.abs(a - near.lng) + Math.abs(b - near.lat);
  if (!swapped) return f;
  const flip = (poly) => poly.map((ring) => ring.map(([x, y]) => [y, x]));
  return { ...f, geometry: { type: g.type, coordinates: g.type === 'Polygon' ? flip(g.coordinates) : g.coordinates.map(flip) } };
}

/** ¿Está el punto [lon, lat] dentro del (Multi)Polygon? Regla par-impar, con los huecos incluidos. */
function containsPoint(g, [x, y]) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.some((poly) => poly.reduce((inside, ring) => {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }, false));
}

// Cubierta del suelo de EFFIS (clases de CORINE Land Cover), en % del área quemada.
const LAND_COVER = [
  ['BROADLEA', t('Bosque de frondosas')], ['CONIFER', t('Bosque de coníferas')], ['MIXED', t('Bosque mixto')],
  ['SCLEROPH', t('Vegetación esclerófila')], ['TRANSIT', t('Matorral boscoso de transición')],
  ['OTHERNATLC', t('Otros espacios naturales')], ['AGRIAREAS', t('Zonas agrícolas')],
  ['ARTIFSURF', t('Superficies artificiales')], ['OTHERLC', t('Otros usos')],
];

function burntAreaDetail(p) {
  const pct = (v) => `${Math.round(Number(v))} %`; // espacio duro: que el % no salte de línea
  const date = (s) => (s ? s.slice(0, 10).split('-').reverse().join('/') : null);
  const cover = LAND_COVER.filter(([k]) => Number(p[k]) >= 1).sort(([a], [b]) => p[b] - p[a])
    .map(([k, label]) => `${label} ${pct(p[k])}`).join(' · ');
  const place = [p.COMMUNE, p.PROVINCE].filter(Boolean).join(', ');
  const rows = [
    [t('Fecha del incendio'), date(p.FIREDATE)],
    [t('Superficie'), p.AREA_HA ? `${fmtArea(p.AREA_HA)} ha` : null],
    cover && [t('Qué ha ardido'), cover],
    Number(p.PERCNA2K) >= 1 && [t('En Red Natura 2000'), pct(p.PERCNA2K)],
    [t('Actualizado'), date(p.LASTUPDATE)],
    [t('Fuente'), 'Copernicus EFFIS'],
  ].filter((r) => r && r[1]);
  return `<div class="pop"><h3>${place ? t('Área quemada en {place}', { place: esc(place) }) : t('Área quemada')}</h3>
    <dl>${rows.map(([k, val]) => `<dt>${esc(k)}</dt><dd>${val?.html ?? esc(val)}</dd>`).join('')}</dl>
    <div class="note">${t('Perímetro estimado por satélite por el sistema europeo de incendios forestales (EFFIS), no es un dato oficial de extinción.')} <a href="https://forest-fire.emergency.copernicus.eu/apps/effis.csv/" target="_blank" rel="noopener">${t('Ver en EFFIS')}</a></div></div>`;
}

const fmtArea = (ha) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 0 }).format(Number(ha));

// Los avisos oficiales no traen coordenadas: se sitúan en el centro de lo que nombran. La fórmula de
// CartoCiudad (licencia del IGN) va tal cual en los dos idiomas.
const APPROX_LABEL = {
  isla: t('aproximada: el centro de la isla'),
  municipio: t('aproximada: el centro de la localidad (Obra derivada de CartoCiudad 2026 CC-BY 4.0 scne.es)'),
  provincia: t('aproximada: el centro de la provincia'),
  comunidad: t('aproximada: el aviso no dice el lugar exacto (centro de la comunidad)'),
};

/** @param {object} e  @param {object[]} [others] otros avisos oficiales del mismo sitio */
function eventDetail(e, others = []) {
  if (e.category === 'cancelacion' && e.trip) return cancellationDetail(e);
  if (e.category === 'sin-datos' && e.trip) return missingTrainDetail(e);
  const rows = [
    [t('Gravedad'), SEVERITY_LABEL[e.severity] ?? e.severity],
    e.issued && [t('Emitido'), e.issuedDayOnly ? fmtDate(e.issued) : fmtDateTime(e.issued)], // algunas fuentes sólo dan el día
    e.start && [t('Inicio'), fmtDateTime(e.start)],
    e.end && [t('Fin previsto'), fmtDateTime(e.end)],
    e.updated && [t('Última revisión'), fmtDateTime(e.updated)], // de la incidencia en su fuente (DGT)
    e.area && [t('Lugar'), e.area],
    e.approx && [t('Ubicación'), APPROX_LABEL[e.approx] ?? t('aproximada')],
    ...sourceRows(e.source),
  ].filter(Boolean);
  const url = safeUrl(e.url);
  const link = url ? `<div class="note"><a href="${esc(url)}" target="_blank" rel="noopener">${t('Ficha oficial')}</a></div>` : '';
  const more = others.length ? `<h4>${t('Otros avisos oficiales en {area}', { area: esc(e.area) })}</h4><ul class="st-list">${others
    .map((o) => `<li><button type="button" class="link" data-event="${esc(o.id)}">${o.power ? `${t('Corte de luz:')} ` : ''}${esc(tx(o.title, o.source))}</button></li>`).join('')}</ul>` : '';
  // Una incidencia de tráfico: el bot de Telegram puede avisar de lo que pase en su carretera.
  const road = e.category === 'carretera' && e.type !== 'aviso' ? telegramRoad(e.road) : '';
  // Lo que enseña un enlace compartido de una incidencia que ya no está en el directo: lo último que se supo de ella.
  const gone = Number.isFinite(e.endedAt)
    ? `<p class="share-gone" role="status">${esc(t('Ya no está en el directo del radar desde el {when}. Esto es lo último que se supo.', { when: fmtDateTime(e.endedAt) }))}</p>` : '';
  // El título y la descripción: los de la fuente tal cual; los que escribe el radar, traducidos (tx).
  return `<div class="pop"><h3>${esc(tx(e.title, e.source))}</h3>${gone}${shareButton('incidencia', e.id, tx(e.title, e.source))}${gone ? '' : road}${e.description ? `<p>${esc(tx(e.description, e.source))}</p>` : ''}
    <dl>${rows.map(([k, val]) => `<dt>${esc(k)}</dt><dd>${val?.html ?? esc(val)}</dd>`).join('')}</dl>${link}${more}</div>`;
}
