// «Explorar» (/explorar y /en/explore): el botón del mapa que lleva a ella con su punto de novedades, las dos páginas
// (las mismas tarjetas en los dos idiomas, cada una a una página que existe) y los puntos del mapa pequeño.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { EXPLORE_PATH, LATEST, SEEN_KEY, hasUnseen, markSeen } from '../../public/js/novedades.js';
import { telegramUrl } from '../../public/js/explorar.js';
import { miniMapCredits, vehiclePoints } from '../../public/js/minimapa.js';
import { BASEMAP_CREDIT, attribution, vehicleAttribution } from '../../public/js/mapa-base.js';
import { EN } from '../../public/js/i18n/en.js';

const read = (path) => readFile(new URL(`../../public/${path}`, import.meta.url), 'utf8');
const [es, en, index, sitemap, miniSrc] = await Promise.all([read('explorar.html'), read('en/explore.html'), read('index.html'), read('sitemap.xml'), read('js/minimapa.js')]);

/** Un almacenamiento en memoria, como localStorage. */
const memoryStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), data };
};

test('el punto de novedades sale hasta que este navegador abre «Explorar»', () => {
  assert.match(LATEST, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(LATEST).toISOString().slice(0, 10), LATEST, 'una fecha que existe');
  const storage = memoryStorage();
  assert.equal(hasUnseen(storage), true, 'quien nunca ha entrado');
  markSeen(storage);
  assert.equal(storage.data.get(SEEN_KEY), LATEST);
  assert.equal(hasUnseen(storage), false);
  assert.equal(hasUnseen(memoryStorage({ [SEEN_KEY]: '2026-11-01' })), true, 'quien la vio antes de la última novedad');
});

test('sin almacenamiento (bloqueado o que falla) no hay punto: no se podría quitar nunca', () => {
  assert.equal(hasUnseen(null), false);
  assert.equal(hasUnseen({ getItem() { throw new Error('SecurityError'); } }), false);
  assert.doesNotThrow(() => markSeen({ setItem() { throw new Error('QuotaExceededError'); } }));
  assert.doesNotThrow(() => markSeen(null));
});

test('el botón «Explorar» del mapa lleva a la página de su idioma', () => {
  const button = index.match(/<a class="explore" href="([^"]+)"[^>]*data-i18n-attr="href title">/);
  assert.ok(button, 'el botón está en la barra superior');
  assert.equal(button[1], EXPLORE_PATH.es);
  assert.equal(EN[EXPLORE_PATH.es], EXPLORE_PATH.en, 'en inglés, a la página inglesa');
  assert.match(index, /<span class="explore-new" id="explore-new" hidden>/, 'el punto empieza oculto (lo enciende app.js)');
});

/** Las tarjetas de una página: [enlace, título, ¿nueva?]. */
const cards = (html) => [...html.matchAll(/<a class="explorar-tarjeta" href="([^"]+)"[^>]*>[\s\S]*?<span class="explorar-titulo">([^<]+)(<span class="explorar-nuevo">)?/g)]
  .map((m) => [m[1], m[2].trim(), Boolean(m[3])]);

// Las tarjetas, en el mismo orden en las dos páginas: la página española y su versión inglesa.
const PAIRS = [
  ['/puntualidad', '/en/punctuality'],
  ['/indemnizacion-por-retraso', '/en/delay-compensation'],
  ['/el-dia-en-cifras', '/el-dia-en-cifras?lang=en'],
  ['/incidencias-y-emergencias', '/en/incidents-and-emergencies'],
  ['/trenes-en-tiempo-real', '/en/live-trains'],
  ['/metro-tranvia-autobus', '/en/metro-tram-bus'],
  ['/', '/?lang=en'], // el bot de Telegram: su enlace lo pone explorar.js si el servidor tiene bot
  ['/que-es-radar-espana', '/en'],
];

test('las dos páginas tienen las mismas tarjetas, en el mismo orden y con las mismas novedades', () => {
  const [cardsEs, cardsEn] = [cards(es), cards(en)];
  assert.deepEqual(cardsEs.map((c) => c[0]), PAIRS.map((p) => p[0]));
  assert.deepEqual(cardsEn.map((c) => c[0]), PAIRS.map((p) => p[1]));
  assert.deepEqual(cardsEs.map((c) => c[2]), cardsEn.map((c) => c[2]), 'la marca «Nuevo» en las mismas');
  assert.ok(cardsEs.some((c) => c[2]), 'hay alguna novedad');
});

