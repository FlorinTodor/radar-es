// Lo que devuelve Renfe por un retraso en la web: la fila de la ficha del tren (indemnizacion-texto.js) y la lista en
// directo de su página (indemnizacion.js), en español y en inglés. Sin reloj: la hora del directo va fija.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useLang } from '../../public/js/i18n.js';
import { compensationFor } from '../../server/domain/indemnizacion.js';
import { lineKey, numberedServiceKey } from '../../server/domain/seguir.js';
import { compensationHtml, compensationPath, compensationText, nextStepText, shareText } from '../../public/js/indemnizacion-texto.js';
import { MAX_SHOWN, RENFE_CREDIT, compensationRows, liveListHtml } from '../../public/js/indemnizacion.js';

// Jueves 3-12-2026, 18:05 en Madrid (17:05 UTC).
const AT = Date.UTC(2026, 11, 3, 17, 5);

const ld = (number, service, delay, more = {}) => ({
  id: `renfe-ld:${number}`, source: 'renfe-ld', operator: 'Renfe', mode: 'av', service, line: service, label: number,
  follow: [numberedServiceKey({ operator: 'Renfe', number }), lineKey({ operator: 'Renfe', line: service })],
  origin: 'Madrid-Puerta de Atocha', destination: 'Sevilla-Santa Justa', delay, ...more,
});
const cerc = (nucleo, line, delay) => ({
  id: `renfe-c:4013M2${line}`, source: 'renfe-cercanias', operator: 'Renfe', mode: 'cercanias', service: /^R/.test(line) ? 'Rodalies' : 'Cercanías',
  line, label: '23456', follow: [lineKey({ operator: 'Renfe', scope: nucleo, line })], delay,
});
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('la ficha del tren: lo que podrías pedir si llega así (en condicional), el escalón siguiente, qué retraso cuenta y su página', () => {
  const c = compensationFor(ld('02150', 'AVE', 75));
  assert.equal(compensationText(c), 'Si llega así a tu destino, podrías pedir a Renfe el 50 % del billete (aprox.; depende de la causa del retraso)');
  assert.equal(nextStepText(c), 'con 91 min o más, el 100 %');
  const html = compensationHtml(c);
  assert.match(text(html), /^Si llega así a tu destino, podrías pedir a Renfe el 50 % del billete \(aprox\.; depende de la causa del retraso\); con 91 min o más, el 100 %\. Cuenta el retraso al llegar a la estación de destino de tu billete, no el de ahora\. Cómo funciona$/);
  assert.match(html, /<a href="\/indemnizacion-por-retraso">Cómo funciona<\/a>/);
  // El último escalón no tiene siguiente.
  assert.equal(nextStepText(compensationFor(ld('02150', 'AVE', 95))), '');
});

test('la ficha: viaje gratis en Valencia y Rodalies (o el dinero, no las dos cosas), y el mínimo de la UE como «al menos»', () => {
  assert.equal(compensationText(compensationFor(cerc('Valencia', 'C1', 20))),
    'Si llega así a tu destino, podrías pedir a Renfe un viaje gratis (Devolución Exprés) (aprox.; depende de la causa del retraso)');
  assert.equal(compensationText(compensationFor(cerc('Catalunya', 'R2', 20))),
    'Si llega así a tu destino, podrías pedir a Rodalies un viaje gratis (Devolució Xpress) (aprox.; depende de la causa del retraso)');
  assert.equal(nextStepText(compensationFor(cerc('Catalunya', 'R2', 20))), 'con 31 min o más, el 50 %');
  const rodalies40 = compensationFor(cerc('Catalunya', 'R2', 40));
  assert.equal(compensationText(rodalies40),
    'Si llega así a tu destino, podrías pedir a Rodalies el 50 % del billete o, en su lugar, un viaje gratis (Devolució Xpress) (aprox.; depende de la causa del retraso)');
  assert.equal(shareText(rodalies40), 'el 50 % del billete o un viaje gratis (Devolució Xpress)');
  const eu = compensationFor(ld('09741', 'Trencelta', 70, { mode: 'ld' }));
  assert.equal(compensationText(eu), 'Si llega así a tu destino, podrías pedir a Renfe al menos el 25 % del billete (mínimo de la UE; aprox.; depende de la causa del retraso)');
  assert.equal(nextStepText(eu), 'con 120 min o más, al menos el 50 %');
  assert.equal(shareText(eu), 'al menos el 25 % (mínimo de la UE)');
});

