// El resumen de cada mes cerrado en disco: se guarda de golpe, se lee, se listan los meses y no se borra ninguno.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createMonthStore } from '../../server/adapters/outbound/persistence/month-store.js';
import { assertPort, PORT_MEMBERS } from '../../server/application/ports.js';

test('guarda, lee y lista los meses; lo que no es un mes ni se escribe ni se lee; un fichero roto se avisa', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'meses-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const warnings = [];
  const store = assertPort('MonthStore', createMonthStore({ dir: pathToFileURL(`${dir}/meses/`), log: { warn: (m) => warnings.push(m) } }), PORT_MEMBERS.MonthStore);
  assert.equal(await store.load('2026-11'), null, 'sin carpeta todavía');
  assert.deepEqual(await store.months(), []);
  for (const month of ['2026-12', '2026-11', '2027-01']) await store.save({ month, version: 1 });
  assert.deepEqual(await store.months(), ['2026-11', '2026-12', '2027-01'], 'todos, en orden: no se borra ninguno');
  assert.deepEqual(await store.load('2026-11'), { month: '2026-11', version: 1 });
  await store.save({ month: '../fuera' });
  await store.save(null);
  assert.equal(await store.load('../meses/2026-11'), null);
  await writeFile(join(dir, 'meses', 'notas.txt'), 'x');
  assert.deepEqual((await readdir(join(dir, 'meses'))).sort(), ['2026-11.json', '2026-12.json', '2027-01.json', 'notas.txt']);
  assert.deepEqual(await store.months(), ['2026-11', '2026-12', '2027-01'], 'lo que no es de un mes no cuenta');
  await writeFile(join(dir, 'meses', '2026-12.json'), '{roto');
  assert.equal(await store.load('2026-12'), null);
  assert.equal(warnings.length, 1, 'el roto se avisa');
});
