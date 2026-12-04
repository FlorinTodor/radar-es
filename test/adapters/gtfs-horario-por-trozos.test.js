// stop_times.txt y shapes.txt se leen del ZIP por trozos (csvColumnsStreamed), no descomprimidos enteros: era lo
// que más subía la memoria al leer cada horario (cada noche, al cambiar de día). El horario sale igual con filas
// partidas entre trozos, comprimido o no, y un ZIP sin alguno de los dos se lee como antes: sin error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strToU8, zipSync } from 'fflate';
import { parseSchedule } from '../../server/adapters/outbound/gtfs/gtfs-schedule.js';

const days = { today: { ymd: '20261102', weekday: 0 }, yesterday: { ymd: '20261101', weekday: 6 } };
const hms = (s) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
const TRIPS = 3000;
const STOPS = 12;
const SHAPES = 50;
const arrival = (t, k) => 5 * 3600 + t * 7 + k * 120;

/** GTFS de ~1,4 MB de stop_times.txt (varios trozos de 256 KB) y ~0,8 MB de shapes.txt. */
function files() {
  const stops = ['stop_id,stop_name,stop_lat,stop_lon'];
  for (let k = 0; k < STOPS; k++) stops.push(`S${k},Parada ${k},${40.4 + k * 0.01},${-3.7 + k * 0.01}`);
  const trips = ['route_id,service_id,trip_id,shape_id'];
  const stopTimes = ['trip_id,arrival_time,departure_time,stop_id,stop_sequence'];
  for (let t = 0; t < TRIPS; t++) {
    trips.push(`R1,W,T${t},SH${t % SHAPES}`);
    for (let k = 0; k < STOPS; k++) stopTimes.push(`T${t},${hms(arrival(t, k))},${hms(arrival(t, k) + 30)},S${k},${k + 1}`);
  }
  const shapes = ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence'];
  for (let sh = 0; sh < SHAPES; sh++) for (let k = 0; k < 400; k++) shapes.push(`SH${sh},${40.4 + k * 0.001},${-3.7 + sh * 0.001 + k * 0.0005},${k + 1}`);
  return {
    'agency.txt': 'agency_id,agency_name\nA,Metro\n',
    'routes.txt': 'route_id,agency_id,route_short_name,route_type\nR1,A,L1,1\n',
    'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nW,1,1,1,1,1,1,1,20260101,20271231\n',
    'stops.txt': stops.join('\n'), 'trips.txt': trips.join('\n'), 'stop_times.txt': stopTimes.join('\r\n'), 'shapes.txt': shapes.join('\n'),
  };
}
const zipOf = (f, level = 6) => zipSync(Object.fromEntries(Object.entries(f).map(([name, s]) => [name, [strToU8(s), { level }]])));

test('stop_times.txt y shapes.txt por trozos: todas las paradas y trazados, con filas partidas, comprimido o no', async () => {
  const f = files();
  assert.ok(f['stop_times.txt'].length > 4 * 256 * 1024, 'varios trozos');
  const compressed = await parseSchedule(zipOf(f), undefined, days, {});
  assert.equal(compressed.trips.length, TRIPS);
  assert.equal(compressed.times.length, TRIPS * STOPS * 4);
  assert.equal(compressed.shapes.length, SHAPES);
  for (const trip of compressed.trips) {
    const t = Number(trip.id.slice(1));
    assert.equal(trip.n, STOPS);
    assert.equal(trip.shape, t % SHAPES);
    for (let k = 0; k < STOPS; k++) {
      assert.deepEqual([...compressed.times.subarray(trip.at + k * 4, trip.at + k * 4 + 4)], [k + 1, k, arrival(t, k), arrival(t, k) + 30], `${trip.id}, parada ${k}`);
    }
  }
  assert.deepEqual(await parseSchedule(zipOf(f, 0), undefined, days, {}), compressed, 'sin comprimir, lo mismo');
});

test('un GTFS sin shapes.txt o sin stop_times.txt se lee como antes, sin error', async () => {
  const { 'shapes.txt': _, ...noShapes } = files();
  const a = await parseSchedule(zipOf(noShapes), undefined, days, {});
  assert.equal(a.trips.length, TRIPS);
  assert.deepEqual(a.shapes, []);
  assert.ok(a.trips.every((trip) => trip.shape === -1));
  const { 'stop_times.txt': __, ...noStopTimes } = files();
  const b = await parseSchedule(zipOf(noStopTimes), undefined, days, {});
  assert.deepEqual(b.trips, [], 'sin paradas no hay viajes');
});
