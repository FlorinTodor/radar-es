// Puertos: los contratos que la aplicación necesita del exterior. Los adaptadores
// (adapters/outbound) los implementan y main.js los inyecta en los casos de uso. Los adaptadores
// de entrada (HTTP, planificador) sólo hablan con casos de uso; de los puertos, sólo usan el registro
// y las métricas.
// JavaScript no tiene interfaces, así que se documentan con JSDoc y se comprueban
// en el arranque con `assertPort`.

/**
 * Fuente de datos externa (Renfe, DGT, IGN...).
 * @typedef {object} DataSourcePort
 * @property {string} id
 * @property {string} name
 * @property {'vehicles'|'events'|'metrics'} kind
 * @property {number} interval                 ms entre lecturas.
 * @property {string} [license]
 * @property {string} [url]
 * @property {string} [page]                   Ficha pública del conjunto de datos, para enlazarla en vez de `url`.
 * @property {string} [paused]               Motivo por el que la fuente está en pausa: se registra y se cita en /legal,
 *                                              pero no se lee (sale como desactivada, con este motivo).
 * @property {string[]} [requires]             Variables de entorno necesarias (claves de API).
 * @property {Record<string, string>} [operatorLicenses]  Fuentes que agrupan a varios operadores: la atribución
 *                                              de cada uno, por el `operator` de sus vehículos, para citar sólo la suya.
 * @property {boolean} [cleanPositions]        Su licencia permite modificar los datos: se descartan sus posiciones
 *                                              repetidas o imposibles. Si no, se muestran tal cual.
 * @property {boolean} [onRailNetwork]         Sus trenes (ids `<id de la fuente>:…`) circulan por la red ferroviaria
 *                                              general y sus posiciones caen sobre ella: su recorrido reciente se
 *                                              dibuja por la vía (RailNetworkPort) y no con rectas.
 * @property {() => Promise<import('../domain/model.js').SourceResult>} fetch
 * @property {(vehicleId: string, at?: number[]|null) => number[][]|null|undefined} [path]  Sólo fuentes de posiciones
 *   estimadas: tramo de trazado ([lon, lat]) que el vehículo ha recorrido según su horario, para
 *   dibujarlo por la calle. null = sin trazado; undefined = vehículo desconocido para la fuente. Con `at` ([lon, lat],
 *   donde lo pinta la web), acaba ahí si está sobre su trazado y cerca de donde va ahora.
 * @property {(vehicleId: string, at?: number[]|null) => number[][]|null|undefined} [ahead]  Sólo fuentes de posiciones estimadas:
 *   lo que le queda al vehículo hasta su última parada ([lon, lat]), por su trazado o, sin él, uniendo sus
 *   paradas. null = no se sabe; undefined = vehículo desconocido para la fuente (como en `path`). Con `at`, empieza
 *   ahí (como en `path`).
 * @property {string} [shapeNetwork]           Red de NetworkCatalogPort.lines() cuyos trazados (`shape` de cada
 *                                              vehículo, el shape_id de su GTFS) usan sus viajes.
 * @property {(vehicleId: string) => number[][]|null} [stopsAhead]  Con shapeNetwork: paradas que le quedan al
 *   vehículo ([lon, lat], en orden, la última su destino), para dibujar lo que le queda por el trazado de su
 *   viaje sin salirse de ellas (domain/route-ahead.js). null si no se saben.
 * @property {(vehicleId: string) => { gauge: 'standard'|'iberian'|null, stops: number[][]|null }|null|undefined} [railTrip]
 *   Sólo fuentes con onRailNetwork: ancho de vía por el que va el tren (null: cualquiera) y paradas que
 *   le quedan ([lon, lat], en orden, desde la próxima; null si no se saben), para dibujar por la vía su
 *   recorrido y lo que le queda hasta su destino. null = viaje desconocido; undefined = tren de otra fuente.
 * @property {(vehicleId: string) => { shape: { coords: Float32Array, dist: Float32Array }, since: number, tripId: string }|null|undefined} [tripShape]
 *   Sólo fuentes con GPS cuyo tiempo real dice qué viaje hace cada vehículo: el trazado de ese viaje (de su horario) y desde
 *   cuándo lo hace (epoch ms; lo de antes es de otro viaje). Su recorrido y lo que le queda van por él. null = no se sabe;
 *   undefined = vehículo de otra fuente. Sus vehículos llevan `ahead`.
 * @property {boolean} [rawTrack]  Con tripShape: su licencia pide no alterar el contenido, así que su recorrido son sus
 *   posiciones tal cual (lo que le queda sí va por el trazado de su viaje, que publica el propio operador).
 * @property {(vehicleId: string) => import('../domain/trip-stops.js').TripStops|null|undefined} [tripStops]  Paradas del
 *   viaje del vehículo, del origen al destino, con su hora si se sabe y las que ya ha pasado (los vehículos llevan
 *   `stops`). null = no se saben; undefined = vehículo de otra fuente.
 * @property {() => boolean} [readSoon]  true si conviene leerla ya, sin esperar a su intervalo: un autobús que alguien
 *   está mirando esperaba su carretera y ya han llegado todos sus tramos (el planificador lo pregunta cada poco).
 */

