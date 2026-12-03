import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAGE_PATH, RULES, RULES_CHECKED, compensationFor, pageUrl, ruleFor } from '../../server/domain/indemnizacion.js';
import { SHARED_DOMAIN_MODULES } from '../../server/adapters/inbound/http/http-server.js';
import { lineKey, numberedServiceKey } from '../../server/domain/seguir.js';

// Un tren de AV/LD/MD de Renfe y uno de Cercanías, como los da adapters/outbound/sources/renfe.js.
const ld = (service, delay, more = {}) => ({
  id: 'renfe-ld:03063', source: 'renfe-ld', operator: 'Renfe', mode: 'av', service, line: service, label: '03063',
  follow: [numberedServiceKey({ operator: 'Renfe', number: '03063' }), lineKey({ operator: 'Renfe', line: service })], delay, ...more,
});
const cerc = (nucleo, line, delay, more = {}) => ({
  id: 'renfe-c:4013M23456C1', source: 'renfe-cercanias', operator: 'Renfe', mode: 'cercanias',
  service: /^R/.test(line) ? 'Rodalies' : 'Cercanías', line, label: '23456',
  follow: [numberedServiceKey({ operator: 'Renfe', number: '23456' }), lineKey({ operator: 'Renfe', scope: nucleo, line })], delay, ...more,
});
/** El porcentaje (o el viaje gratis) al que llega con ese retraso; null si a ninguno. */
const got = (v) => {
  const c = compensationFor(v);
  return c ? (c.reached.free ?? c.reached.share) : null;
};

test('las reglas dicen cuándo se comprobaron y su página, en los dos idiomas', () => {
  assert.equal(RULES_CHECKED, '2026-12-03');
  assert.deepEqual(PAGE_PATH, { es: '/indemnizacion-por-retraso', en: '/en/delay-compensation' });
  assert.equal(pageUrl('https://radarespana.es', 'es'), 'https://radarespana.es/indemnizacion-por-retraso');
  assert.equal(pageUrl('https://radarespana.es/', 'en'), 'https://radarespana.es/en/delay-compensation');
  assert.equal(pageUrl('no es una web', 'en'), '/en/delay-compensation');
});

test('el navegador lo puede importar: va con los módulos del dominio que se le sirven', () => {
  assert.ok(SHARED_DOMAIN_MODULES.includes('indemnizacion.js'));
});

test('AVE, Avlo, AVE Euromed, Euromed, Intercity y Alvia: 50 % desde 60 min y 100 % con más de 90', () => {
  for (const service of ['AVE', 'Avlo', 'AVE Euromed', 'Euromed', 'Intercity', 'Alvia']) {
    const mode = /Intercity|Alvia|Euromed/.test(service) ? 'ld' : 'av';
    assert.equal(got(ld(service, 59, { mode })), null, service);
    assert.equal(got(ld(service, 60, { mode })), 50, service);
    assert.equal(got(ld(service, 90, { mode })), 50, service);
    assert.equal(got(ld(service, 91, { mode })), 100, service);
    assert.equal(ruleFor(ld(service, 0, { mode })).id, 'ave', service);
  }
  const c = compensationFor(ld('AVE', 75));
  assert.deepEqual(c.reached, { min: 60, share: 50 });
  assert.deepEqual(c.next, { min: 91, share: 100 });
  assert.equal(c.delay, 75);
  assert.equal(compensationFor(ld('AVE', 120)).next, null);
});

test('Avant: 50 % con más de 15 min y 100 % con más de 30; Avant Exprés no es Avant', () => {
  assert.equal(got(ld('Avant', 15)), null);
  assert.equal(got(ld('Avant', 16)), 50);
  assert.equal(got(ld('Avant', 30)), 50);
  assert.equal(got(ld('Avant', 31)), 100);
  assert.equal(ruleFor(ld('Avant Exprés', 0)).id, 'ue');
  assert.equal(got(ld('Avant Exprés', 31)), null);
});

test('Regional, Media Distancia, Regional Exprés y Proximidad: 25 %, 50 % y 100 % con más de 30, 45 y 60 min', () => {
  for (const service of ['Regional', 'Media Distancia', 'Regional Exprés', 'Proximidad']) {
    const v = (d) => ld(service, d, { mode: 'md' });
    assert.deepEqual([30, 31, 45, 46, 60, 61].map((d) => got(v(d))), [null, 25, 25, 50, 50, 100], service);
  }
  assert.deepEqual(compensationFor(ld('Regional', 50, { mode: 'md' })).next, { min: 61, share: 100 });
});

test('AVE Internacional, Trencelta y lo desconocido: el mínimo de la UE, 25 % de 60 a 119 min y 50 % desde 120', () => {
  for (const service of ['AVE Internacional', 'Trencelta', 'Renfe']) {
    assert.deepEqual([59, 60, 119, 120].map((d) => got(ld(service, d))), [null, 25, 25, 50], service);
    assert.equal(ruleFor(ld(service, 0)).minimum, true);
  }
});

