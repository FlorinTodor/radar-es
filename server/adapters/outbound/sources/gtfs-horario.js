// Posición estimada a partir del horario GTFS (del NAP) para operadores que no publican GPS.
// - Sin tiempo real (Ouigo, metros, tranvías, autobuses): se colocan donde dice el horario.
// - Con trip updates GTFS-RT (Euskotren, AMB): sólo los viajes en curso, desplazados por su retraso real.
//   Los que su tiempo real da como cancelados no se colocan: salen como cancelaciones, con las paradas
//   que suprime (ver domain/cancelaciones.js).
// Las posiciones se marcan `estimated` (anillo hueco en el mapa) y no cuentan para alertas.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decodeFeed } from './gtfs-rt.js';
import {
  SCHEDULE_ENDING_DAYS, buildShape, daysLeft, isoDay, pointAlong, serviceRuns, stopsAlongShape, tripFrequencyOffsets,
} from '../../../domain/schedule.js';
import { refineToRail } from '../../../domain/rail-match.js';
import { shapeFromLegs } from '../../../domain/trazado-por-tramos.js';
import { nearestAlong } from '../../../domain/recorrido-trazado.js';
import { estimatePosition } from '../../../domain/estimated-position.js';
import { nextStopIndex, tripStopList } from '../../../domain/trip-stops.js';
import { cancellationEvent, tripChanges } from '../../../domain/cancelaciones.js';
import { followOf, lineKey, numberedServiceKey, scheduledServiceKey } from '../../../domain/seguir.js';
import { createSeenStore } from '../persistence/seen-store.js';
import { M_PER_DEG_LAT, mPerDegLon, round5 } from '../../../domain/geo.js';
import { madridClock, madridDateTime, madridLocalToMs, madridServiceDay } from './parse.js';
import { napDatasetPage } from '../nap/nap-client.js';
import { createCpuPool } from '../workers/cpu-pool.js';
import { packSchedule, unpackSchedule } from '../gtfs/gtfs-schedule.js';
import { modeFixNote } from '../gtfs/gtfs-modes.js';

