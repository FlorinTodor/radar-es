// Las páginas de la puntualidad de cada mes (/puntualidad, /puntualidad/AAAA-MM y /en/punctuality…), su tarjeta y sus
// direcciones en el sitemap: lo que leen los buscadores y lo que enseñan las redes al pegar el enlace.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createHttpServer } from '../../server/adapters/inbound/http/http-server.js';
import { makeShare } from '../../server/application/use-cases/share.js';
import { monthShare, monthSummary } from '../../server/domain/puntualidad-mes.js';
import { isoDay } from '../../server/domain/puntualidad.js';

const PUBLIC = fileURLToPath(new URL('../../public', import.meta.url));
const SITE = 'https://xn--radarespaa-19a.es';
const NOW = Date.parse('2026-12-03T10:00:00+01:00');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 4, 5, 6]);
const quiet = { info() {}, warn() {}, error() {} };

const line = (o) => ({
  key: 'l-renfe-Madrid-C5', source: 'renfe-cercanias', operator: 'renfe', mode: 'cercanias', line: 'C5', service: null,
  samples: 5000, late: 1000, finished: 400, finishedLate: 80, cancelled: 3, max: 30, days: 10, vehicleDays: 100, ...o,
});
const period = {
  lines: [line(), line({ key: 'l-renfe-AVE', source: 'renfe-ld', mode: 'av', line: 'AVE', samples: 9000, late: 4000 })],
  services: [], since: isoDay('2026-11-10'), measured: isoDay('2026-12-04'),
};
const summaryOf = (month, from, to) => monthSummary(period, {
  month, from: isoDay(from), to: isoDay(to), sources: new Set(['renfe-cercanias', 'renfe-ld']), credits: ['Origen de los datos: Renfe Operadora'],
});
const SUMMARIES = { '2026-11': summaryOf('2026-11', '2026-11-10', '2026-11-30'), '2026-12': summaryOf('2026-12', '2026-12-01', '2026-12-02') };

