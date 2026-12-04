// Horario con tiempo real (Euskotren, AMB): el retraso de cada viaje sale de su tiempo real, comparando cada hora
// prevista con la de su parada en el horario. Casos vistos en sus feeds el 4-12-2026: AMB numera 1 la parada de
// salida de los viajes que aún no han salido (en su horario es la 0); Euskotren da, de los viajes de los que no sabe
// nada, la hora del horario al segundo. Sin esperas reales: el reloj es simulado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { strToU8, zipSync } from 'fflate';
import { createGtfsScheduleSource } from '../../server/adapters/outbound/sources/gtfs-horario.js';

const { transit_realtime: rt } = createRequire(import.meta.url)('gtfs-realtime-bindings');
const csv = (rows) => strToU8(rows.join('\n'));
const quiet = { info() {}, warn() {} };
const NOW = Date.parse('2026-11-01T11:00:00Z'); // 12:00 en Madrid (CET)
/** Hora de Madrid del 1-11-2026 («HH:MM:SS») en segundos desde 1970, como en el tiempo real. */
const at = (hms) => Date.parse(`2026-11-01T${hms}+01:00`) / 1000;

// Paradas numeradas desde 0, como en el horario de AMB. T4 es circular: pasa dos veces por A.
const gtfs = () => zipSync({
  'routes.txt': csv(['route_id,route_short_name,route_type', 'L1,L1,3']),
  'trips.txt': csv(['route_id,service_id,trip_id', 'L1,S,T1', 'L1,S,T2', 'L1,S,T3', 'L1,S,T4', 'L1,S,T5']),
  'calendar.txt': csv(['service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', 'S,1,1,1,1,1,1,1,20260101,20271231']),
  'stops.txt': csv(['stop_id,stop_name,stop_lat,stop_lon', 'A,Alfa,41.0,2.0', 'B,Beta,41.0,2.01', 'C,Gamma,41.0,2.02']),
  'stop_times.txt': csv(['trip_id,arrival_time,departure_time,stop_id,stop_sequence',
    'T1,11:55:00,11:55:00,A,0', 'T1,12:10:00,12:10:00,B,1', 'T1,12:40:00,12:40:00,C,2',
    'T2,11:50:00,11:50:00,A,0', 'T2,12:20:00,12:20:00,B,1', 'T2,12:50:00,12:50:00,C,2',
    'T3,11:45:00,11:45:00,A,0', 'T3,12:15:00,12:15:00,B,1', 'T3,12:45:00,12:45:00,C,2',
    'T4,11:30:00,11:30:00,A,0', 'T4,11:50:00,11:50:00,B,1', 'T4,12:10:00,12:10:00,C,2', 'T4,12:30:00,12:30:00,A,3',
    'T5,11:40:00,11:40:00,A,0', 'T5,12:10:00,12:10:00,B,1', 'T5,12:40:00,12:40:00,C,2']),
});
const update = (tripId, stopTimeUpdate) => ({ id: tripId, tripUpdate: { trip: { tripId, startDate: '20261101' }, stopTimeUpdate } });
const feed = (entity) => rt.FeedMessage.encode(rt.FeedMessage.fromObject({ header: { gtfsRealtimeVersion: '2.0', timestamp: 1_793_530_000 }, entity })).finish();
const source = (entities, extra = {}) => createGtfsScheduleSource({
  nap: { gtfs: async () => gtfs(), updatedAt: async () => '2026-10-30T10:00:00' }, http: { bytes: async () => feed(entities) }, log: quiet,
}, { id: 'prueba', name: 'Prueba', ficheroId: 1, dataset: 1, operator: 'AMB', mode: 'bus', tripUpdatesUrl: 'https://ejemplo/trip-updates', ...extra });
const delays = async (entities, extra) => {
  const { vehicles } = await source(entities, extra).fetch();
  return Object.fromEntries(vehicles.map((v) => [v.id.split(':')[1], v.delay]));
};

test('la parada de salida que el tiempo real numera 1 (en el horario, 0): se compara con su hora, no con la de la siguiente', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  // Sale de A a las 11:57 (2 min tarde). Comparado con B (la 1 del horario, 12:10) daba 13 min de adelanto.
  const got = await delays([update('T1', [{ stopSequence: 1, stopId: 'A', departure: { time: at('11:57:00') } }])]);
  assert.equal(got.T1, 2);
});

test('el número de parada separa las dos veces que un viaje circular pasa por la misma', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const got = await delays([update('T4', [{ stopSequence: 3, stopId: 'A', arrival: { time: at('12:34:00') } }])]);
  assert.equal(got.T4, 4, 'la segunda vez por A (12:30), no la primera (11:30)');
});

test('horas previstas que son, al segundo, las del horario: el retraso no se sabe (no es 0)', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const got = await delays([
    update('T2', [{ stopSequence: 1, stopId: 'B', arrival: { time: at('12:20:00') } }, { stopSequence: 2, stopId: 'C', arrival: { time: at('12:50:00') } }]),
    // Una de sus horas no es la del horario: sí es una previsión (llega a su hora a B y 1 min tarde a C).
    update('T3', [{ stopSequence: 1, stopId: 'B', arrival: { time: at('12:15:00') } }, { stopSequence: 2, stopId: 'C', arrival: { time: at('12:46:00') } }]),
    // El retraso dado tal cual (Euskotren, en los viajes de los que sí sabe), aunque sea 0.
    update('T5', [{ stopSequence: 1, stopId: 'B', arrival: { delay: 0, time: at('12:10:00') } }]),
  ]);
  assert.equal(got.T2, null, 'sigue en el mapa, donde dice su horario, pero sin retraso');
  assert.equal(got.T3, 0);
  assert.equal(got.T5, 0);
});

test('sin nada de lo que sacar un retraso (sólo paradas suprimidas): no se sabe, no es 0', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const got = await delays([update('T5', [{ stopSequence: 2, stopId: 'C', scheduleRelationship: 'SKIPPED' }])]);
  assert.equal(got.T5, null);
});

test('sin parada, o con una que no está en el horario, por su número', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const got = await delays([
    update('T5', [{ stopSequence: 1, arrival: { time: at('12:13:00') } }]),
    update('T3', [{ stopSequence: 1, stopId: 'Z', arrival: { time: at('12:17:00') } }]),
  ]);
  assert.equal(got.T5, 3);
  assert.equal(got.T3, 2);
});