/**
 * Catálogo de estaciones.
 * @typedef {object} StationCatalogPort
 * @property {() => Promise<number>} load
 * @property {(code: string) => import('../domain/model.js').Station | undefined} get
 * @property {(code: string) => string|null} name
 * @property {(lat: number, lon: number, maxKm?: number) => { station: import('../domain/model.js').Station, km: number } | null} nearest
 * @property {() => import('../domain/model.js').Station[]} all
 */

/**
 * Trazado de una línea: una Feature GeoJSON de la colección de NetworkCatalogPort.lines().
 * @typedef {object} NetworkLine
 * @property {'Feature'} type
 * @property {{ type: 'LineString', coordinates: number[][] }} geometry  [lon, lat]: el trazado de los viajes con `shapes`.
 * @property {object} properties
 * @property {string} properties.network    Red a la que pertenece (la `shapeNetwork` de las fuentes).
 * @property {string} [properties.line]
 * @property {string} [properties.color]
 * @property {import('../domain/model.js').Mode} [properties.mode]
 * @property {string[]} [properties.shapes]  Trazados (shape_id de su GTFS) que dibuja: los viajes de las fuentes
 *   con `shapeNetwork` se buscan por «red + shape_id» (el `shape` de cada vehículo).
 */

/**
 * Red de líneas de metro, tranvía y Cercanías (trazados estáticos para pintar en el mapa).
 * @typedef {object} NetworkCatalogPort
 * @property {() => Promise<number>} load
 * @property {() => { type: 'FeatureCollection', features: NetworkLine[] }} lines
 *   Devuelve el MISMO objeto mientras no se recargue (load): query-situation usa su identidad para
 *   saber si los trazados han cambiado y tirar lo que calculó con los anteriores. Una recarga da otro.
 * @property {() => Array<{ name: string, credit: string, updated: number | null }>} sources
 *   De dónde sale el trazado de cada red: la atribución y la fecha de actualización que pide su licencia.
 */

/**
 * Red ferroviaria general (tramos de vía en servicio), para dibujar por la vía el recorrido de los
 * trenes de las fuentes con `onRailNetwork`. Se carga detrás, sin bloquear el arranque: mientras no
 * está (o si no se pudo descargar), `network()` da null y los recorridos se unen con rectas.
 * @typedef {object} RailNetworkPort
 * @property {() => Promise<number>} load  Lee la red (de disco o descargándola) y la prepara; devuelve cuántos tramos tiene.
 * @property {() => import('../domain/rail-match.js').RailNetwork | null} network
 *   Devuelve el MISMO objeto mientras no se recargue con otra red: query-situation usa su identidad
 *   para tirar los recorridos que calculó con la anterior.
 * @property {() => boolean} [pending]  true mientras se carga por primera vez (aún no se sabe si habrá red).
 * @property {string} [credit]  Atribución que pide su licencia, si lo que se dibuja con ella la necesita
 *   aparte (las vías del IGN, en las líneas que se rehacen por ellas).
 */