test('la lista en directo: sólo los que llegan a un escalón, del que más retraso lleva al que menos, enlazados a su ficha', () => {
  const vehicles = [
    ld('02150', 'AVE', 75),
    ld('08058', 'Avant', 20),
    ld('02160', 'AVE', 30), // aún no llega
    ld('02170', 'AVE', 120, { estimated: true }), // estimado: su retraso no es el publicado
    { ...cerc('Madrid', 'C5', 100), mode: 'bus', service: 'Autobús de Renfe' }, // un autobús de Renfe
    cerc('Valencia', 'C1', 18),
  ];
  assert.deepEqual(compensationRows(vehicles).map(({ v }) => v.id), ['renfe-ld:02150', 'renfe-ld:08058', 'renfe-c:4013M2C1']);
  const html = liveListHtml(vehicles, { generatedAt: AT });
  assert.match(html, /<a href="\/vehiculo\/renfe-ld:02150">AVE 02150<\/a>/);
  assert.match(text(html), /^3 trenes llegarían a un escalón si llegaran así a su destino\. Lo que podrías pedir es aproximado: depende de la causa del retraso /);
  // La atribución de Renfe, tal cual, y que el porcentaje es nuestro; con la hora de los datos.
  assert.ok(text(html).endsWith(`${RENFE_CREDIT} El porcentaje lo calcula Radar España. Actualizado a las 18:05.`));
  assert.match(text(html), /AVE 02150 · Madrid-Puerta de Atocha → Sevilla-Santa Justa · 75 min de retraso: el 50 % del billete \(con 91 min o más, el 100 %\)/);
  assert.match(text(html), /Avant 08058 · .* · 20 min de retraso: el 50 % del billete \(con 31 min o más, el 100 %\)/);
  assert.match(text(html), /Cercanías C1 23456 · 18 min de retraso: viaje gratis \(Devolución Exprés\) \(con 60 min o más, el 50 %\)/);
  assert.doesNotMatch(html, /02160|02170|Autobús/);
  assert.match(text(liveListHtml([ld('02150', 'AVE', 75)])), /^1 tren llegaría a un escalón si llegara así a su destino\. /);
});

test('la lista en directo: vacía lo dice, con muchos enseña los primeros y cuántos más, y escapa lo que llega', () => {
  assert.equal(text(liveListHtml([ld('02160', 'AVE', 30)], { generatedAt: AT })),
    `Ahora mismo ningún tren de Renfe lleva retraso suficiente para llegar a un escalón. ${RENFE_CREDIT} El porcentaje lo calcula Radar España. Actualizado a las 18:05.`);
  assert.match(text(liveListHtml(null)), /^Ahora mismo ningún tren/);
  const many = Array.from({ length: MAX_SHOWN + 3 }, (_, i) => ld(String(10000 + i), 'AVE', 60 + i));
  const html = liveListHtml(many);
  assert.equal(html.match(/<li>/g).length, MAX_SHOWN);
  assert.match(text(html), /…y 3 más\./);
  assert.doesNotMatch(liveListHtml([ld('02150', 'AVE', 75, { destination: '<img src=x>' })]), /<img/);
});

test('en inglés: la ficha y la lista en inglés, la página en inglés y los nombres tal cual', async () => {
  await useLang('en');
  try {
    const c = compensationFor(ld('02150', 'AVE', 75));
    assert.equal(compensationPath(), '/en/delay-compensation');
    assert.equal(compensationText(c), 'If it reaches your destination like this, you could claim 50% of the fare from Renfe (approx.; depends on the cause of the delay)');
    assert.equal(nextStepText(c), 'with 91 min or more, 100%');
    assert.match(compensationHtml(c), /<a href="\/en\/delay-compensation">How it works<\/a>/);
    assert.equal(compensationText(compensationFor(cerc('Valencia', 'C1', 20))),
      'If it reaches your destination like this, you could claim a free trip (Devolución Exprés) from Renfe (approx.; depends on the cause of the delay)');
    const html = liveListHtml([ld('02150', 'AVE', 75)], { generatedAt: AT, lang: 'en' });
    assert.match(html, /<a href="\/vehiculo\/renfe-ld:02150\?lang=en">AVE 02150<\/a>/);
    assert.match(text(html), /^1 train would reach a threshold if it reached its destination like this\. What you could claim is approximate/);
    // La atribución, tal cual (no se traduce); lo nuestro, en inglés.
    assert.ok(text(html).endsWith(`${RENFE_CREDIT} The percentage is calculated by Radar España. Updated at 18:05.`));
    assert.match(text(html), /75 min late: 50% of the fare \(with 91 min or more, 100%\)/);
  } finally {
    await useLang('es');
  }
});
