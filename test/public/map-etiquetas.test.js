// El mapa base (OpenFreeMap) rotula en inglés; mapa-base.js cambia esas etiquetas al nombre en español, y lo usan el
// mapa en directo (map.js) y el pequeño de «Explorar» (minimapa.js). map.js y minimapa.js importan MapLibre desde
// /vendor y no se pueden cargar en Node: de ellos se mira el código.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spanishLabels } from '../../public/js/mapa-base.js';

const src = await readFile(new URL('../../public/js/map.js', import.meta.url), 'utf8');
const mini = await readFile(new URL('../../public/js/minimapa.js', import.meta.url), 'utf8');

test('las etiquetas en inglés del mapa base pasan al nombre en español', () => {
  const english = ['coalesce', ['get', 'name_en'], ['get', 'name']];
  const layers = [
    { id: 'place-country', type: 'symbol', layout: { 'text-field': ['case', ['has', 'name:nonlatin'], ['get', 'name:latin'], english] } },
    { id: 'road-shield', type: 'symbol', layout: { 'text-field': ['to-string', ['get', 'ref']] } },
    { id: 'icono', type: 'symbol', layout: { 'icon-image': 'x' } },
    { id: 'agua', type: 'fill', paint: {} },
  ];
  const set = [];
  spanishLabels({ getStyle: () => ({ layers }), setLayoutProperty: (...args) => set.push(args) });
  assert.deepEqual(set, [['place-country', 'text-field', ['coalesce', ['get', 'name:es'], ['get', 'name:latin'], ['get', 'name']]]]);
});

test('los dos mapas cambian las etiquetas nada más cargar el estilo', () => {
  assert.match(src, /map\.on\('load', resolve\)\)\.then\(\(\) => \{\n.+\n\s+spanishLabels\(map\);/);
  assert.match(mini, /map\.on\('load', \(\) => \{\n\s+spanishLabels\(map\);/);
});