/**
 * Estado vivo del sistema (último dato de cada fuente, estelas, alertas, KPIs).
 * Lo que devuelven las lecturas es sólo para leer. Los recorridos y las alertas activas los cambian
 * las reglas del dominio, a través de `updateTracks` y `updateActiveAlerts`: el repositorio les da su
 * estado, las reglas lo actualizan y el repositorio lo guarda. En memoria es el mismo objeto; otro
 * almacén (Redis, Postgres) lo leería, lo pasaría a la función y guardaría lo que quede.
 * @typedef {object} SituationRepositoryPort
 * @property {(source: DataSourcePort, status: { enabled: boolean, reason?: string }) => void} registerSource
 * @property {(id: string, result: import('../domain/model.js').SourceResult, at: number, ms: number) => void} saveResult
 * @property {(id: string, error: Error, at: number) => void} saveFailure
 * @property {() => import('../domain/model.js').Vehicle[]} vehicles
 * @property {() => import('../domain/model.js').IncidentEvent[]} events
 * @property {() => Record<string, any>} metrics
 * @property {() => import('../domain/model.js').SourceHealth[]} health
 * @property {() => ReadonlyMap<string, readonly import('../domain/tracking.js').TrackPoint[]>} tracks
 * @property {<T>(update: (tracks: Map<string, import('../domain/tracking.js').TrackPoint[]>) => T) => T} updateTracks
 *   Un salto de posición retenido a la espera de la lectura siguiente (domain/tracking.js) va ligado a
 *   cada recorrido: un almacén que los reconstruya en cada llamada sólo perdería esa espera.
 * @property {() => ReadonlyMap<string, import('../domain/model.js').Alert>} activeAlerts
 * @property {<T>(update: (active: Map<string, import('../domain/model.js').Alert>) => T) => T} updateActiveAlerts
 * @property {(alerts: import('../domain/model.js').Alert[]) => void} addResolved
 * @property {() => import('../domain/model.js').Alert[]} resolvedAlerts
 * @property {(kpis: object) => void} setKpis
 * @property {() => object|null} kpis
 * @property {(sample: object, max: number) => void} pushKpiSample  max: muestras que se guardan como mucho; lo
 *   decide quien las toma (detect-alerts), sin otro tope por defecto en el almacén.
 * @property {() => object[]} kpiHistory  Una copia: cambiarla no cambia el histórico guardado.
 */

/**
 * Registro histórico append-only (alertas, KPIs) para análisis posterior.
 * @typedef {object} HistoryPort
 * @property {(stream: string, row: object) => Promise<void>} append  Nunca rechaza: si no puede escribir,
 *   lo registra y sigue (detect-alerts no espera a que termine).
 */

/**
 * Lectura del histórico (el mismo JSONL diario que HistoryPort escribe): el día en cifras lee los KPI y
 * las alertas de días pasados.
 * @typedef {object} HistoryReaderPort
 * @property {(stream: string, day: string) => Promise<object[]>} read  Las filas de ese día («AAAA-MM-DD» de
 *   Madrid), en orden; [] si no hay. Nunca rechaza: las filas que no se leen se saltan.
 * @property {(stream: string) => Promise<string[]>} days  Los días de los que hay fichero, en orden.
 */

/**
 * El registro de cada día del día en cifras (domain/dia.js), uno por día, que sobrevive a reinicios y
 * despliegues; se guardan los últimos días que se enseñan y los más viejos se borran.
 * @typedef {object} DayStorePort
 * @property {(day: string) => Promise<object|null>} load  El registro guardado de ese día, o null.
 * @property {(record: { date: string }) => Promise<void>} save  Nunca rechaza: si no puede escribir, lo registra.
 * @property {() => Promise<string[]>} days  Los días guardados, en orden.
 */

/**
 * Copia del historial de posiciones que sobrevive a un reinicio o a un despliegue (el caso de uso
 * keep-tracks). Durante un relevo hay dos servidores con la misma copia: cada uno la escribe de golpe,
 * y el que arranca lee la que dejó el otro.
 * @typedef {object} TrackStorePort
 * @property {() => Promise<object|null>} load  La última copia guardada, o null si no hay o no se lee.
 * @property {(snapshot: object) => Promise<void>} save  Nunca rechaza: si no puede escribir, lo registra.
 */