test('cada tarjeta lleva a una página que existe (está en el sitemap o es la de la puntualidad, que hace el servidor)', () => {
  const site = 'https://xn--radarespaa-19a.es';
  const dynamic = new Set(['/puntualidad', '/en/punctuality']);
  for (const [href] of [...cards(es), ...cards(en)]) {
    const path = href.split('?')[0];
    assert.ok(dynamic.has(path) || sitemap.includes(`<loc>${site}${path}</loc>`), `${href} existe`);
  }
});

test('el mapa pequeño vuelve al mapa en directo en el idioma de la página, y la tarjeta del bot empieza oculta', () => {
  assert.match(es, /<a class="minimapa-enlace" href="\/">/);
  assert.match(en, /<a class="minimapa-enlace" href="\/\?lang=en">/);
  for (const html of [es, en]) {
    assert.match(html, /<li id="explorar-telegram" hidden>/);
    assert.match(html, /<link rel="stylesheet" href="\/vendor\/maplibre\/maplibre-gl\.css">/, 'los estilos de MapLibre');
    assert.match(html, /<script type="module" src="\/js\/explorar\.js"><\/script>/);
  }
});

test('el enlace al bot sólo con un nombre de bot válido', () => {
  assert.equal(telegramUrl({ telegram: { bot: 'RadarEspanaBot' } }), 'https://t.me/RadarEspanaBot');
  for (const about of [null, {}, { telegram: null }, { telegram: { bot: '' } }, { telegram: { bot: 'x"><script>' } }, { telegram: { bot: 42 } }]) {
    assert.equal(telegramUrl(about), null, JSON.stringify(about));
  }
});

test('los puntos del mapa pequeño: su clase de retraso, y los estimados sin color', () => {
  const live = {
    vehicles: [
      { id: 'a', lon: -3.7, lat: 40.4, delay: 0 },
      { id: 'b', lon: -3.6, lat: 40.3, delay: 20 },
      { id: 'c', lon: -3.5, lat: 40.2, delay: null, estimated: true },
      { id: 'd', lon: null, lat: 40.1, delay: 3 },
      { id: 'e', lon: -3.4, lat: Number.NaN, delay: 3 },
      { id: 'f', lon: -3.3, lat: 40.0, delay: 50 },
    ],
  };
  const { type, features } = vehiclePoints(live);
  assert.equal(type, 'FeatureCollection');
  assert.deepEqual(features.map((f) => f.geometry.coordinates), [[-3.7, 40.4], [-3.6, 40.3], [-3.5, 40.2], [-3.3, 40.0]]);
  assert.deepEqual(features.map((f) => f.properties), [{ c: 1, est: false }, { c: 3, est: false }, { c: 0, est: true }, { c: 4, est: false }]);
  assert.deepEqual(vehiclePoints(null).features, []);
  assert.deepEqual(vehiclePoints({ vehicles: 'x' }).features, []);
});

test('las atribuciones del mapa pequeño van debajo y son las de lo que pinta: el mapa base y los vehículos', () => {
  // Dentro del mapa, el control de MapLibre desplegado tapaba el mapa entero (4-12-2026).
  assert.match(miniSrc, /attributionControl: false/);
  for (const html of [es, en]) {
    assert.match(html, /<\/div>\s*<figcaption class="minimapa-creditos" id="minimapa-creditos"><\/figcaption>\s*<\/figure>/, 'debajo del mapa, fuera del enlace');
  }
  const all = attribution();
  const vehicles = vehicleAttribution();
  assert.ok(vehicles.every((a) => all.includes(a)), 'las mismas fórmulas que el mapa en directo');
  for (const needed of ['Origen de los datos: Renfe Operadora', 'MITRAMS', 'CRTM', 'TRAM Barcelona', 'Fuente: TMB', 'IGR-RT', 'Administrador de infraestructuras ferroviarias', '/legal#fuentes']) {
    assert.ok(vehicles.some((a) => a.includes(needed)), needed);
  }
  for (const other of ['AEMET', 'DGT', 'GDACS', 'NASA FIRMS', 'terremotos', 'Junta de Andalucía']) {
    assert.ok(!vehicles.some((a) => a.includes(other)), `${other} no sale en el mapa pequeño`);
  }
  const credits = miniMapCredits();
  assert.ok(credits.startsWith(BASEMAP_CREDIT), 'primero, el mapa base');
  assert.match(BASEMAP_CREDIT, /OpenFreeMap.*OpenMapTiles.*OpenStreetMap/);
  assert.ok(credits.endsWith('<a href="/legal#fuentes">Fuentes y licencias</a>'), 'y al final, el enlace a todas las fuentes');
});