test('Cercanías: 50 % desde 60 min y 100 % con más de 90; en Valencia, además, un billete gratis con más de 15', () => {
  assert.deepEqual([16, 59, 60, 91].map((d) => got(cerc('Madrid', 'C5', d))), [null, null, 50, 100]);
  assert.deepEqual([15, 16, 59, 60, 91].map((d) => got(cerc('Valencia', 'C1', d))), [null, 'Devolución Exprés', 'Devolución Exprés', 50, 100]);
  assert.deepEqual(compensationFor(cerc('Valencia', 'C1', 20)).next, { min: 60, share: 50 });
  // El billete gratis es en lugar del dinero: con 60 min o más, una cosa u otra.
  assert.equal(compensationFor(cerc('Valencia', 'C1', 20)).alternative, null);
  assert.deepEqual(compensationFor(cerc('Valencia', 'C1', 75)).alternative, { min: 16, share: 0, free: 'Devolución Exprés' });
  assert.equal(compensationFor(cerc('Madrid', 'C5', 75)).alternative, null);
  // Sin la clave de su línea no se sabe su núcleo: la regla de Cercanías, sin el billete gratis.
  assert.equal(got(cerc('Valencia', 'C1', 20, { follow: [numberedServiceKey({ operator: 'Renfe', number: '23456' })] })), null);
  // El núcleo con «/» en su nombre se lee bien.
  assert.equal(ruleFor(cerc('Murcia/Alicante', 'C1', 0)).id, 'cercanias');
});

test('Rodalies: viaje gratis con más de 15 min, 50 % con más de 30 y 100 % con más de 60', () => {
  assert.deepEqual([15, 16, 30, 31, 60, 61].map((d) => got(cerc('Catalunya', 'R2', d))),
    [null, 'Devolució Xpress', 'Devolució Xpress', 50, 50, 100]);
  assert.equal(compensationFor(cerc('Catalunya', 'R2', 40)).rule.who, 'Rodalies');
  // La Devolució Xpress no se acumula: con más de 30 min, el dinero o el viaje gratis.
  assert.deepEqual(compensationFor(cerc('Catalunya', 'R2', 40)).alternative, { min: 16, share: 0, free: 'Devolució Xpress' });
  assert.equal(compensationFor(ld('AVE', 75)).alternative, null);
});

test('el mínimo de la UE es el suelo de todas las reglas: ningún retraso da menos', () => {
  const eu = (d) => (d >= 120 ? 50 : d >= 60 ? 25 : 0);
  for (const r of Object.values(RULES)) {
    for (let d = 0; d <= 200; d++) {
      const step = r.steps.filter((s) => d >= s.min).at(-1);
      assert.ok((step?.share ?? 0) >= eu(d), `${r.id} con ${d} min`);
    }
    assert.deepEqual(r.steps.map((s) => s.min), [...r.steps.map((s) => s.min)].sort((a, b) => a - b), r.id);
  }
});

test('sólo con el retraso que publica Renfe: ni estimados, ni sin retraso, ni autobuses, ni otros operadores', () => {
  assert.equal(compensationFor(ld('AVE', 100, { estimated: true })), null);
  assert.equal(compensationFor(ld('AVE', null)), null);
  assert.equal(compensationFor(ld('AVE', undefined)), null);
  assert.equal(compensationFor(ld('AVE', Number.NaN)), null);
  assert.equal(compensationFor(ld('AVE', -5)), null);
  assert.equal(compensationFor(cerc('Madrid', 'C5', 100, { mode: 'bus', service: 'Autobús de Renfe' })), null);
  assert.equal(compensationFor(ld('AVE', 100, { operator: 'Iryo' })), null);
  assert.equal(compensationFor(ld('AVE', 100, { source: 'fgc' })), null);
  assert.equal(compensationFor(null), null);
  // El retraso, en minutos enteros: 59,6 cuenta como 60.
  assert.equal(got(ld('AVE', 59.6)), 50);
  assert.equal(got(ld('AVE', 59.4)), null);
});

test('un tren ya parado en la estación de su destino no enseña nada: su retraso ya no es el de su llegada', () => {
  const llegado = { stopped: true, current: 'Aranjuez', destination: 'Aranjuez' };
  assert.equal(compensationFor(cerc('Madrid', 'C3', 75, llegado)), null);
  assert.equal(compensationFor(ld('AVE', 95, { stopped: true, current: 'Sevilla-Santa Justa', destination: 'Sevilla-Santa Justa' })), null);
  // Parado en otra estación, o moviéndose hacia su destino: sí.
  assert.equal(got(cerc('Madrid', 'C3', 75, { stopped: true, current: 'Pinto', destination: 'Aranjuez' })), 50);
  assert.equal(got(cerc('Madrid', 'C3', 75, { stopped: false, current: 'Aranjuez', destination: 'Aranjuez' })), 50);
});