/**
 * Lo guardado de la puntualidad histórica (el caso de uso record-punctuality y domain/puntualidad.js), que
 * sobrevive a reinicios y despliegues. Como TrackStore: se escribe de golpe, y en un relevo el servidor que
 * arranca lee la última copia que dejó el otro.
 * @typedef {object} PunctualityStorePort
 * @property {() => Promise<object|null>} load  La última copia guardada, o null si no hay o no se lee.
 * @property {(snapshot: object) => Promise<void>} save  Nunca rechaza: si no puede escribir, lo registra.
 */

/**
 * El resumen de la puntualidad de cada mes cerrado (caso de uso monthly-punctuality y domain/puntualidad-mes.js), que
 * sobrevive a reinicios y despliegues y a que la puntualidad de cada día deje de guardarse. Uno por mes; no se borran.
 * @typedef {object} MonthStorePort
 * @property {(month: string) => Promise<object|null>} load  El resumen guardado de ese mes («AAAA-MM»), o null.
 * @property {(summary: { month: string }) => Promise<boolean>} save  Nunca rechaza: si no puede escribir, lo registra y
 *   devuelve false (true si lo ha guardado).
 * @property {() => Promise<string[]>} months  Los meses guardados, en orden.
 */

/**
 * Las incidencias que ya no salen en el directo, con lo que enseñaba su tarjeta y desde cuándo (caso de uso share), para
 * que su enlace compartido siga diciendo qué eran tras un reinicio o un despliegue. Como TrackStore: se escribe de golpe,
 * y en un relevo el servidor que arranca lee la última copia que dejó el otro.
 * @typedef {object} EndedStorePort
 * @property {() => Promise<object|null>} load  La última copia guardada, o null si no hay o no se lee.
 * @property {(record: object) => Promise<void>} save  Nunca rechaza: si no puede escribir, lo registra.
 */

/**
 * Dibuja la tarjeta de compartir de algo (domain/compartir.js, ShareCard) como PNG de 1200×630, fuera del hilo
 * principal. Sin la letra que necesita, `available()` es false y no dibuja nada (las páginas enseñan la imagen general).
 * @typedef {object} CardRendererPort
 * @property {() => boolean} available
 * @property {(card: import('../domain/compartir.js').ShareCard) => Promise<Uint8Array>} render  Rechaza si no se puede.
 */

/**
 * Lo que sigue cada chat del bot «Sigue tu tren» (caso de uso follow-bot) y lo que ya se le ha avisado, para
 * seguir igual tras un reinicio o un relevo. Sólo el número de cada chat, lo que sigue y desde cuándo.
 * @typedef {object} FollowStorePort
 * @property {() => Promise<object|null>} load  Lo último guardado, o null si no hay o no se lee.
 * @property {(snapshot: object) => Promise<boolean|void>} save  Nunca rechaza: si no puede escribir, lo registra y da
 *   false (así el bot lo vuelve a intentar en la siguiente ronda).
 */

/**
 * Turno para un trabajo que sólo debe hacer un servidor a la vez (el bot: si dos leyeran sus mensajes, los dos
 * avisarían). Durante un relevo hay dos: el que arranca espera a que el otro lo suelte o a que caduque.
 * @typedef {object} LeasePort
 * @property {() => Promise<boolean>} claim  Lo coge o lo renueva; false si lo tiene otro (y no ha caducado).
 * @property {() => Promise<void>} release  Lo suelta, si es suyo.
 */

/**
 * Canal de mensajería del bot (Telegram): recibir lo que escriben, contestar y responder a los botones.
 * @typedef {object} ChatChannelPort
 * @property {(o: { offset: number, waitSec: number }) => Promise<object[]>} receive  Lo nuevo desde `offset`,
 *   esperando hasta `waitSec` si no hay nada (long polling).
 * @property {(m: { chatId: number, text: string, buttons?: Array<Array<{ text: string, data: string }>> }) => Promise<void>} send
 * @property {(o: { id: string, text?: string }) => Promise<void>} answer  Respuesta breve a un botón pulsado.
 * @property {(commands: Array<[string, string]>|null, o?: { lang?: string|null, chatId?: number|null }) => Promise<void>} setCommands
 *   El menú de órdenes del bot: el de siempre, el de un idioma (`lang`) o el de un chat (`chatId`); sin órdenes (null),
 *   se quita (un chat vuelve a ver el de siempre).
 * @property {(o: { description: string, shortDescription: string, lang?: string|null }) => Promise<void>} setDescriptions
 *   Lo que se enseña del bot antes de escribirle y en su perfil, en un idioma (sin `lang`, el de siempre).
 */