const RELOAD_MS = 24 * 3600_000;
// Un fichero de un grupo que no se ha podido leer se reintenta a los 10 min, sin releer los demás:
// si no, ese operador faltaría en el mapa hasta el día siguiente.
const RETRY_MS = 10 * 60_000;
const sha1 = (data) => createHash('sha1').update(data).digest('hex');
// Huella del código que calcula los horarios: un despliegue que lo cambie no reutiliza lo guardado.
const PARSER = sha1(['../gtfs/gtfs-schedule.js', '../gtfs/gtfs-reader.js', '../gtfs/gtfs-modes.js', '../../../domain/schedule.js']
  .map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n')).slice(0, 12);
// Sin pool inyectado (tests, herramientas), los horarios se leen en el hilo principal de uno en uno.
const inlinePool = createCpuPool({ threads: 0 });

/**
 * Paradas de un viaje como objetos, sólo cuando hace falta (viajes en circulación). Con `keep`, se
 * guardan en el viaje mientras circula: montarlas en cada lectura, para miles de autobuses, era casi
 * todo el trabajo (ver vehicle(), que las suelta cuando el viaje acaba).
 */
function tripStops(trip, { times, stopList }, keep = false) {
  if (trip.stopObjects) return trip.stopObjects;
  const out = [];
  for (let i = trip.at; i < trip.at + trip.n * 4; i += 4) {
    out.push({ seq: times[i], ...stopList[times[i + 1]], arr: times[i + 2], dep: times[i + 3] });
  }
  if (keep) trip.stopObjects = out;
  return out;
}

// Trazados por la vía (domain/rail-match.js, refineToRail): los de cada horario se rehacen la primera vez
// que circula un viaje que los usa, y no más de REFINE_PER_READ en cada lectura (al llegar la red de
// vías, cientos de viajes a la vez pararían la web; los demás esperan a la lectura siguiente).
const REFINE_PER_READ = 40;
// Un tramo entre dos paradas sin ruta por carretera (CartoCiudad no la encuentra, o da un rodeo imposible: 81 km para
// 1,7 km en una urbanización) va en recta si es así de corto; el resto del viaje sigue por su carretera. Si es más
// largo, en recta cruzaría el campo: el viaje entero se queda sin carretera (en la última parada, como antes).
const ROAD_STRAIGHT_MAX_M = 5000;
// Autobuses mirados a la vez cuya carretera se espera (para leer la fuente en cuanto llegue): cada ficha abierta es uno.
const MAX_WATCHED = 200;
const straightMeters = ([lon1, lat1], [lon2, lat2]) => Math.hypot((lon2 - lon1) * mPerDegLon((lat1 + lat2) / 2), (lat2 - lat1) * M_PER_DEG_LAT);

/** Puntos [lon, lat] de un trazado preparado (buildShape). */
function shapePoints(shape) {
  const out = [];
  for (let i = 0; i + 1 < shape.coords.length; i += 2) out.push([shape.coords[i], shape.coords[i + 1]]);
  return out;
}

/**
 * Lo que se puede seguir de un viaje del horario (ver domain/seguir.js): su línea y, si hay algo que contar
 * de él, el servicio: por su número, si lo tiene y es estable (Ouigo), o, con tiempo real del viaje
 * (retrasos y cancelaciones: AMB, Euskotren), por su línea, su parada de origen y su hora de salida. Sin
 * tiempo real no lleva servicio: de él sólo se sabría el horario, y en /api/live/buses, con miles de
 * autobuses, las claves de servicio pesaban un 13 % más (con gzip); la línea, un 5 %. Si el operador
 * publica un día su tiempo real (tripUpdatesUrl), sus viajes lo tendrán solos. Sin offset, se guarda en el
 * viaje: es el mismo en todas las lecturas del día.
 * @param {object} trip  viaje del horario  @param {object[]} stops  sus paradas (tripStops)
 * @param {{ operator: string, line: string|null, label: string|null, numbered: boolean, realtime: boolean, offset?: number }} o
 */
function tripFollow(trip, stops, { operator, line, label, numbered, realtime, offset = 0 }) {
  if (!offset && trip.follow !== undefined) return trip.follow;
  const service = numbered && label ? numberedServiceKey({ operator, number: label })
    : realtime ? scheduledServiceKey({ operator, line, origin: stops[0]?.stopId, departure: (stops[0]?.dep ?? NaN) + offset })
      : null;
  const follow = followOf(service, lineKey({ operator, line }));
  if (!offset) trip.follow = follow;
  return follow;
}


/**
 * La parada del horario de la que habla una actualización: por su parada (stopId) y, si el viaje pasa más de una vez
 * por ella, la de su número (stopSequence) o la más cercana; sin parada, o si no está en el horario, por su número.
 * El número solo no basta: AMB numera 1 la parada de salida de los viajes que aún no han salido, que en su horario es
 * la 0 (y así se comparaba su hora con la de la parada siguiente).
 */
function stopOfUpdate(u, stops) {
  let best;
  for (const s of stops) {
    if (u.stopId === undefined || s.stopId !== u.stopId) continue;
    if (u.stopSequence === undefined || s.seq === u.stopSequence) return s;
    if (!best || Math.abs(s.seq - u.stopSequence) < Math.abs(best.seq - u.stopSequence)) best = s;
  }
  return best ?? (u.stopSequence === undefined ? undefined : stops.find((s) => s.seq === u.stopSequence));
}

/**
 * Retraso (s) de cada viaje en curso según los trip updates: el que dan o, si no, hora prevista menos hora programada;
 * null si no se sabe. Un viaje cuyas horas previstas son todas, al segundo, las del horario no trae tiempo real (así
 * da Euskotren los viajes de los que no sabe nada): su retraso no se sabe, no es 0.
 */
function delaysFromTripUpdates(feed, schedule) {
  const byId = new Map(schedule.trips.map((t) => [t.id, t]));
  const out = new Map();
  for (const e of feed.entity ?? []) {
    const tu = e.tripUpdate;
    const trip = tu && byId.get(tu.trip?.tripId);
    if (!trip) continue;
    // Cancelado: no circula (sale como cancelación, ver cancellations).
    if (tu.trip.scheduleRelationship === 'CANCELED' || tu.trip.scheduleRelationship === 'DELETED') continue;
    const ymd = tu.trip.startDate;
    const stops = tripStops(trip, schedule);
    const midnight = ymd ? madridLocalToMs(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}T00:00:00`) / 1000 : NaN;
    /** Hora prevista menos la del horario en esa parada (s), o null si no se puede saber. */
    const versus = (u, ev) => {
      const stop = Number.isFinite(ev?.time) && Number.isFinite(midnight) ? stopOfUpdate(u, stops) : undefined;
      return stop ? ev.time - (midnight + (u.arrival ? stop.arr : stop.dep)) : null;
    };
    const updates = tu.stopTimeUpdate ?? [];
    let delay = null;
    let fromTime = false;
    for (const u of updates) {
      const ev = u.arrival ?? u.departure;
      if (Number.isFinite(ev?.delay)) { delay = ev.delay; break; }
      const d = versus(u, ev);
      if (d !== null) { delay = d; fromTime = true; break; }
    }
    if (fromTime && delay === 0 && updates.every((u) => {
      const ev = u.arrival ?? u.departure;
      return !Number.isFinite(ev?.delay) && (versus(u, ev) ?? 0) === 0;
    })) delay = null;
    if (delay === null && Number.isFinite(tu.delay)) delay = tu.delay;
    out.set(trip.id, { delay, ymd });
  }
  return out;
}

/** Trozo de un trazado entre dos distancias (m), como [lon, lat] redondeados. */
// Dónde pinta la web el vehículo (`at`, [lon, lat], la posición de la lista que tiene): sobre su trazado y cerca de
// donde está ahora (una lectura antes o después, como mucho unos km), su recorrido acaba ahí y lo que le queda empieza
// ahí. Cada minuto, durante unos segundos, la lista y lo que le queda salían de lecturas distintas y la línea empezaba a
// más de 1 km del autobús. Si no está sobre el trazado (no es de esta lectura ni de la anterior), donde está ahora.
const SHOWN_WINDOW_M = 5000;
const SHOWN_MAX_OFF_M = 30;
function shownAlong(p, at) {
  if (!at) return p.to;
  const near = nearestAlong(p.shape, at[0], at[1], Math.max(0, p.to - SHOWN_WINDOW_M), Math.min(p.end, p.to + SHOWN_WINDOW_M));
  return near && near.off <= SHOWN_MAX_OFF_M ? near.along : p.to;
}

function stretch(shape, from, to) {
  const { coords, dist } = shape;
  const at = (d) => { const q = pointAlong(shape, d); return [round5(q.lon), round5(q.lat)]; };
  const out = [at(from)];
  for (let i = 0; i < dist.length; i++) if (dist[i] > from && dist[i] < to) out.push([round5(coords[i * 2]), round5(coords[i * 2 + 1])]);
  out.push(at(to));
  return out;
}

/**
 * @param {{ nap: ReturnType<typeof import('../nap/nap-client.js').createNapClient>, http: import('../http/http-client.js').HttpClient,
 *           log?: import('../../../application/ports.js').LoggerPort, pool?: import('../workers/cpu-pool.js').CpuPool,
 *           railGeometry?: import('../../../application/ports.js').RailNetworkPort | null }} deps
 *   railGeometry: red de vías detallada (con metro y tranvía) para llevar a la vía los trazados que se
 *   salen de ella; sin ella, los de cada operador tal cual.
 *   pool: hilos de cálculo donde se leen los horarios (de uno en uno por hilo en todo el servidor: al
 *   arrancar, o al cambiar de día, se juntarían en memoria decenas de ZIP descomprimidos a la vez).
 * @param {{ id: string, name: string, operator?: string, ficheroId?: number, dataset?: number, feeds?: Feed[], credit?: string,
 *           license?: string, interval?: number, mode?: import('../../../domain/model.js').Mode, tripUpdatesUrl?: string,
 *           label?: (trip: object) => string, line?: (name: string|null) => string|null, cancellationCredit?: string,
 *           numberedService?: boolean }} options
 *   dataset: conjunto de datos del NAP al que pertenece el fichero (para su fecha de actualización).
 *   cancellationCredit: con tripUpdatesUrl, la atribución de sus cancelaciones (la de la fuente habla de la
 *   posición estimada, que en ellas no hay).
 *   feeds: varios ficheros en una sola fuente (empresas con muchos conjuntos), en lugar de ficheroId/dataset/operator.
 *   credit: atribución que pide el propio operador además de la del NAP ("Powered by CRTM"…). En un grupo,
 *   la que pide uno solo de sus operadores va en su fichero (Feed.credit) y no en la de todo el grupo.
 *   numberedService: el label de cada viaje es su número de tren, el mismo todos los días (Ouigo): se sigue por
 *   él; sin esto, cada viaje se reconoce por su línea, su parada de origen y su hora de salida (domain/seguir.js).
 * @typedef {{ ficheroId: number, dataset: number, operator: string, credit?: string, excludeAgency?: RegExp, excludeRoute?: RegExp }} Feed
 * @returns {import('../../../application/ports.js').DataSourcePort}
 */
export function createGtfsScheduleSource({ nap, http, log, cache, pool = inlinePool, railGeometry = null, roads = null, now: clock = () => Date.now() }, options) {
  const { id, name, mode, tripUpdatesUrl, interval = 30_000 } = options;
  // Cancelaciones de su tiempo real: desde cuándo las ve el radar (el feed no dice cuándo se publicaron).
  const seenStore = tripUpdatesUrl ? createSeenStore({ cache, name: `${id}-cancelaciones-vistas.v1` }) : null;
  const feeds = options.feeds ?? [{ ficheroId: options.ficheroId, dataset: options.dataset, operator: options.operator }];
  const loaded = new Map(); // índice del fichero → { schedule, updatedAt }
  let loadedAt = 0;
  let loadedDay = null; // día de servicio (Madrid) para el que se cargaron los horarios
  const failed = new Set(); // índices de los ficheros del grupo que fallaron en la última carga
  let failedAt = 0;
  // Tramo de trazado recorrido en los últimos 45 min por cada vehículo de la última lectura y hasta
  // dónde llega su viaje: id → { shape, from, to, end } (distancias en metros), o null si se queda
  // en la última parada.
  let paths = new Map();
  // Paradas del viaje de cada vehículo de la última lectura y su hora en el horario entonces: id →
  // { stops, tt, offset, delaySec }. Las paradas son las que el viaje ya guarda mientras circula.
  let running = new Map();
  // Autobuses que alguien está mirando (su ficha pide sus paradas) y esperan su carretera: id → sus paradas ([lon, lat]).
  // En cuanto llegan todos sus tramos, la fuente pide leerse ya (readSoon) en vez de esperar a su intervalo.
  const watched = new Map();
  // Los que no son autobuses pueden ir por las vías del IGN (ver tripShape): su licencia pide citarlas.
  const viaCredit = mode !== 'bus' && railGeometry?.credit ? ` · trazado por la vía: ${railGeometry.credit}` : '';
  const estimatedLicense = (credit) => `Powered by MITRAMS (Punto de Acceso Nacional) · ${credit} · `
    + `Posición estimada a partir del horario (dato explotado, no GPS)${viaCredit}`;
  const feedCredit = (f) => f.credit ?? f.operator;
  let refineBudget = REFINE_PER_READ; // trazados que aún se pueden rehacer en esta lectura
  const warnedEnding = new Set(); // 'fichero|último día' de los horarios que ya se ha avisado de que se acaban

  /**
   * Hasta cuándo vale el horario (en un grupo, el primero que se acaba y de qué operador). Si le quedan
   * SCHEDULE_ENDING_DAYS días o menos, se avisa una vez en el registro: cuando caduca, sus vehículos dejan
   * de salir sin que nada falle (le pasó a Metro de Madrid en mayo de 2026).
   */
  function validity() {
    const today = madridServiceDay(clock(), 0).ymd;
    let until = null;
    let of = null;
    for (const [fi, { schedule }] of loaded) {
      const v = schedule.validUntil;
      if (!v) continue;
      if (!until || v < until) { until = v; of = feeds[fi].operator; }
      const left = daysLeft(v, today);
      if (left <= SCHEDULE_ENDING_DAYS && !warnedEnding.has(`${fi}|${v}`)) {
        warnedEnding.add(`${fi}|${v}`);
        const when = left < 0 ? 'ya ha caducado' : left === 0 ? 'hoy es su último día' : `quedan ${left} días`;
        log?.warn(`[${id}] ${feeds[fi].operator}: su horario vale hasta el ${v.slice(6, 8)}/${v.slice(4, 6)}/${v.slice(0, 4)} (${when}); `
          + 'si el NAP no publica otro, sus vehículos dejarán de salir');
      }
    }
    return { until, of };
  }

  /**
   * Trazado del viaje y distancia de cada parada sobre él (se calcula una vez por viaje, sólo para los que
   * llegan a circular); null si no tiene o sus paradas no encajan en él. Con la red de vías, los tramos que
   * se salen de la vía se rehacen por ella, y un viaje de metro, tranvía o tren sin trazado (o con uno que
   * no pasa por sus paradas: en el TRAM d'Alacant hay viajes con el de otra línea) lo toma de la vía entre
   * sus paradas. Los autobuses no van por vías: uno sin trazado (o con uno que no pasa por sus paradas) va por la
   * carretera entre ellas (`roads`, CartoCiudad), cuando ya se saben todos sus tramos; mientras falte alguno (se piden
   * en segundo plano), se queda en la última parada por la que ha pasado, como antes.
   */
  function tripShape(schedule, trip, stops) {
    const bus = trip.route.mode === 'bus';
    const net = bus ? null : railGeometry?.network() ?? null;
    // Uno que esperaba tramos de carretera se vuelve a mirar en cuanto llega alguno nuevo.
    const waiting = trip.onShapeRoads !== undefined && trip.onShapeRoads !== roads?.version();
    if (trip.onShape !== undefined && trip.onShapeNet === net && !waiting) return trip.onShape;
    if (net && schedule.onRail?.net !== net) schedule.onRail = { net, shapes: new Map(), byStops: new Map() };
    let complete = true; // false: algún trazado se queda para la próxima lectura (sin turno en esta)
    /** El trazado por la vía de estos puntos, guardado por clave; undefined si en esta lectura ya no hay turno. */
    const onRail = (memo, key, points, unchanged) => {
      if (!memo.has(key)) {
        if (refineBudget <= 0) {
          complete = false;
          return undefined;
        }
        refineBudget--;
        const pts = points();
        const out = refineToRail(net, pts);
        memo.set(key, out === pts ? unchanged : buildShape(out.flat()));
      }
      return memo.get(key);
    };
    const original = trip.shape >= 0 ? schedule.shapes[trip.shape] : null;
    let shape = null;
    let along = null;
    if (original) {
      const refined = net ? onRail(schedule.onRail.shapes, trip.shape, () => shapePoints(original), original) ?? original : original;
      along = stopsAlongShape(stops, refined);
      shape = refined;
      if (!along && refined !== original) {
        along = stopsAlongShape(stops, original); // las paradas no encajan en el rehecho: el del operador
        shape = original;
      }
    }
    if (!along && net) {
      const key = stops.map((st) => `${st.lon},${st.lat}`).join(';');
      const byStops = onRail(schedule.onRail.byStops, key, () => stops.map((st) => [st.lon, st.lat]), null);
      const fit = byStops ? stopsAlongShape(stops, byStops) : null;
      if (fit) {
        shape = byStops;
        along = fit;
      }
    }
    let byRoad = false;
    trip.onShapeRoads = undefined;
    if (!along && bus && roads) {
      const road = roadShape(schedule, stops);
      if (road === undefined) trip.onShapeRoads = roads.version(); // faltan tramos: se mira otra vez cuando lleguen
      else if (road) {
        // Hecho de tramos de parada a parada: cada parada está donde empieza el suyo (no hace falta encajarlas).
        ({ shape, along } = road);
        byRoad = true;
      }
    }
    if (!complete && trip.onShape !== undefined) return trip.onShape; // el de antes, hasta la próxima lectura
    trip.onShape = along ? { shape, along, ...(byRoad && { byRoad: true }) } : null;
    trip.onShapeNet = complete ? net : null;
    return trip.onShape;
  }

  /**
   * La carretera de un viaje de autobús, de parada en parada, con la distancia de cada parada sobre ella ({ shape,
   * along }), guardada por sus paradas (los viajes con las mismas la comparten); undefined mientras falte algún tramo.
   * Un tramo sin ruta (una parada mal situada, en un puerto o en una urbanización) va en recta si es corto; si no, el
   * viaje se queda sin carretera (null) y su autobús, en la última parada.
   */
  function roadShape(schedule, stops) {
    const memo = (schedule.byRoad ??= new Map());
    const key = stops.map((st) => `${st.lon},${st.lat}`).join(';');
    const hit = memo.get(key);
    if (hit !== undefined && (hit.road !== undefined || hit.version === roads.version())) return hit.road;
    const legs = [];
    let missing = false;
    for (let i = 0; i + 1 < stops.length; i++) {
      const from = [stops[i].lon, stops[i].lat];
      const to = [stops[i + 1].lon, stops[i + 1].lat];
      const road = roads.segment(from, to);
      if (road === undefined) missing = true;
      else if (missing) continue; // ya se sabe que falta alguno: sólo se piden los demás
      else if (road) legs.push(road);
      else if (straightMeters(from, to) <= ROAD_STRAIGHT_MAX_M) legs.push([...from, ...to]);
      else {
        memo.set(key, { road: null });
        return null;
      }
    }
    if (missing) {
      memo.set(key, { road: undefined, version: roads.version() });
      return undefined;
    }
    const road = shapeFromLegs(legs);
    memo.set(key, { road });
    return road;
  }

  function vehicle(fi, schedule, trip, day, t, delaySec, offset = 0, nextPaths = paths, nextRunning = running) {
    const tt = t - offset;
    if (tt < trip.first || tt > trip.last) { // descarte barato antes de crear objetos
      if (tt > trip.last) { // ya ha acabado: no hace falta guardar sus paradas ni sus claves
        trip.stopObjects = undefined;
        trip.follow = undefined;
      }
      return null;
    }
    const stops = tripStops(trip, schedule, true);
    const onShape = tripShape(schedule, trip, stops);
    // Dónde está, lo recorrido, lo que le queda y hacia dónde va: reglas del dominio.
    const est = estimatePosition({ stops, mode: trip.route.mode, shape: onShape?.shape ?? null, along: onShape?.along ?? null, t: tt });
    if (!est) return null;
    const instance = offset ? `:${offset}` : '';
    const vid = `${id}:${feeds.length > 1 ? `${fi}:` : ''}${trip.id}:${day.ymd}${instance}`;
    if (est.path !== undefined) nextPaths.set(vid, est.path);
    // Sus paradas, para su ficha (tripStops): las del viaje, que ya se guardan mientras circula.
    const roadPending = trip.route.mode === 'bus' && !onShape && trip.onShapeRoads !== undefined;
    nextRunning.set(vid, { stops, tt, offset, delaySec, roadPending });
    const { operator } = feeds[fi];
    const line = options.line ? options.line(trip.route.line) : trip.route.line;
    const label = options.label?.(trip) ?? trip.label ?? null;
    return {
      id: vid,
      mode: trip.route.mode,
      operator,
      service: operator,
      line,
      label,
      follow: tripFollow(trip, stops, { operator, line, label, numbered: !!options.numberedService, realtime: !!tripUpdatesUrl, offset }),
      lat: est.lat,
      lon: est.lon,
      delay: delaySec === null ? null : Math.round(delaySec / 60),
      estimated: true,
      ...(est.ahead ? { ahead: true } : {}),
      // Su horario no trae el trazado: va por la carretera entre sus paradas (CartoCiudad), aproximada; o la está
      // esperando (se piden sus tramos).
      ...(onShape?.byRoad ? { byRoad: true } : {}),
      ...(roadPending ? { roadPending: true } : {}),
      stops: true, // sus paradas, con su hora: /api/stops
      ...(est.heading !== null ? { heading: est.heading } : {}),
      atLastStop: est.atLastStop,
      origin: stops[0].name,
      destination: stops.at(-1).name,
      current: est.current,
      next: est.next,
      // Desde la medianoche de su día de servicio: un viaje que salió ayer y llega hoy (horas de más de 24 h en su
      // GTFS, como el Algeciras 23:00 → Barcelona 17:55 de ALSA) lleva la fecha de hoy, no la de ayer.
      nextEta: est.nextArr !== null ? madridDateTime(day.midnight + (est.nextArr + offset + (delaySec ?? 0)) * 1000) : null,
    };
  }

  /**
   * El horario de un fichero para hoy y ayer. Leerlo cuesta mucha CPU (en el servidor, más de tres
   * minutos todos juntos al arrancar), así que se guarda en disco con la huella del ZIP, los días y
   * el código que lo calcula: tras un despliegue o un reinicio, el mismo día, se lee de ahí.
   */
  async function scheduleOf(feed, days) {
    const zip = await nap.gtfs(feed.ficheroId, RELOAD_MS);
    if (!cache?.readValue) return pool.run('schedule', [zip, mode, days, feed]);
    const name = `horario-${feed.ficheroId}-${sha1(`${id}|${mode}|${feed.excludeAgency}|${feed.excludeRoute}`).slice(0, 8)}.v8`;
    const key = [PARSER, sha1(zip), days.today.ymd, days.yesterday.ymd].join('|');
    const saved = await cache.readValue(name);
    if (saved?.key === key) return unpackSchedule(saved.schedule);
    const schedule = await pool.run('schedule', [zip, mode, days, feed]);
    await cache.writeValue(name, { key, schedule: packSchedule(schedule).value });
    return schedule;
  }

  /**
   * Carga los horarios (de uno en uno en todo el servidor); si falla un fichero de un grupo, el resto
   * sigue. `only`: sólo esos ficheros (los que fallaron), sin cambiar cuándo toca la carga completa.
   */
  async function load(today, only = null) {
    const days = { today: madridServiceDay(Date.now(), 0), yesterday: madridServiceDay(Date.now(), -1) };
    for (const [fi, feed] of feeds.entries()) {
      if (only && !only.includes(fi)) continue;
      try {
        const schedule = await pool.queue(() => scheduleOf(feed, days));
        // La licencia pide citar esta fecha: si el NAP no la da, se avisa y se sigue con la anterior.
        const updatedAt = await nap.updatedAt(feed.dataset, feed.ficheroId).then(madridLocalToMs).catch((err) => {
          log?.warn(`[${id}] ${feed.operator}: sin fecha de actualización del NAP (${err.message})`);
          return loaded.get(fi)?.updatedAt ?? null;
        });
        loaded.set(fi, { schedule, updatedAt });
        failed.delete(fi);
      } catch (err) {
        if (feeds.length === 1) throw err;
        failed.add(fi);
        log?.warn(`[${id}] ${feed.operator} (fichero ${feed.ficheroId}): ${err.message}${only ? '' : '; se reintentará en 10 min'}`);
      }
    }
    failedAt = Date.now();
    if (only) return;
    loadedAt = Date.now();
    loadedDay = today;
  }

  const license = options.license ?? estimatedLicense(options.credit
    ?? [...new Set(feeds.map((f) => (f.credit ? `${f.operator} (${f.credit})` : f.operator)))].join(', '))
    + (feeds.map((f) => modeFixNote(f.ficheroId)).find(Boolean) ?? '');

  /**
   * Viajes que su tiempo real da como cancelados o con paradas suprimidas, con lo que dice su horario: de
   * dónde a dónde, a qué hora y por dónde pasa. Las paradas suprimidas de los autobuses van por línea (AMB
   * suprime paradas, por un desvío, en decenas de expediciones a la vez, y cada una trae sólo las que le
   * quedan): una por línea, con todas las que suprime y en cuántas expediciones, sin la lista entera.
   * @returns {import('../../../domain/cancelaciones.js').Cancellation[]} sin `seen` (lo pone fetch)
   */
  function cancellations(feed, schedule, operator) {
    const byId = new Map(schedule.trips.map((t) => [t.id, t]));
    const out = [];
    const byLine = new Map(); // línea → cancelación de la línea, con sus paradas suprimidas (nombre → [lon, lat])
    for (const [tripId, c] of tripChanges(feed)) {
      const trip = byId.get(tripId);
      if (!trip) continue; // no está en el horario de hoy: no se sabría ni su línea
      const stops = tripStops(trip, schedule);
      const skipped = new Set(c.skipped
        .map((s) => stops.findIndex((st) => (s.stopSequence !== null ? st.seq === s.stopSequence : st.stopId === s.stopId)))
        .filter((i) => i >= 0));
      const line = (options.line ? options.line(trip.route.line) : trip.route.line) ?? null;
      const bus = trip.route.mode === 'bus';
      const list = (withTimes) => stops.map((st, i) => ({
        name: st.name, at: [st.lon, st.lat], time: withTimes ? (i === 0 ? st.dep : st.arr) : null, skipped: skipped.has(i),
      }));
      const common = {
        cancelled: c.cancelled, running: c.running, date: c.startDate, operator, publisher: operator, mode: trip.route.mode,
        service: null, line, feed: 'GTFS-RT de actualizaciones de viaje', feedUrl: tripUpdatesUrl, credit: options.cancellationCredit ?? license,
      };
      if (bus && !c.cancelled && skipped.size) {
        const key = line ?? trip.route.id ?? tripId;
        let had = byLine.get(key);
        if (!had) {
          byLine.set(key, (had = {
            ...common, id: `${id}-suprimidas:${key}`, stops: null, trips: 0, places: new Map(), date: c.startDate,
            who: line ? `Línea ${line} de ${operator}` : operator, number: null,
          }));
        }
        had.trips++;
        had.follow ??= followOf(lineKey({ operator, line }));
        for (const i of [...skipped].sort((a, b) => a - b)) if (!had.places.has(stops[i].name)) had.places.set(stops[i].name, [stops[i].lon, stops[i].lat]);
        continue;
      }
      const label = options.label?.(trip) ?? trip.label ?? null;
      out.push({
        ...common, id: `${id}-cancelado:${tripId}${c.startDate ? `:${c.startDate}` : ''}`, stops: list(true), number: trip.label ?? null,
        follow: tripFollow(trip, stops, { operator, line, label, numbered: !!options.numberedService, realtime: true }),
        who: bus ? `Autobús ${line ?? ''} de ${operator}`.replace(/\s+/g, ' ') : [operator, line, trip.label].filter(Boolean).join(' '),
      });
    }
    const lines = [...byLine.values()].map(({ places, ...l }) => ({ ...l, skippedNames: [...places.keys()], at: places.values().next().value ?? null }));
    return [...out, ...lines];
  }

  return {
    id,
    name,
    kind: 'vehicles',
    interval,
    requires: ['NAP_API_KEY'],
    url: tripUpdatesUrl ?? (feeds.length === 1 ? napDatasetPage(feeds[0].dataset) : 'https://nap.transportes.gob.es'),
    license,
    // En un grupo, la ficha de cada vehículo cita sólo a su operador (y lo que este pida, como TMB).
    ...(feeds.length > 1 ? { operatorLicenses: Object.fromEntries(feeds.map((f) => [f.operator, estimatedLicense(feedCredit(f))])) } : {}),
    /**
     * Tramo de su trazado recorrido en los últimos 45 min, como [lon, lat], para dibujarlo por la calle
     * y no uniendo con rectas las posiciones de cada lectura. null: autobús sin trazado (se queda en la
     * última parada); undefined: no es un vehículo de esta fuente o su ruta no tiene trazado.
     */
    path(vehicleId, at = null) {
      const p = paths.get(vehicleId);
      if (p?.stops) return undefined; // sin trazado: sus posiciones ya van en línea recta entre paradas
      return p ? stretch(p.shape, p.from, Math.max(p.from, shownAlong(p, at))) : p;
    },
    /** Lo que le queda hasta la última parada de su viaje, por su trazado o, si no tiene, uniendo sus
     * paradas (null o undefined como en path). */
    ahead(vehicleId, at = null) {
      const p = paths.get(vehicleId);
      if (p?.stops) return [p.at, ...p.stops].map(([lon, lat]) => [round5(lon), round5(lat)]);
      return p ? stretch(p.shape, shownAlong(p, at), p.end) : p;
    },
    /**
     * Paradas de su viaje según el horario, con su hora (la de salida en la primera) y, con el retraso
     * real (Euskotren, AMB), la prevista; las que ya ha pasado, a la hora de la última lectura. null si
     * el vehículo ya no circula; undefined si no es de esta fuente.
     */
    tripStops(vehicleId) {
      const r = running.get(vehicleId);
      if (!r) return vehicleId.startsWith(`${id}:`) ? null : undefined;
      const { stops, tt, offset, delaySec, roadPending } = r;
      // Alguien mira este autobús y aún le faltan tramos de carretera: que pasen delante de la cola, y en cuanto estén
      // todos, que la fuente se lea otra vez (readSoon).
      if (roadPending && roads) {
        const points = stops.map((s) => [s.lon, s.lat]);
        roads.hurry(points);
        if (watched.has(vehicleId) || watched.size < MAX_WATCHED) watched.set(vehicleId, points);
      }
      const next = nextStopIndex(stops, tt);
      return tripStopList(stops.map((s, i) => ({ name: s.name, at: [s.lon, s.lat], time: (i === 0 ? s.dep : s.arr) + offset })),
        next, { delaySec, here: tt >= (stops[next]?.arr ?? Infinity) });
    },
    readSoon() {
      if (!roads) return false;
      for (const points of watched.values()) if (roads.missing(points) === 0) return true;
      return false;
    },
    async fetch() {
      refineBudget = REFINE_PER_READ;
      // Esta lectura rehace lo que esperaban: si alguno sigue esperando, su ficha lo volverá a pedir.
      watched.clear();
      // Se recarga cada día (sólo se guardan los viajes de hoy y los de ayer que pasan de medianoche).
      const today = madridServiceDay(Date.now(), 0).ymd;
      if (!loaded.size || today !== loadedDay || Date.now() - loadedAt > RELOAD_MS) await load(today);
      else if (failed.size && Date.now() - failedAt >= RETRY_MS) await load(today, [...failed]);
      const first = loaded.get(0)?.schedule;
      const rtFeed = tripUpdatesUrl && first ? decodeFeed(await http.bytes(tripUpdatesUrl)) : null;
      if (rtFeed?.damaged) log?.warn(`[${id}] su tiempo real llega mal formado: se descartan ${rtFeed.damaged} partes y se usa el resto`);
      const rt = rtFeed ? delaysFromTripUpdates(rtFeed, first) : null;
      const now = Date.now();
      const vehicles = [];
      const nextPaths = new Map();
      const nextRunning = new Map();
      // Un tren que salió antes de medianoche pertenece al día de servicio anterior.
      const serviceDays = [madridServiceDay(now, 0), madridServiceDay(now, -1)];
      for (const [fi, { schedule }] of loaded) {
        for (const day of serviceDays) {
          const t = Math.floor((now - day.midnight) / 1000);
          for (const trip of schedule.trips) {
            if (rt) {
              const live = rt.get(trip.id);
              if (!live || (live.ymd && live.ymd !== day.ymd)) continue;
              // Sin retraso conocido, donde dice su horario (y sin retraso en la ficha, no 0).
              const v = vehicle(fi, schedule, trip, day, t - (live.delay ?? 0), live.delay, 0, nextPaths, nextRunning);
              if (v) vehicles.push(v);
              continue;
            }
            if (!serviceRuns(schedule.calendar.get(trip.serviceId), schedule.exceptions.get(trip.serviceId), day.ymd, day.weekday)) continue;
            if (!trip.freqs.length) {
              const v = vehicle(fi, schedule, trip, day, t, null, 0, nextPaths, nextRunning);
              if (v) vehicles.push(v);
              continue;
            }
            // Las repeticiones del viaje plantilla, con su tope (las filas de frecuencia que no valen no dan ninguna).
            for (const off of tripFrequencyOffsets(trip.freqs, trip.first, trip.last - trip.first, t)) {
              const v = vehicle(fi, schedule, trip, day, t, null, off, nextPaths, nextRunning);
              if (v) vehicles.push(v);
            }
          }
        }
      }
      paths = nextPaths;
      running = nextRunning;
      let events = null;
      if (rtFeed) {
        const found = cancellations(rtFeed, first, feeds[0].operator);
        const since = await seenStore.stamp(found.map((c) => c.id));
        const current = found.map((c) => cancellationEvent({ ...c, ...since(c.id) }, now));
        // Las que su feed ha dejado de publicar hoy siguen hasta medianoche, como retiradas.
        events = [...current, ...await seenStore.withdrawn(current, { clock: madridClock(now), endOfDay: madridServiceDay(now, 1).midnight })];
      }
      // En los grupos, la fecha del horario más reciente, la del más antiguo y la de cada operador.
      const dates = [...loaded.values()].map((l) => l.updatedAt).filter(Boolean);
      const byOperator = {};
      if (feeds.length > 1) {
        for (const [fi, { updatedAt }] of loaded) {
          const op = feeds[fi].operator;
          if (updatedAt && updatedAt > (byOperator[op] ?? 0)) byOperator[op] = updatedAt;
        }
      }
      const valid = validity();
      return {
        vehicles,
        ...(events ? { events } : {}),
        datasetValidUntil: isoDay(valid.until),
        ...(feeds.length > 1 && valid.of ? { datasetValidUntilOf: valid.of } : {}),
        datasetUpdated: dates.length ? Math.max(...dates) : null,
        datasetUpdatedFrom: dates.length > 1 ? Math.min(...dates) : null,
        ...(feeds.length > 1 ? { datasetUpdatedBy: byOperator } : {}),
        // Hora de los retrasos en tiempo real (AMB, Euskotren), la que hay que citar con ellos.
        ...(rtFeed ? { sourceTime: Number(rtFeed.header?.timestamp) * 1000 || null } : {}),
      };
    },
  };
}