let server;
let base;
const calls = { summary: 0, renders: 0 };
// Lo que cambian algunos tests: meses que salen en la lista sin resumen, y cuáles están ya guardados.
const state = { extra: [], final: new Set(['2026-11']) };
before(async () => {
  const monthly = {
    months: () => [...Object.keys(SUMMARIES), ...state.extra].sort(),
    currentMonth: () => '2026-12',
    today: () => '2026-12-03',
    isFinal: (m) => state.final.has(m),
    summary: async (m) => { calls.summary++; return SUMMARIES[m] ?? null; },
    card: async (m, lang) => monthShare(SUMMARIES[m] ?? null, { lang, current: m === '2026-12' }),
  };
  const share = makeShare({
    query: { events: () => [], vehicles: () => [], health: () => [], station: () => null },
    store: { load: async () => null, save: async () => {} },
    renderer: { available: () => true, render: async () => { calls.renders++; return PNG; } },
    clock: { now: () => NOW },
    log: quiet,
  });
  server = createHttpServer({ query: {}, log: quiet, publicDir: PUBLIC, vendorDirs: {}, about: { publicUrl: SITE }, share, monthly, now: () => NOW });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const meta = (html, attr, name) => new RegExp(`<meta ${attr}="${name}" content="([^"]*)">`).exec(html)?.[1];
const link = (html, rel, extra = '') => new RegExp(`<link rel="${rel}"${extra} href="([^"]*)">`).exec(html)?.[1];
const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

test('la página de un mes: indexable, con su dirección, la de la otra lengua, un h1 y las cifras en el HTML', async () => {
  const res = await fetch(`${base}/puntualidad/2026-11`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=3600, s-maxage=86400');
  assert.equal(res.headers.get('x-robots-tag'), null);
  const html = await res.text();
  assert.match(html, /<html lang="es">/);
  assert.doesNotMatch(html, /noindex/);
  assert.equal(link(html, 'canonical'), `${SITE}/puntualidad/2026-11`);
  assert.equal(link(html, 'alternate', ' hreflang="en"'), `${SITE}/en/punctuality/2026-11`);
  assert.equal(link(html, 'alternate', ' hreflang="es"'), `${SITE}/puntualidad/2026-11`);
  assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1);
  const title = unescape(/<title>([^<]*)<\/title>/.exec(html)[1]);
  const description = unescape(meta(html, 'name', 'description'));
  assert.ok(title.length <= 65, title);
  assert.ok(description.length >= 70 && description.length <= 160, `${description.length}: ${description}`);
  assert.match(html, /20,0\s%/); // la C5: 1000 de 5000 lecturas
  assert.match(html, /Origen de los datos: Renfe Operadora/);
  assert.match(meta(html, 'property', 'og:image'), new RegExp(`^${SITE}/api/tarjeta/puntualidad/2026-11\\.png\\?v=[0-9a-z]{7}$`));
  assert.doesNotMatch(html, /<script(?![^>]*\b(?:src=|type="application\/ld\+json"))[^>]*>/); // CSP: nada en línea salvo JSON-LD
});

test('en inglés: su dirección, su lengua y su tarjeta', async () => {
  const html = await (await fetch(`${base}/en/punctuality/2026-11`)).text();
  assert.match(html, /<html lang="en">/);
  assert.equal(link(html, 'canonical'), `${SITE}/en/punctuality/2026-11`);
  assert.match(html, /<h1>Train punctuality in Spain, November 2026<\/h1>/);
  assert.match(meta(html, 'property', 'og:image'), /&amp;lang=en$/);
  const title = unescape(/<title>([^<]*)<\/title>/.exec(html)[1]);
  const description = unescape(meta(html, 'name', 'description'));
  assert.ok(title.length <= 65, title);
  assert.ok(description.length >= 70 && description.length <= 160, `${description.length}: ${description}`);
});

test('la general enseña el último mes, se guarda poco y sólo se escribe una vez cada tanto', async () => {
  const res = await fetch(`${base}/puntualidad`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=300, s-maxage=900');
  const html = await res.text();
  assert.equal(link(html, 'canonical'), `${SITE}/puntualidad`);
  assert.match(html, /diciembre de 2026/);
  assert.match(html, /El mes está en curso/);
  const before_ = calls.summary;
  const again = await fetch(`${base}/puntualidad`, { headers: { 'If-None-Match': res.headers.get('etag') } });
  assert.equal(again.status, 304);
  assert.equal(calls.summary, before_); // del memo
});

test('un mes sin resumen, uno que no existe o una dirección rara: la página de error con 404; la barra final redirige', async () => {
  for (const path of ['/puntualidad/2026-10', '/puntualidad/2026-13', '/en/punctuality/2027-01', '/puntualidad/noviembre']) {
    const res = await fetch(`${base}${path}`);
    assert.equal(res.status, 404, path);
    assert.match(res.headers.get('content-type'), /text\/html/, path);
    await res.text();
  }
  const slash = await fetch(`${base}/puntualidad/2026-11/`, { redirect: 'manual' });
  assert.equal(slash.status, 301);
  assert.equal(slash.headers.get('location'), '/puntualidad/2026-11');
});

test('la tarjeta de un mes: PNG con su versión para siempre; de un mes sin resumen, 404 sin dibujar', async () => {
  const html = await (await fetch(`${base}/puntualidad/2026-11`)).text();
  const image = unescape(meta(html, 'property', 'og:image')).replace(SITE, base);
  const res = await fetch(image);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.match(res.headers.get('cache-control'), /immutable/);
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), PNG);
  const drawn = calls.renders;
  for (const path of ['/api/tarjeta/puntualidad/2026-10.png', '/api/tarjeta/puntualidad/2026-13.png', '/api/tarjeta/puntualidad/x.png']) {
    const r = await fetch(`${base}${path}`);
    assert.equal(r.status, 404, path);
    await r.arrayBuffer();
  }
  assert.equal(calls.renders, drawn);
});

test('un mes acabado que aún no se ha guardado se guarda poco (puede cambiar); guardado, mucho', async () => {
  state.final.delete('2026-11');
  try {
    const res = await fetch(`${base}/puntualidad/2026-11`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'public, max-age=300, s-maxage=900');
    await res.text();
  } finally {
    state.final.add('2026-11');
  }
  const res = await fetch(`${base}/puntualidad/2026-11`);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=3600, s-maxage=86400');
  await res.text();
});

test('un mes de la lista que se queda sin resumen: la página de error con 404, y su tarjeta 404 sin dibujar', async () => {
  state.extra.push('2026-08');
  try {
    const drawn = calls.renders;
    for (const path of ['/puntualidad/2026-08', '/en/punctuality/2026-08']) {
      const res = await fetch(`${base}${path}`);
      assert.equal(res.status, 404, path);
      assert.match(res.headers.get('content-type'), /text\/html/, path);
      await res.text();
    }
    const card = await fetch(`${base}/api/tarjeta/puntualidad/2026-08.png`);
    assert.equal(card.status, 404);
    await card.arrayBuffer();
    assert.equal(calls.renders, drawn);
  } finally {
    state.extra.length = 0;
  }
});

test('el sitemap: el de las páginas estáticas tal cual, más la general y cada mes en las dos lenguas', async () => {
  const res = await fetch(`${base}/sitemap.xml`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/xml/);
  const xml = await res.text();
  const stat = await readFile(new URL('../../public/sitemap.xml', import.meta.url), 'utf8');
  for (const loc of stat.match(/<loc>[^<]+<\/loc>/g)) assert.ok(xml.includes(loc), loc);
  const url = (path) => new RegExp(`<url><loc>${SITE}${path}</loc><lastmod>([0-9-]+)</lastmod>`).exec(xml)?.[1];
  assert.equal(url('/puntualidad'), '2026-12-03');
  assert.equal(url('/en/punctuality'), '2026-12-03');
  assert.equal(url('/puntualidad/2026-11'), '2026-12-01');
  assert.equal(url('/en/punctuality/2026-11'), '2026-12-01');
  assert.equal(url('/puntualidad/2026-12'), '2026-12-03');
  assert.equal((xml.match(/<urlset/g) ?? []).length, 1);
  assert.ok(xml.trimEnd().endsWith('</urlset>'));
});

test('sin la puntualidad de cada mes, esas direcciones no existen y el sitemap es el fichero', async () => {
  const bare = createHttpServer({ query: {}, log: quiet, publicDir: PUBLIC, vendorDirs: {}, about: { publicUrl: SITE }, now: () => NOW });
  await new Promise((resolve) => bare.listen(0, '127.0.0.1', resolve));
  const at = `http://127.0.0.1:${bare.address().port}`;
  try {
    assert.equal((await fetch(`${at}/puntualidad`)).status, 404);
    assert.equal((await fetch(`${at}/api/tarjeta/puntualidad/2026-11.png`)).status, 404);
    const xml = await (await fetch(`${at}/sitemap.xml`)).text();
    assert.doesNotMatch(xml, /puntualidad/);
  } finally {
    bare.close();
  }
});

test('título y descripción dentro de lo que enseña Google en todos los meses y en las dos lenguas', async () => {
  const { renderPunctualityPage } = await import('../../server/adapters/inbound/http/puntualidad-page.js');
  for (const lang of ['es', 'en']) {
    for (let m = 1; m <= 12; m++) {
      const month = `2026-${String(m).padStart(2, '0')}`;
      for (const general of [false, true]) {
        const html = renderPunctualityPage({ summary: null, month, months: [month], lang, origin: SITE, general });
        const title = unescape(/<title>([^<]*)<\/title>/.exec(html)[1]);
        const description = unescape(meta(html, 'name', 'description'));
        assert.ok(title.length <= 65, `${lang} ${month}: ${title}`);
        assert.ok(description.length >= 70 && description.length <= 160, `${lang} ${month} ${description.length}: ${description}`);
      }
    }
  }
});