/**
 * Teselas y consultas de capas externas (IGN, EFFIS) servidas desde nuestro dominio para que
 * Cloudflare las guarde. Lo usa el caso de uso serve-tiles, que antes decide qué teselas se
 * pueden pedir (domain/tiles.js): el proveedor descarga y guarda en disco todo lo que se le pide.
 * @typedef {object} TileProviderPort
 * @property {string[]} layers
 * @property {(layer: string) => string} cacheControl
 * @property {(layer: string, z: number, x: number, y: number) => Promise<Uint8Array | null>} tile
 * @property {(bbox: [number, number, number, number]) => Promise<object>} burntAreas
 */

/**
 * @typedef {object} ClockPort
 * @property {() => number} now
 *
 * @typedef {object} LoggerPort
 * @property {(msg: string) => void} info
 * @property {(msg: string) => void} warn
 * @property {(msg: string) => void} error
 */

/**
 * Métricas de funcionamiento, para la monitorización: sólo cuentas y tiempos agregados, nunca quién
 * pregunta (ni IPs ni rutas con lo que se ha pedido: `/api/stations/:code`, no el código).
 * @typedef {object} MetricsPort
 * @property {(r: { route: string, method: string, status: number, seconds: number }) => void} request
 *   Una petición HTTP atendida (o cortada por el cliente: status 499).
 * @property {(m: { method: string, tool?: string, era: 'moderna'|'antigua', result: string, seconds?: number }) => void} mcp
 *   Un mensaje al servidor MCP y cómo acabó (`ok`, `error_herramienta`, `ocupado`, `origen`…).
 * @property {(s: { source: string, ok: boolean, seconds: number }) => void} sourceRead  Una lectura de una fuente.
 * @property {(level: 'warn'|'error') => void} logged  Un aviso o un error en el registro.
 */

/** Comprueba en el arranque que un adaptador cumple el puerto. */
export function assertPort(name, impl, members) {
  const missing = members.filter((m) => impl?.[m] === undefined);
  if (missing.length) throw new TypeError(`${name} no implementa: ${missing.join(', ')}`);
  return impl;
}

export const PORT_MEMBERS = {
  DataSource: ['id', 'name', 'kind', 'interval', 'fetch'],
  StationCatalog: ['load', 'get', 'name', 'nearest', 'all'],
  NetworkCatalog: ['load', 'lines', 'sources'],
  RailNetwork: ['load', 'network'],
  SituationRepository: ['registerSource', 'saveResult', 'saveFailure', 'vehicles', 'events', 'metrics', 'health',
    'tracks', 'updateTracks', 'activeAlerts', 'updateActiveAlerts', 'addResolved', 'resolvedAlerts', 'setKpis', 'kpis',
    'pushKpiSample', 'kpiHistory'],
  History: ['append'],
  HistoryReader: ['read', 'days'],
  DayStore: ['load', 'save', 'days'],
  TrackStore: ['load', 'save'],
  PunctualityStore: ['load', 'save'],
  MonthStore: ['load', 'save', 'months'],
  EndedStore: ['load', 'save'],
  CardRenderer: ['available', 'render'],
  FollowStore: ['load', 'save'],
  Lease: ['claim', 'release'],
  ChatChannel: ['receive', 'send', 'answer', 'setCommands', 'setDescriptions'],
  TileProvider: ['layers', 'cacheControl', 'tile', 'burntAreas'],
  Clock: ['now'],
  Logger: ['info', 'warn', 'error'],
  Metrics: ['request', 'mcp', 'sourceRead', 'logged'],
};
