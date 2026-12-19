<p align="center"><img src="docs/img/logo-radar-espana.png" alt="Radar España" width="560"></p>

# Radar España

**[radarespaña.es](https://radarespaña.es)** (también [radarespana.es](https://radarespana.es)) · Mapa
de trenes, metros, tranvías y autobuses de España, cruzado con incidencias de tráfico, terremotos,
avisos meteorológicos, incendios, el estado de la red eléctrica y los avisos oficiales de protección
civil (planes de emergencia activados y cortes de luz). Los vehículos salen en su posición
en directo cuando el operador la publica y, si solo publica su horario, en una posición estimada
marcada como tal. Todo a partir de **datos públicos**: de sus 59 fuentes, 33 no piden nada, 25
necesitan la clave gratuita del Punto de Acceso Nacional (NAP) y 1 la de e·sios (Red Eléctrica).
Los asistentes de IA (Claude, ChatGPT, Cursor…) también pueden consultarlo, con su
[servidor MCP](#servidor-mcp).

Un motor de reglas vigila situaciones que merecen atención humana: trenes detenidos en
plena vía, varios trenes parados en la misma zona, saltos bruscos de retraso, desapariciones
masivas de trenes del mapa, terremotos, incendios o avisos naranja y rojo cerca de trenes en
circulación, alertas de catástrofes naranja o roja, caídas de la demanda eléctrica (peninsular y
de cada isla de Canarias, Ceuta y Melilla), cortes de luz y
planes de emergencia en alerta que publican protección civil y los 112, y fuentes de datos caídas.

> **Límites.** Los datos públicos llegan con decenas de segundos o minutos de retraso y no
> incluyen señalización, estado de la vía ni comunicaciones con el maquinista. Esta
> herramienta sirve para vigilar y dar contexto; **no** para tomar decisiones de seguridad
> operativa, que corresponden a Adif y a los operadores.

## Arranque

```bash
npm install
cp .env.example .env   # opcional
npm start              # http://127.0.0.1:8080
npm run dev            # se reinicia al cambiar el código
npm test               # todos los tests, sin red: dominio, casos de uso, adaptadores y web
node --test test/domain/rules.test.js   # un solo fichero
```

Requiere Node.js 22.9 o superior. Para los trazados de líneas y las posiciones estimadas por
horario hace falta `NAP_API_KEY` en `.env` (clave gratuita del Punto de Acceso Nacional): sin ella
se desactivan las 25 fuentes que la necesitan, y el registro lo avisa al arrancar. Los avisos de EMT
Madrid usan además, si están, `EMT_MADRID_CLIENT_ID` y `EMT_MADRID_PASSKEY`, de una aplicación gratuita
en [MobilityLabs](https://mobilitylabs.emtmadrid.es); sin ellas, o si EMT no las acepta, se leen sin
identificarse. El primer
arranque descarga los horarios GTFS en `data/` y tarda unos minutos; los siguientes los leen de ahí.
Para contar visitas en producción se pone `GOATCOUNTER_URL` (GoatCounter, sin cookies); sin ella
no se carga ningún contador y la página de privacidad lo indica. Con `ESIOS_TOKEN` (clave gratuita de
Red Eléctrica, que se pide desde la web de [e·sios](https://www.esios.ree.es/)) se vigila la demanda de cada
isla de Canarias, Ceuta y Melilla; sin ella esa fuente se desactiva. Su aviso legal sólo permite enlazar
la portada de sus webs.

## Ramas

| Rama | Para qué |
|---|---|
| `produccion` | Lo que ejecuta el VPS. Solo recibe fusiones desde `dev`. |
| `dev` | Integración: aquí se fusionan las mejoras, y el VPS las prueba juntas en un entorno de pruebas. |
| `feature/<nombre>`, `fix/<nombre>` | Una rama por mejora o por arreglo, creada desde `dev`. |

```bash
git switch dev && git pull
git switch -c feature/mi-mejora     # trabajar y hacer commits
git switch dev && git merge --no-ff feature/mi-mejora && git push
```

```mermaid
flowchart LR
  f["feature/…<br/>fix/…"] -->|"merge"| d["dev"]
  d -->|"push"| t["tests"]
  t --> p["pruebas<br/>en el VPS"]
  p -->|"aprobación"| prod["produccion"]
```

Cada push a `dev` arranca el pipeline de GitHub Actions: tests, pruebas en el VPS y, cuando están
en verde, una aprobación manual que hace el merge de `dev` en `produccion`. Además de los tests, la
integración continua comprueba la sintaxis del código de la web (`node --check`) y de los scripts de
despliegue (`bash -n`).

En producción corre con Docker en un VPS detrás de un túnel de Cloudflare. Cada cambio en `dev`
pasa antes por un entorno de pruebas en el mismo VPS, y producción sólo despliega lo que ya ha
superado allí la comprobación, con la misma imagen: ver [`docs/despliegue.md`](docs/despliegue.md).

## Monitorización

El servidor se vigila solo. `monitor.radarespaña.es` enseña cómo va todo y avisa por Telegram cuando
algo falla y cuando se resuelve. Es privado: sólo entra el administrador, con el código por correo de
Cloudflare Access.

```mermaid
flowchart LR
  web["web, API<br/>y MCP"] -->|"/metrics"| alloy["Alloy"]
  vps["VPS y<br/>registros"] --> alloy
  fuera["comprobar<br/>desde fuera"] --> alloy
  alloy --> prom[("métricas<br/>30 días")]
  alloy --> loki[("registros<br/>14 días")]
  prom --> graf["Grafana"]
  loki --> graf
  graf -->|"alertas"| tg(["Telegram"])
  admin(["administrador"]) -->|"Access"| graf
```

- **Lo que cuenta la web:** las peticiones por ruta, los mensajes del servidor MCP (método,
  herramienta y resultado), las lecturas de cada fuente, los avisos del registro y la memoria; y del
  bot de Telegram, cuánta gente lo usa y qué sigue, en conjunto. Nada de quién pregunta: las rutas van
  sin lo que se ha pedido, no hay IPs ni ningún número de chat.
- **Lo que mira además:** el VPS (CPU, memoria, disco y red), los registros de la web y de los
  despliegues (sin IPs ni claves) y, cada minuto y desde fuera, que respondan la web, la API, el MCP y
  la redirección de `radarespana.es`.
- **Seis paneles** (General, API y MCP, Fuentes, Servidor, Registros y Bot de Telegram) y **14 alertas**:
  - la web, la API o el MCP sin responder;
  - una fuente sin datos;
  - memoria, errores o tirones del servidor;
  - un despliegue fallido o un proceso matado por falta de memoria (con su nombre);
  - el disco o la RAM del VPS;
  - la propia monitorización sin datos.
- **Cerrada:**
  - nada escucha fuera del VPS, y el único camino desde Internet es el túnel, tras Access;
  - Grafana comprueba además la firma de Access en cada petición;
  - no manda datos de uso a nadie: sólo habla con Telegram y con Cloudflare.

#### Cómo se hizo

Grafana, Prometheus, Loki y Alloy, en contenedores sin root, con el disco de sólo lectura y un tope
de memoria cada uno. Probada cuatro veces en el VPS con copias temporales antes de instalarla, que es
donde salió lo que en local no se ve:

| Problema | Solución |
|---|---|
| Alloy no podía escribir en su carpeta | correr con su propio usuario, con el grupo justo para leer el diario del sistema |
| Grafana 13 perdía sus plugins de Prometheus y Loki con el disco de sólo lectura | sin su instalador automático, que además descargaba plugins de Internet |
| Leer Docker exige su socket, que controla todo el VPS | un proxy sin red que sólo deja hacer unas pocas consultas |
| Con dos paneles abiertos, Grafana pasó de su tope de memoria y el kernel lo mató | tope de 1 GB; la propia alerta avisó por Telegram |

El detalle, cómo se instala y lo medido están en
[`docs/despliegue.md`](docs/despliegue.md#monitorización).

## Arquitectura hexagonal

Quien llama entra por arriba; el núcleo no sabe nada de red ni de disco, y todo lo externo queda
abajo, detrás de un puerto:

```mermaid
flowchart TB
  nav(["navegador"])
  ia(["asistente<br/>de IA"])
  reloj(["reloj"])

  subgraph IN["entrada · adapters/inbound"]
    http["API HTTP"]
    mcp["servidor MCP"]
    sched["planificador"]
  end

  subgraph CORE["núcleo · application y domain"]
    uc["casos de uso"]
    dom["dominio<br/>reglas puras"]
    ports{{"puertos"}}
  end

  subgraph OUT["salida · adapters/outbound: implementan los puertos"]
    src["fuentes"]
    cat["estaciones<br/>y trazados"]
    per["estado e<br/>histórico"]
    til["teselas y<br/>geocodificador"]
  end

  ext[("datos públicos")]
  disk[("data/")]

  nav --> http
  ia --> mcp
  reloj --> sched
  http --> uc
  mcp --> uc
  sched --> uc
  uc --> dom
  uc --> ports
  ports -.-> src & cat & per & til
  src & cat & til --> ext
  per --> disk
```

| Capa | Carpeta | Qué hay |
|---|---|---|
| Entrada | `adapters/inbound/` | `http/http-server.js` (API, teselas y web), `http/metrics-server.js` (métricas para la monitorización, en un puerto interno), `mcp/mcp.js` (servidor MCP en `POST /mcp`) y `scheduler/polling-scheduler.js` (sondeo, alertas y catálogos) |
| Casos de uso | `application/use-cases/` | `ingest-source`, `detect-alerts`, `query-situation`, `serve-tiles`, `refresh-catalogs`, `lines-on-rail` y `keep-tracks` |
| Puertos | `application/ports.js` | los contratos que piden los casos de uso (tabla de abajo) |
| Dominio | `domain/` | `model`, `geo`, `tracking`, `kpis`, `tiles`, `schedule`, `estimated-position`, `route-ahead`, `rail-match`, `alerts/` (`rules`, `lifecycle`, `thresholds`), `emergencias`, `lugares` y `red-aislada` |
| Salida | `adapters/outbound/` | `sources/` (una por fuente), `stations/` (estaciones, Wikidata y Commons), `network/`, `gtfs/` y `nap/` (trazados y redes de Adif e IGN), `persistence/` (estado en memoria, histórico JSONL y copia del historial de posiciones), `tiles/` (teselas de IGN y EFFIS), `geo/` (CartoCiudad), `workers/` (hilos de CPU), `http/`, `logging/` y `metrics/` (formato de Prometheus) |

- **`server/domain/`**: modelo y reglas puras. Se prueba sin red (`test/domain`).
- **`server/application/`**: casos de uso y **puertos**, los contratos que necesitan del exterior.
- **`server/adapters/outbound/`**: implementaciones de esos puertos. Para cambiar la memoria
  por Redis o Postgres, o el JSONL por una base de datos, basta con escribir otro adaptador.
- **`server/adapters/outbound/workers/`**: hilos (`worker_threads`) para el trabajo de CPU de los
  adaptadores: leer los horarios GTFS, construir los trazados y analizar el XML de la DGT. Sólo
  calculan; las descargas y el estado siguen en el hilo principal. **Desactivados por defecto**:
  se activan con `WORKER_THREADS=2` en `.env` (arranque ~20 % más rápido, pero cada hilo carga sus
  propios horarios y el pico de memoria sube). Si un hilo falla, el trabajo se repite en el principal.
- **`server/adapters/inbound/`**: quien dispara los casos de uso (la API HTTP y el planificador).
  Sólo hablan con casos de uso; de los puertos de salida sólo usan el registro (`Logger`).
- **`server/main.js`**: raíz de composición; el único sitio donde se eligen las implementaciones.
  Al arrancar comprueba con `assertPort` que cada adaptador tiene todo lo que pide su puerto.

### Del dato al mapa

Cada fuente se lee a su ritmo y lo que llega se guarda en el estado; los catálogos (estaciones,
trazados y redes de vías) se recargan al arrancar y cada hora. La web sólo pregunta: no hay
conexiones abiertas con cada visita, y Cloudflare reparte las mismas respuestas a todas.

```mermaid
flowchart TB
  subgraph DIR["el directo · cada fuente a su ritmo"]
    F[("fuente pública")] -->|"sondeo"| I["ingest-source<br/>normaliza y<br/>descarta lo<br/>imposible"]
    I --> R[("estado")]
    R --> A["detect-alerts"]
    A -->|"alertas"| R
    A --> H[("histórico")]
  end
  subgraph CAT["los catálogos · al arrancar y cada hora"]
    G[("GTFS, Adif,<br/>IGN, Wikidata…")] --> RC["refresh-catalogs"]
    RC --> E["estaciones<br/>y trazados"]
    E --> L["lines-on-rail<br/>lo recto,<br/>por la vía"]
  end
  R --> Q["query-situation"]
  L --> Q
  Q -->|"/api/live…"| C["Cloudflare<br/>caché"]
  C --> N(["mapa"])
  Q -->|"POST /mcp<br/>sin caché"| IA(["asistente<br/>de IA"])
```

Los puertos están en `server/application/ports.js`:

| Puerto | Adaptador | Para qué |
|---|---|---|
| `DataSource` | `sources/*` (uno por fuente) | leer cada fuente: vehículos, incidencias o métricas |
| `StationCatalog` | `stations/renfe-station-catalog.js`, `stations/network-station-catalog.js` | estaciones de Renfe y de las demás redes |
| `NetworkCatalog` | `network/gtfs-network-catalog.js`, a través del caso de uso `lines-on-rail` | trazados de las líneas; los tramos que van en recta entre estaciones se rehacen por la vía |
| `RailNetwork` | `network/adif-rail-network.js`, `network/ign-rail-network.js` | red de Adif, para dibujar por la vía AVE, Larga y Media Distancia; red del IGN (también metro, tranvía y funicular), para rehacer por la vía los trazados en recta y los de Ouigo |
| `SituationRepository` | `persistence/in-memory-situation.js` | estado actual: último dato de cada fuente, recorridos, alertas, KPIs |
| `History` | `persistence/jsonl-history.js` | histórico de alertas y KPIs |
| `TrackStore` | `persistence/track-store.js` | copia del historial de posiciones en `data/`, para que la estela de cada tren no empiece de cero tras un reinicio o un despliegue |
| `TileProvider` | `tiles/wms-tiles.js` | teselas de IGN y EFFIS con copia en disco |
| `Metrics` | `metrics/prometheus-metrics.js` | cuentas y tiempos para la monitorización: peticiones por ruta, mensajes MCP, lecturas de cada fuente y avisos del registro. Sin datos de quién pregunta: las rutas van sin lo que se ha pedido (`/api/stations/:code`) |
| `Geocoder` | `geo/cartociudad-geocoder.js` | situar el municipio que cita un aviso del 112 (no traen coordenadas) y poner el municipio a los terremotos del EMSC en España. Lo usan esas fuentes, no los casos de uso: su contrato está en el propio adaptador |

`Clock` (la hora, para poder simularla en los tests) y `Logger` (el registro) también son puertos.

### Añadir una fuente

1. Crea `server/adapters/outbound/sources/mi-fuente.js` que devuelva un objeto con el puerto
   `DataSource`: `{ id, name, kind: 'vehicles'|'events'|'metrics', interval, fetch() }`.
   Si publica **GTFS-Realtime**, no hace falta código: reutiliza `createGtfsRtVehicleSource`.
2. Regístrala en `server/adapters/outbound/sources/index.js`.
3. Si necesita clave, declara `requires: ['MI_CLAVE']`. Se activará sola cuando la variable
   exista en `.env`.
4. Si la URL del dato no es una página para personas (un JSON, un .pb), añade `page` con la ficha
   pública del conjunto de datos: es lo que enlaza el panel de Fuentes.
5. Añade su fila de licencia y atribución en `public/legal.html`.

### Añadir una regla de alerta

Escribe una función pura `(ctx) => Alert[]` en `server/domain/alerts/rules.js`, añádela a
`RULES` y pruébala en `test/domain/rules.test.js`. Los umbrales están en `thresholds.js`.

## Fuentes integradas (todas verificadas)

Solo se usan fuentes con licencia de reutilización. Los endpoints internos de visores o apps
(el visor web de Renfe, la API del tranvía de Tenerife, la API de la app de Rodalies…) se descartaron
tras revisar sus avisos legales. Del tranvía de Tenerife solo se dibuja el trazado, que Metrotenerife
publica con licencia CC BY en el portal del Cabildo. La licencia y la atribución de cada fuente están
en `/legal`.

Todas son públicas. Las marcadas con 🔑 necesitan una clave gratuita: casi todas, la del NAP
(`NAP_API_KEY`); la de e·sios, la de Red Eléctrica (`ESIOS_TOKEN`). En total son 59 fuentes (34 de vehículos, 23 de incidencias y 2 de métricas):
33 sin clave, 25 con la del NAP y 1 con la de e·sios.

| Fuente | Qué aporta | Refresco |
|---|---|---|
| Renfe Cercanías/Rodalies (GTFS-RT `gtfsrt.renfe.com/vehicle_positions.json` + `trip_updates.json`) | posición, línea, retraso y estación; origen, destino, próxima parada y recorrido desde las paradas de cada viaje de su GTFS | 20 s |
| Renfe AV/LD/MD (GTFS-RT `vehicle_positions_LD.json` + `trip_updates_LD.json`) | posición y retraso; producto (AVE, Alvia…), origen y destino desde su GTFS | 20 s |
| Renfe GTFS-RT alerts + trip updates (`alerts.json`, `trip_updates.json`, `trip_updates_LD.json`) | avisos de servicio; trenes cancelados y paradas suprimidas de Cercanías/Rodalies y de AV/LD/MD, con su horario, el aviso que los explica y desde cuándo los ve el radar (las que deja de publicar, hasta medianoche); trenes de AV/LD/MD sin datos (según su horario circulan y Renfe no publica nada de ellos) | 2 min |
| Estaciones Renfe (lista oficial `estaciones.csv` + paradas de sus GTFS) | nombres y coordenadas de ~1.530 estaciones | 24 h |
| FGC (`dadesobertes.fgc.cat`, `posicionament-dels-trens`) | posición y si va en hora | 45 s |
| Rodalies de Catalunya (RSS «Estat del servei» de la Generalitat) | avisos por línea (p. ej. transporte por carretera) | 3 min |
| Metro Bilbao (GTFS-RT y GTFS, Open Data Euskadi) | posición; nombres de estación, origen, destino y recorrido desde su GTFS | 30 s |
| 🔑 Euskotren (GTFS del NAP + trip updates de Open Data Euskadi) | **posición estimada** con su **retraso real**; viajes cancelados y paradas suprimidas | 30 s |
| 🔑 Ouigo (GTFS del NAP) | **posición estimada** por horario, marcada como tal | 30 s |
| 🔑 Metros y tranvías sin GPS (GTFS del NAP) | **posición estimada** por horario en Barcelona (Metro, TRAM), Madrid (Metro Ligero), Valencia, Alicante, Sevilla, Málaga, Granada, Zaragoza y Murcia | 30 s |
| Autobuses de Euskadi (~25 operadores), EMT Málaga, EMT Fuenlabrada (GTFS-RT) | posición; capa oculta por defecto y fuera de las alertas | 60 s |
| 🔑 ALSA (GTFS del NAP) | **posición estimada** por horario de sus autobuses (nadie publica su tiempo real); capa de autobuses | 60 s |
| 🔑 AMB (GTFS del NAP + trip updates de `ambmobilitat.cat`) | autobús metropolitano de Barcelona: **posición estimada** con su **retraso real**; viajes cancelados y paradas suprimidas (por línea) | 60 s |
| Autobuses La Unión (GTFS-RT, NAP) y AUVASA Valladolid (GTFS-RT, CC BY 3.0 ES) | posición | 60 s |
| AUVASA y EMT Málaga, avisos de servicio (GTFS-RT alerts) | desvíos; las paradas que suprimen, como cancelación parcial de la línea con su aviso como motivo | 5 min |
| 🔑 83 horarios de autobús del NAP, en 9 grupos (`autobuses-nap.js`) | **posición estimada** de Avanza, Sagalés, Moventis, Grupo Ruiz, AISA, Vectalia, urbanos de ciudades, interurbanos autonómicos e insulares y otras empresas | 60 s |
| EMT Madrid (GTFS-RT, listado en el NAP; con las claves gratuitas de MobilityLabs si están) | avisos de servicio | 5 min |
| 🔑 GTFS de 16 redes en el NAP + líneas del tranvía de Tenerife (Cabildo de Tenerife) | trazados de Cercanías, metros, tranvías, FGC y Euskotren | 24 h |
| Adif, «Tramos en servicio» ([datos abiertos de Adif en ArcGIS](https://www.arcgis.com/home/item.html?id=4ec7c0fb3cab42b0b488d65e65eeb7aa)) | vías en servicio, para dibujar por la vía el recorrido de AVE, Larga y Media Distancia y lo que les queda | 30 días |
| IGN-CNIG, red ferroviaria de la IGR-RT (WFS INSPIRE de transportes `servicios.idee.es`, CC BY 4.0) | vías de toda España, también de metro, tranvía y funicular, para rehacer por la vía los trazados que van en recta entre estaciones y los que no se publican (Ouigo) | 30 días |
| DGT DATEX II v3.7 (`nap.dgt.es`) | ~1.000 incidencias de tráfico; las obras, con su fin previsto (salen del mapa al llegar) | 5 min |
| Servei Català de Trànsit (GML) | incidencias de carreteras catalanas | 5 min |
| Tráfico Euskadi (API Trafikoa) | incidencias de carreteras vascas | 5 min |
| AEMET avisos (RSS + CAP) | avisos amarillo, naranja y rojo **con polígono** | 10 min |
| NASA FIRMS (VIIRS NOAA-20, CSV público) | focos de calor por satélite (España, Portugal, Canarias) | 1 h |
| IGN sismología (servicio de visualización INSPIRE de geofísica, capa «Terremotos últimos 10 días», CC BY 4.0) | terremotos de magnitud 1,5 o más en España y alrededores, con la localización del IGN (la capa trae 10 días; se muestran los 2 últimos) | 3 min |
| EMSC-CSEM SeismicPortal (servicio FDSN, CC BY 4.0) | terremotos de magnitud 1,5 o más de los 2 últimos días alrededor de España que no localiza el IGN (sobre todo de Francia, Portugal y Marruecos); si el IGN publica el mismo, se queda el suyo | 5 min |
| GDACS (ONU / Comisión Europea) | alertas de catástrofes en la zona (verde, naranja, roja) | 15 min |
| Copernicus EFFIS (WMS, servido por `/tiles` con copia de 3 h) | capa de áreas quemadas en los últimos 30 días y su ficha | — |
| Red Eléctrica REData | demanda real frente a prevista | 5 min |
| 🔑 Red Eléctrica e·sios (`ESIOS_TOKEN`) | demanda real y programada de cada isla o grupo de islas de Canarias, Ceuta y Melilla | 5 min |
| Gobierno de Canarias (alertas del PLATECA, CC BY 4.0) | prealerta, alerta y emergencia por isla, incluidos los ceros energéticos | 5 min |
| Generalitat de Catalunya (planes de protección civil activados) | planes en prealerta, alerta o emergencia | 5 min |
| Junta de Andalucía (noticias de Emergencias 112, CC BY 4.0) | planes activados y cortes de luz en los pueblos que citan | 10 min |
| 112 Castilla-La Mancha (RSS de planes) | PLATECAM, METEOCAM… activados por provincia | 10 min |
| SOS Rioja 112 (RSS) | averías del suministro eléctrico por pueblo y cuándo vuelve la luz | 10 min |
| 112 Castilla y León (RSS de última hora) | cortes de luz por localidad | 3 min |
| Govern de les Illes Balears (RSS de la sala de prensa, CC BY) | alertas y emergencias por isla y su fin, cortes de luz | 15 min |
| Comunidad de Madrid (RSS «Últimas noticias», aviso legal del portal) | **en pausa**: su web no responde a nuestro servidor (ver *Pendiente y conocido*); sus planes con nombre (PLATERCAM…) y cortes de luz | 15 min |
| Región de Murcia (noticias de la CARM, datos abiertos) | planes de emergencia con nombre (PLATEMUR…) y cortes de luz de sus noticias | 15 min |
| Gobierno de Cantabria (RSS de notas de prensa, CC BY 3.0 ES) | planes de emergencia con nombre (PLATERCANT…) y cortes de luz; solo el día, sin hora | 15 min |
| Xunta de Galicia (RSS de notas de prensa: Emergencias y todas) | PLATERGA, alertas por nivel por provincia y cortes de luz | 10 min |
| Gobierno Vasco (RSS de noticias de Seguridad en Irekia, Open Data Euskadi, CC BY 4.0) | planes de emergencia con nombre (LABI, ITSASERTZA…) por territorio histórico y cortes de luz | 15 min |
| Ayuntamiento de Madrid (RSS de notas de prensa de su catálogo de datos abiertos, CC BY 4.0) | **en pausa**: su web no responde a nuestro servidor (ver *Pendiente y conocido*); planes de emergencia de la ciudad (PEMAM, plan de emergencias invernales…) y cortes de luz | 15 min |
| Principado de Asturias (lista de noticias del Gobierno, CC BY 4.0; sin RSS) | planes de emergencia con nombre (PLATERPA, INFOPA…) y cortes de luz; solo el día, sin hora | 15 min |
| CartoCiudad (IGN-CNIG, CC BY 4.0) | ubicación de los pueblos que citan esos avisos y municipio de los terremotos del EMSC en España (los del IGN ya traen su sitio) | al leerlos |

El mapa base es de OpenFreeMap (datos de OpenStreetMap), sin clave.

Las posiciones estimadas (`estimated: true`) se dibujan como un anillo hueco y **no cuentan para
las alertas ni para los KPIs**.

### Emergencias y cortes de luz: qué hay de cada comunidad

Para ser transparentes con lo que se ve y con lo que **no** se ve. Revisado el 2-11-2026 y otra vez el
11-11-2026, buscando canales nuevos para las comunidades que faltaban: de cada
fuente se leyó su licencia o aviso legal y su robots.txt. Solo se usan las que permiten reutilizar sus
datos. Ninguna sustituye a los avisos oficiales: ante una emergencia, llama al **112**.

**En toda España**
- Avisos meteorológicos de AEMET (amarillo, naranja y rojo, con su zona), terremotos del IGN desde
  magnitud 1,5 (y del EMSC los que no localiza el IGN), focos de calor de la NASA, áreas quemadas de Copernicus y alertas de catástrofes de GDACS.
- Apagón general de la península: alerta si la demanda eléctrica de Red Eléctrica (REData) cae muy
  por debajo de la prevista, como el 28-4-2025. Un corte local o de una comunidad no se nota ahí.
- Lo que **no publica nadie** como datos abiertos:
  - **Cortes de luz por calle o por barrio.** Solo los conocen las distribuidoras eléctricas
    (e-distribución, i-DE, UFD, E-Redes, Viesgo…). Ninguna los publica con licencia de
    reutilización, y e-distribución lo prohíbe expresamente.
  - **Avisos de Protección Civil del Estado y de ES-Alert.** No tienen ningún canal (RSS ni API) que
    se pueda leer.

**Por comunidad.** «Avisos oficiales» son los planes de protección civil activados y los cortes de
luz que publica cada administración. «Apagón total» es la alerta automática con la demanda de cada
sistema eléctrico aislado (e·sios, Red Eléctrica): llega a los pocos minutos, antes que el aviso
oficial.

| Comunidad | Avisos oficiales | Apagón total automático | Fuente o motivo |
|---|---|---|---|
| Andalucía | ✅ Planes activados y cortes de luz en los pueblos que citan | Solo el general de la península | Noticias de Emergencias 112 de la Junta (CC BY 4.0) |
| Aragón | ❌ | Solo el general de la península | Licencia contradictoria (el pie de la web dice CC BY 4.0 y el aviso legal, «uso personal», sin fines comerciales ni modificación) y ningún conjunto de emergencias. El RSS de Aragón Hoy prohíbe el uso comercial y lleva parado desde abril de 2026; su portal de datos abiertos no tiene avisos |
| Asturias | ✅ Planes con nombre (PLATERPA, INFOPA…) y cortes de luz de las noticias del Gobierno | Solo el general de la península | Lista de noticias de actualidad.asturias.es (CC BY 4.0, también con fines comerciales). No tiene RSS: se lee la lista. Solo da el día, sin hora: una nota cuenta desde el mediodía. Sin ubicación: los planes van al centro del Principado. El 112 (SEPA) no tiene canal ni condiciones de reutilización |
| Illes Balears | ✅ Alertas y emergencias por isla, su fin y cortes de luz | ❌ | Sala de prensa del Govern, en catalán (CC BY, conjunto de su catálogo de datos abiertos). Su robots.txt prohíbe esa ruta, en contra de su propio catálogo: se usa la URL exacta que publica el catálogo cada 15 minutos y se pide confirmación al Govern; si no lo aceptan, se retira. Red Eléctrica no publica en tiempo real la demanda real de Baleares, solo la programada |
| Canarias | ✅ Declaraciones del PLATECA por isla (prealerta, alerta, emergencia y su fin), ceros energéticos incluidos | ✅ Cada isla o grupo de islas | Gobierno de Canarias (CC BY 4.0) y e·sios |
| Cantabria | ✅ Planes con nombre (PLATERCANT, INFOCANT…) y cortes de luz de las notas de prensa del Gobierno | Solo el general de la península | RSS de notas de prensa de www.cantabria.es (CC BY 3.0 ES). Solo da el día, sin hora: una nota cuenta desde el mediodía. El RSS del 112 publica poco y va con semanas de retraso |
| Castilla-La Mancha | ✅ Planes activados por provincia (PLATECAM, METEOCAM…) | Solo el general de la península | RSS del 112 Castilla-La Mancha (aviso legal: reutilización citando la fuente) |
| Castilla y León | ✅ Cortes de luz por localidad | Solo el general de la península | RSS «Última hora» del 112 (condiciones de reutilización de la Junta) |
| Cataluña | ✅ Planes activados (fase y comunicado del CECAT), sin comarcas | Solo el general de la península | Conjunto «Plans de protecció civil activats» (Llicència oberta de Catalunya) |
| Comunitat Valenciana | ❌ | Solo el general de la península | No hay ningún canal: el 112 no tiene RSS conocido, la app usa una API interna, el catálogo de dades obertes no tiene avisos y la sala de prensa (comunica.gva.es) solo ofrece suscribirse por correo, sin RSS ni aviso legal de reutilización (comprobado el 11-11-2026). Se le pide un canal (ver *Posibles mejoras*) |
| Extremadura | ❌ | Solo el general de la península | Publica en su web las activaciones de sus planes (INFOEX, INUNCAEX…), pero su aviso legal prohíbe reproducir los contenidos sin autorización expresa, no tiene RSS y su catálogo de datos abiertos no tiene avisos |
| Galicia | ✅ PLATERGA y alertas por nivel por provincia, y cortes de luz, de las notas de prensa de la Xunta | Solo el general de la península | RSS de notas de prensa de la Xunta (aviso legal del portal: reutilización citando la fuente). Solo cuentan los grandes sucesos. El 112 (AXEGA) exige autorización por escrito y no se usa |
| Madrid | ✅ Solo la ciudad: planes del Ayuntamiento (PEMAM, plan de emergencias invernales…) y cortes de luz. ⏸ Los de la Comunidad, en pausa: su web rechaza lo que le pide nuestro servidor (desde otras redes funciona). Se le pide acceso | Solo el general de la península | Notas de prensa del Ayuntamiento (conjunto de su catálogo de datos abiertos, CC BY 4.0). Su robots.txt prohíbe la ruta del RSS, en contra de su propio catálogo: se usa la URL que publica el catálogo cada 15 minutos y se pide confirmación al Ayuntamiento; si no lo aceptan, se retira. De la Comunidad, RSS «Últimas noticias» de comunidad.madrid (aviso legal: sin alterar, con la fuente y la fecha de extracción); no hay otro canal suyo: su portal de datos abiertos no admite programas y la ASEM 112 no publica nada. Solo cuentan los grandes sucesos |
| Región de Murcia | ✅ Planes con nombre (PLATEMUR, INUNMUR…) y cortes de luz de las noticias de la CARM | Solo el general de la península | Conjunto «Noticias de la CARM en los últimos 7 días» de datos abiertos. Sin ubicación: los planes van al centro de la región. La web del 112 y carm.es bloquean los programas automáticos, así que no se usan |
| Navarra | ❌ | Solo el general de la península | Su ley permite reutilizar sin autorización (Ley Foral 5/2018, art. 16.4), pero no hay ningún canal: ni RSS ni conjunto de datos abiertos de SOS Navarra o de protección civil, y el aviso legal de navarra.es no da licencia |
| País Vasco | ✅ Planes con nombre (LABI, ITSASERTZA…) por territorio histórico y cortes de luz de las noticias de Seguridad | Solo el general de la península | RSS del Departamento de Seguridad en Irekia (conjunto de Open Data Euskadi, CC BY 4.0). Solo cuentan los grandes sucesos; SOS Deiak 112 no publica sus avisos en abierto |
| La Rioja | ✅ Cortes de luz por pueblo y cuándo vuelve la luz | Solo el general de la península | RSS de SOS Rioja 112 (aviso legal: reproducción citando la fuente) |
| Ceuta | ❌ | ✅ | Su aviso legal prohíbe la reproducción sin autorización; demanda de e·sios |
| Melilla | ❌ | ✅ | Su web no tiene RSS ni condiciones de reutilización; su portal de datos abiertos (CC BY 4.0) solo tiene informes anuales del 112. Demanda de e·sios |

«Por ahora» quiere decir que la fuente se puede usar, pero aporta poco. Las que no se pueden usar se
pueden pedir: ver *Posibles mejoras*.

**Cómo se muestran**
- **Texto:** el de cada administración, sin alterar, con su atribución y su fecha de publicación.
- **Ubicación:** los avisos no traen coordenadas, así que se sitúan en el centro de la isla, el
  pueblo (con CartoCiudad, del IGN), la provincia o la comunidad que nombran. La ficha dice cuál.
- **Cuándo dejan de verse:** cuando la administración publica su fin («finaliza», «restablecido»…). Si
  no lo publica, a los 4 días los planes y al día siguiente los cortes de luz del 112.
- **Alertas:** dan alerta los cortes de luz y los planes en alerta o emergencia. A igual gravedad, los
  cortes de luz salen primero.

### Qué recorrido se ve de cada tren

Al pulsar un tren, el mapa dibuja dos líneas: la **discontinua**, por donde ha pasado en los últimos
45 minutos, y la **continua**, lo que le queda hasta su destino. No todas las redes las tienen
completas: depende de lo que publica cada operador, y donde no hay datos públicos no se inventan.

| Red | Recorrido reciente (discontinua) | Lo que le queda (continua) |
|---|---|---|
| Cercanías / Rodalies de Renfe | sus posiciones, por el trazado de su línea | por el trazado de su viaje, pasando por las paradas que le quedan; si ese trazado no llega a su destino, lo que falta, por la vía (tramos de Adif) |
| AVE, Larga y Media Distancia | sus posiciones, por la vía (tramos de Adif) | por la vía hasta su destino, pasando por las paradas de su horario |
| FGC | sus posiciones, por el trazado de su línea | por el trazado de su línea |
| Metro Bilbao | sus posiciones tal y como llegan: Open Data Euskadi pide no alterar el contenido | por el trazado de su viaje |
| Euskotren, metros y tranvías con posición estimada | la posición estimada, por su trazado (por la vía donde el del operador va en recta) | por su trazado, según su horario |
| Ouigo | la posición estimada, por la vía entre sus estaciones (red del IGN) | por la vía hasta su destino, según su horario |
| Autobuses con GPS de AUVASA, EMT Málaga y EMT Fuenlabrada | sus posiciones, por el trazado del viaje que dice su tiempo real (el de su horario) | por el trazado de su viaje |
| Autobuses de Euskadi (Bizkaibus, Dbus, Tuvisa, Alavabus…) | sus posiciones tal y como llegan: Open Data Euskadi pide no alterar el contenido | por el trazado de su viaje, el que publica su operador |
| Autobuses con posición estimada | la posición estimada, por el trazado de su horario o, si no lo trae (ALSA y otros), por carretera entre parada y parada (CartoCiudad, aproximada) | igual, hasta su última parada |

Hay operadores que publican el trazado de sus líneas casi solo con las estaciones (Metrovalencia,
Metro de Sevilla, TRAM d'Alacant, partes de FGC, Euskotren y Cercanías) y otros que no lo publican
(Ouigo). Ahí, las líneas del mapa y los vehículos con posición estimada van por la vía de la red
ferroviaria del IGN, que también tiene metro, tranvía y funicular. Solo se rehacen los tramos que se
salen de la vía; lo demás queda como lo publica cada operador. Si el trazado de un viaje no pasa por
sus paradas, el vehículo va por la vía entre ellas.

Lo que no se puede dibujar por falta de datos públicos:

- **Iryo y los trenes de mercancías** no publican nada: no salen en el mapa.
- **Adif** no publica las circulaciones ni el estado de la red (ver «Pendiente y conocido»).
- **Trenes que no están en el horario publicado** (servicios especiales, números que Renfe no
  incluye): sin paradas no se sabe lo que les queda.
- **AVE internacionales mientras van por Francia**: la red de Adif solo cubre España.
- **Vías que la red del IGN aún no tiene** (la ampliación del tranvía de Sevilla, la variante de
  Durango de Euskotren) **y las de Francia** (Euskotren hasta Hendaia): ahí se queda el trazado del
  operador, aunque vaya en recta.
- **Cercanías cuyo trazado publicado no coincide con su viaje** (algún C5 de Sevilla, Rodalies a
  Reus, Bilbao la Concordia–Karrantza): el trazado que publica Renfe no pasa por el tren o por sus
  paradas, y el dibujo se corta donde se aparta en vez de ir por donde no pasa el tren.
- **Metro Bilbao** no publica la línea de cada tren, solo «MB».
- **Autobuses por carretera** (los que su horario no trae trazado): el cálculo de rutas de CartoCiudad no tiene
  en cuenta el sentido de las calles, así que en una ciudad puede ir por una de sentido contrario. Mientras no
  se sepan todos los tramos de su viaje, el autobús se queda en la última parada por la que ha pasado.
- **Trenes sin moverse**: si el tren está parado o el operador repite la misma posición, no hay
  recorrido reciente que dibujar. Renfe repite a veces la misma posición durante mucho rato: la
  mañana del 2-nov, 85 de 421 viajes de Cercanías pasaron más de 30 minutos con la misma.

## API

| Ruta | Devuelve |
|---|---|
| `GET /api/live` | lo que consulta la web cada 15 s: posiciones (sin autobuses), recuentos, alertas e indicadores |
| `GET /api/live/events`, `/api/live/buses` | incidencias y autobuses, para la web (cada 60 y 20 s) |
| `GET /api/snapshot` | todo el estado actual |
| `GET /api/vehicles?mode=av&source=renfe-ld&minDelay=15` | vehículos filtrados |
| `GET /api/events?category=carretera` | incidencias (`ferroviario`, `carretera`, `meteo`, `incendio`, `sismo`, `catastrofe`, `emergencia`: avisos oficiales, planes y cortes de luz) |
| `GET /api/alerts` | alertas activas y resueltas |
| `GET /api/tracks/:id` | recorrido de un vehículo en los últimos 45 min |
| `GET /api/ahead/:id` | lo que le queda a un vehículo hasta su destino (posiciones estimadas, Cercanías y AVE, Larga y Media Distancia; el de FGC y Metro Bilbao lo dibuja el mapa con el trazado de su línea o de su viaje) |
| `GET /api/stops/:id` | paradas del viaje de un vehículo, del origen al destino, con su hora si se sabe y las que ya ha pasado |
| `GET /api/stations/:código` | ficha de una estación (trenes, avisos, líneas, conexiones, datos y foto) |
| `GET /api/lines` | trazados de las líneas (GeoJSON) |
| `GET /api/trails?min=15` | estela de cada tren en los últimos 15, 30 o 45 minutos (GeoJSON) |
| `GET /api/health`, `/api/kpis`, `/api/metrics`, `/api/stations` | salud de fuentes (con su licencia, su fecha de actualización y hasta cuándo vale su horario), KPIs, métricas y estaciones |
| `GET /api/burnt-areas?bbox=…` | ficha de las áreas quemadas (EFFIS) bajo un punto del mapa |
| `GET /tiles/<capa>/<z>/<x>/<y>.png` | teselas de la red ferroviaria (IGN) y de las áreas quemadas (EFFIS) |
| `GET /api/about` | titular y contacto para el aviso legal |
| `GET /api/modes` | los tipos de vehículo que conoce el radar y cómo se llama cada uno |
| `GET /api/live/siguiendo?clave=…` | cómo va ahora un servicio, una línea o una estación que se sigue: sus vehículos, su retraso y sus incidencias |
| `GET /api/puntualidad/:clave` | puntualidad de los últimos días de un servicio o de una línea |
| `GET /api/dia`, `/api/dia/AAAA-MM-DD` | «El día en cifras» de hoy o de un día pasado |
| `GET /api/lines/sources` | de dónde sale el trazado de cada red: atribución y fecha de actualización |
| `GET /incidencia/:id`, `/estacion/:código`, `/vehiculo/:id` | el enlace para compartir algo: el mapa, que lo abre al cargar, con su título, su descripción y su tarjeta en la cabecera (fuera de los buscadores); `?lang=en`, en inglés |
| `GET /api/tarjeta/:tipo/:id.png?v=…` | la tarjeta de ese enlace (PNG de 1200×630) que enseñan WhatsApp, Telegram o X: qué pasa, dónde, las horas de su fuente y su atribución |
| `GET /api/compartido/:tipo/:id` | si lo de un enlace sigue en el directo y, si no, lo último que se supo de esa incidencia (se guarda tres días) |
| `POST /mcp` | servidor MCP para asistentes de IA (ver [Servidor MCP](#servidor-mcp)) |

Las alertas y los KPIs por minuto se guardan en `data/history/*.jsonl` para analizarlos
después (con jq, DuckDB o pandas).

### Servidor MCP

`POST /mcp` es un servidor [MCP](https://modelcontextprotocol.io) (Model Context Protocol): un
asistente de IA (Claude, ChatGPT, Cursor…) se conecta con la dirección `https://radarespaña.es/mcp`
(si no admite la ñ, `https://radarespana.es/mcp` o `https://xn--radarespaa-19a.es/mcp`) y consulta el
directo con herramientas de sólo lectura. Sin la ñ y con `www.` redirigen con un 308, que conserva el POST.
HTTP «streamable» sin sesiones ni SSE: cada POST es un mensaje JSON-RPC completo
(`server/adapters/inbound/mcp/mcp.js`).

**In English:** a read-only MCP server with live data on Spain's trains, metro, trams and buses, and on
incidents (traffic, weather, wildfires, earthquakes, emergencies). Connect any AI assistant to
`https://radarespana.es/mcp`. Tools, descriptions and data are in Spanish, and the assistant is told to
answer in the user's language. Source texts (operator and agency notices) are kept as published, as
their licences require.

Habla la versión **2026-07-28** del protocolo (sin saludo inicial: cada petición lleva su versión en
`params._meta`, y `server/discover` dice qué entiende el servidor) y, para los clientes que aún no la
usan, la 2025-11-25, la 2025-06-18 y la 2025-03-26 (con `initialize`).

| Herramienta | Qué devuelve |
|---|---|
| `buscar_trenes` | vehículos por texto (número, línea, estación, ciudad, operador), tipo y retraso mínimo |
| `buscar_estaciones` | estaciones por nombre, población o provincia, con su código |
| `estacion` | ficha de una estación: trenes parados, los que van hacia ella y avisos de Renfe |
| `incidencias` | incidencias por categoría, texto y gravedad (las obras en carretera, sólo si se piden) |
| `alertas` | alertas activas |
| `resumen` | vehículos por tipo, retrasos, alertas, fuentes funcionando y demanda eléctrica |
| `estado_fuentes` | estado, licencia y atribución de cada fuente |

Cada resultado lleva la atribución de las fuentes de lo que devuelve (`sources`), la hora de los datos,
la fecha en que cada operador actualizó su horario (`datasetUpdated`, la que piden citar el NAP, TMB o
FGV) y el aviso de que la web no es oficial. Un argumento que no cumple el esquema se devuelve como
error de la herramienta, explicado, para que el asistente lo corrija.

Los POST no los guarda Cloudflare, así que cada herramienta guarda su respuesta unos segundos según sus
argumentos (5 s los vehículos, las alertas y el resumen; 15 s las incidencias y las fuentes; 10 s una
estación; 10 min la búsqueda de estaciones), las búsquedas recorren una foto del directo con sus textos
ya preparados que se rehace como mucho cada 5 s (pedir los 7.500 vehículos en cada búsqueda costaba
unos 40 ms en el servidor), y sólo lo que hay que calcular gasta presupuesto: 1 por segundo y ráfagas de 10 por
cliente, y 5 por segundo y ráfagas de 30 entre todos (429 al pasarse). Además, como pide el protocolo,
una cabecera `Origin` de otra web recibe 403, y en la 2026-07-28 las cabeceras `MCP-Protocol-Version`,
`Mcp-Method` y `Mcp-Name` tienen que coincidir con el cuerpo (400 si no).

```bash
curl -s https://xn--radarespaa-19a.es/mcp -H 'Content-Type: application/json' \
  -H 'MCP-Protocol-Version: 2026-07-28' -H 'Mcp-Method: tools/call' -H 'Mcp-Name: buscar_trenes' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"buscar_trenes","arguments":{"text":"AVE Valencia"},
       "_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}'
```

#### Cómo se construyó

Lo propuso y programó Edgar Milá ([DemboNauta](https://github.com/DemboNauta)) en la
[PR #1](https://github.com/FlorinTodor/radar-es/pull/1), la primera contribución de fuera del
proyecto. Se revisó línea a línea, se juntó con `dev` y se mejoró en una rama aparte; con su cesión de
derechos por escrito en la propia PR, se fusionó el 4 de noviembre de 2026. Sus commits van tal cual,
con su nombre.

```mermaid
flowchart LR
  pr["PR 1<br/>de Edgar"] --> rev["revisión<br/>línea a línea"]
  rev --> fm["feature/mcp<br/>junto con dev<br/>y mejorado"]
  fm --> t["pruebas:<br/>local, GitHub<br/>y VPS"]
  t --> ces["cesión de<br/>derechos<br/>en la PR"]
  ces -->|"merge"| d["dev"]
```

**El diseño.** Es un adaptador de entrada más, al lado de la API HTTP, que sólo habla con el caso de
uso de consulta: no añade puertos, fuentes ni dependencias. El protocolo (JSON-RPC 2.0 por HTTP, sin
sesiones ni SSE) cabe en un fichero, y la ficha de una estación sale de la misma función que usa el
mapa, así que el asistente y la web cuentan los mismos trenes.

```mermaid
flowchart LR
  ia(["asistente<br/>de IA"]) -->|"POST /mcp"| cf["Cloudflare<br/>no guarda<br/>los POST"]
  cf --> http["http-server.js<br/>comprobaciones<br/>y presupuesto"]
  http --> mcp["mcp/mcp.js<br/>protocolo,<br/>herramientas<br/>y caché"]
  mcp --> q["query-situation"]
  mcp -.-> sb["ficha de<br/>estación<br/>del mapa"]
  q --> r[("estado")]
```

**Qué pasa con cada mensaje.** Las comprobaciones van en este orden y la primera que falla decide la
respuesta; una notificación, que no lleva respuesta, recibe 202 vacío.

```mermaid
flowchart TB
  a["POST /mcp"] --> b("¿Origin<br/>permitido?")
  b -->|"no"| e403["403"]
  b -->|"sí"| c("¿versión<br/>conocida?")
  c -->|"no"| e400a["400<br/>-32022"]
  c -->|"sí"| d("¿JSON de<br/>64 KB o<br/>menos?")
  d -->|"no"| e41x["415, 413<br/>o 400"]
  d -->|"sí"| f("¿cabeceras<br/>= cuerpo?")
  f -->|"no"| e400b["400<br/>-32020"]
  f -->|"sí"| g("¿ya<br/>guardada?")
  g -->|"sí"| ok["200"]
  g -->|"no"| h("¿queda<br/>presupuesto?")
  h -->|"no"| e429["429"]
  h -->|"sí"| i["busca en<br/>la foto del<br/>directo"]
  i --> ok
```

1. **Origin**: vale el de esta web, el de un navegador en local o ninguno; el de otra web recibe 403.
2. **Versión**: la de la cabecera `MCP-Protocol-Version`, si la lleva. Una que no se conoce recibe 400
   con el error -32022 y la lista de las que sí.
3. **El mensaje**: tiene que ser `application/json` (si no, 415), de 64 KB como mucho (si no, 413,
   sin leer el resto) y un JSON válido (si no, 400).
4. **Cabeceras** (sólo en la 2026-07-28): `MCP-Protocol-Version`, `Mcp-Method` y `Mcp-Name` dicen lo
   mismo que el cuerpo; si no, 400 con el error -32020.
5. **Caché**: si la misma pregunta se respondió hace unos segundos, se devuelve esa respuesta sin
   calcular nada.
6. **Presupuesto**: el del cliente y el de todos; sin él, 429.
7. **La herramienta** busca en la foto del directo y responde con las fuentes que hay que citar.

**Dos generaciones del protocolo a la vez.** Cada mensaje dice cuál habla:

```mermaid
flowchart LR
  m["mensaje"] --> v("¿versión en<br/>params._meta?")
  v -->|"sí"| moderno["moderno<br/>2026-07-28"]
  v -->|"no"| antiguo["antiguo<br/>con initialize"]
```

| | Moderno (2026-07-28) | Antiguo (2025-11-25, 2025-06-18 y 2025-03-26) |
|---|---|---|
| Cómo empieza | sin saludo: cada petición lleva su versión en `params._meta` | `initialize`, que elige una de las tres versiones |
| Qué entiende el servidor | `server/discover` lo dice | lo dice la respuesta a `initialize` |
| Cada resultado lleva | `resultType` y la identidad del servidor | lo de siempre |
| Un método que no existe | 404 | 200 con el error en el cuerpo |

**Qué se cambió en la revisión y por qué:**

| Cambio | Por qué |
|---|---|
| Las búsquedas recorren una foto del directo, rehecha como mucho cada 5 s, con los textos ya preparados | Cada búsqueda copiaba los 7.500 vehículos y les quitaba tildes y mayúsculas en el hilo que atiende el mapa. En el VPS, 349 ms por búsqueda; ahora 42 ms en una medida que rehace la foto cada 5 búsquedas (en producción, como mucho una vez cada 5 s) |
| La ficha de una estación sólo mira lo que hay a menos de 80 km | Lo que está más lejos no puede ir hacia ella |
| Presupuesto por cliente, además del de todos | Con uno solo, una persona podía dejar sin servicio a las demás |
| Versión 2026-07-28 del protocolo, además de las anteriores | Es la vigente; sin ella, los clientes nuevos no se habrían podido conectar |
| Una cabecera `Origin` de otra web recibe 403 | Lo exige el protocolo |
| Un cuerpo de más de 64 KB se corta en cuanto pasa del tope | Antes se leía entero para tirarlo |
| `www.` con un POST redirige con 308, y la dirección sin ñ también (regla de Cloudflare, desde el 4-11-2026) | Con 301 el cliente repetía la petición como GET y fallaba: Claude no llegaba a conectar por `radarespana.es/mcp` |
| La atribución lleva la fecha en que cada operador actualizó su horario | Es la que piden citar el NAP, TMB o FGV, no la de la descarga |
| Un argumento que no cumple el esquema es un error de la herramienta, explicado | Así el asistente lo lee y se corrige solo |
| Anotaciones completas, caché con tope de memoria, descripciones recortadas marcadas e instrucciones para tratar el texto de los avisos como datos | Buenas prácticas del protocolo y defensa ante textos que traigan instrucciones |

**Pruebas.** `test/adapters/mcp.test.js` pasó de 17 a 28 pruebas: las dos generaciones del
protocolo, las cabeceras, `Origin`, los presupuestos, la redirección, la foto del directo y la
atribución. Con ellas, las 550 pruebas del proyecto pasaron tres veces en local y tres en el VPS.

## Pendiente y conocido

- **Adif (estado de la red, incidencias, circulaciones)**: su web responde 403 a cualquier
  cliente automatizado y no publica nada en el NAP. No se esquiva el bloqueo; se pide acceso
  formalmente.
- **Iryo**: no publica ningún dato en el NAP. **Ouigo**: solo publica el horario.
  - Los borradores de las solicitudes formales están en [`docs/solicitudes/`](docs/solicitudes/).
  - La web muestra al entrar un aviso sobre estos huecos (`#notice` en `public/index.html`). Si
    cambias el texto, sube `NOTICE_VERSION` en `public/js/app.js` para que vuelva a salir a todos.
- **TMB y EMT Madrid**: ya salen el metro y los autobuses de TMB (estimados por su horario del NAP)
  y los avisos de EMT Madrid. Sin integrar: el tiempo real de TMB, cuya API pide clave gratuita, y las
  posiciones de los autobuses de EMT Madrid: el NAP no las publica y su horario va por frecuencias
  (estimarlas con él da cifras irreales). Su API sí las da, con nuestra aplicación de MobilityLabs,
  cuando EMT la apruebe (está pendiente de moderación).
- **Comunidad de Madrid (avisos de emergencia)**: su web responde con un error (404) a todo lo que el
  radar le pide desde nuestro servidor, también a la portada, aunque desde otras redes funciona. No se
  esquiva el bloqueo: la fuente está en pausa y se pide acceso ([`docs/solicitudes/`](docs/solicitudes/)).
  No hay otro canal suyo.
- **Ayuntamiento de Madrid (avisos de emergencia)**: desde el 18-11-2026 su web responde «Access Denied»
  (403) a todo lo que no sea un navegador, desde cualquier red y también a la portada, y su catálogo de
  datos abiertos no da otra dirección para sus notas de prensa. Tampoco se esquiva: la fuente está en
  pausa y se pide acceso ([`docs/solicitudes/`](docs/solicitudes/)). Mientras tanto, de Madrid no salen
  planes de emergencia ni cortes de luz oficiales.
- **Retraso de Euskotren**: su tiempo real solo da el retraso de una parte de sus trenes (12 de 317 el
  4-12-2026); de los demás da la hora del horario, que no es una medida. Esos trenes salen donde dice su
  horario, sin retraso, y no cuentan para la puntualidad. Hasta el 4-12-2026 se contaban como puntuales,
  así que lo guardado de la puntualidad de Euskotren se borró ese día y sus líneas empiezan de cero.
- **Puntualidad de AMB**: sus líneas salen con muchas lecturas de 5 minutos o más de retraso, porque así
  lo dice su tiempo real comparado con su horario del NAP; no se ha podido contrastar con otra fuente.
- **Metro de Madrid**: solo publica tiempos de llegada, y su horario del NAP caducó en mayo de 2026;
  sin un horario vigente no se pueden estimar sus posiciones. Metro Ligero, Metrovalencia, Granada
  y Zaragoza ya salen con posición estimada.
- **Otros horarios caducados en el NAP** (revisado el 11-11-2026): TUS Santander, los urbanos de Burgos,
  Badajoz (Tubasa) y Terrassa, Samar, los autobuses de la Junta de Extremadura y Metrotenerife. No se
  pueden usar hasta que publiquen otro. Los de Metro de Málaga y del interurbano de la Comunitat
  Valenciana vencen el 19 y el 25 de noviembre: si no llega uno nuevo, sus vehículos dejarán de salir.
- **FGC, AMB y EMSC (robots.txt)**: sus robots.txt, pensados para los buscadores que rastrean la web,
  excluyen las rutas donde publican sus datos abiertos: la API de posiciones de FGC y sus GTFS-RT, la
  carpeta de tiempo real de AMB y las consultas del servicio de terremotos del EMSC. Radar España no
  rastrea: lee unas pocas direcciones fijas, documentadas para que las usen programas, con su licencia.
  Aun así, se les avisa por correo; si no lo aceptan, se retiran.
- **Tiempo real que la normativa europea ya exige**: el Reglamento Delegado (UE) 2024/490 (art. 5.3)
  obliga a publicar en el Punto de Acceso Nacional los desvíos, retrasos, cancelaciones y horas
  estimadas, y el estado de andenes y ascensores. Plazos:
  - servicios de la red transeuropea global (RTE-T): desde el 1-12-2025;
  - resto de la red: antes del 1-12-2028.

  ALSA, Iryo, Ouigo, Adif y el Consorcio de Transportes de Madrid no publican nada de eso en abierto;
  ALSA, solo su horario. Hay que pedirlo al Ministerio y a cada uno.
- El catálogo de fuentes de Cowork está en `Radar ES · Catálogo de fuentes públicas — Resumen.md`.
- SEO (páginas, sitemap, datos estructurados y lo que hay que hacer en Search Console): [`docs/seo.md`](docs/seo.md).

## Mejoras realizadas

Lo que ya está en marcha en [radarespaña.es](https://radarespaña.es), por temas.

**Datos en el mapa**
- Trenes en tiempo real: Cercanías y Rodalies, Alta Velocidad, Larga y Media Distancia, FGC,
  Euskotren y Metro Bilbao, con su retraso.
- Posiciones estimadas a partir del horario donde no hay GPS (Ouigo, ALSA y una docena de redes de
  metro y tranvía), con el retraso real cuando el operador lo publica. Se dibujan con la placa hueca.
- Autobuses de varias ciudades y operadores.
- Autobuses por su calle y su carretera:
  - los que van con GPS y dicen qué viaje hacen (AUVASA, EMT Málaga, EMT Fuenlabrada y los de Euskadi):
    su recorrido y lo que les queda, por el trazado de ese viaje en su horario (en Euskadi, el recorrido
    tal cual llega, como pide su licencia);
  - los que van por horario sin trazado publicado (ALSA, AISA Ciudad Real y otros): por la carretera entre
    parada y parada, con el cálculo de rutas de CartoCiudad (IGN). Así su posición estimada avanza por la
    carretera en vez de quedarse en la última parada, y se dibujan su recorrido y lo que les queda. Es
    aproximado, y la ficha lo dice. Al abrir la ficha de uno cuya carretera aún no se sabe, sus tramos pasan
    delante y su línea sale en unos segundos. Cada parada queda en su sitio aunque la ruta vuelva por la
    misma calle, y un tramo corto sin ruta va en recta sin dejar sin carretera al resto del viaje;
  - con flecha de hacia dónde van aunque estén parados: por su trazado o, en su última parada o esperando
    en una, hacia la próxima.
- Lo que le queda a cada vehículo empieza justo donde se ve en el mapa, también en el momento en que se
  recalcula su horario.
- El retraso de los trenes de Euskotren y de los autobuses de AMB se compara con la parada que toca de su
  horario. Un tren de Euskotren del que su tiempo real no da el retraso sale sin retraso conocido, en vez de
  a su hora.
- Trenes de Renfe de la red general: si Renfe aún da por próxima una estación que el tren ya ha pasado, lo
  que le queda sale desde el tren y no vuelve hacia atrás; uno que acaba de aparecer lleva su flecha hacia su
  próxima parada.
- La hora de llegada a la próxima parada de un viaje que sale un día y llega al siguiente lleva la fecha
  buena, y un vehículo que su operador publica dos veces sale una sola.
- Avisos de servicio de Renfe y Rodalies.
- Trenes y autobuses cancelados o con paradas suprimidas: los de Renfe (Cercanías, Rodalies, Alta
  Velocidad, Larga y Media Distancia), Euskotren y AMB, y las paradas que suprimen los desvíos de
  AUVASA y EMT Málaga. Cada uno en su origen o en la primera parada suprimida, con su horario, quién lo
  publica y en qué fichero, el aviso del operador que lo explica si lo hay (el que nombra el tren y los
  de su línea) y desde cuándo lo ve el radar, porque las fuentes no dicen cuándo lo publicaron. Si el
  operador deja de publicarlo, sigue desvaído hasta medianoche con la hora a la que lo retiró. También
  en la ficha de cada estación por la que pasaba y en el servidor MCP. Los viajes que Euskotren y AMB
  cancelan ya no se dibujan como si circularan.
- El T2 del Trambaix y la línea 4 del TRAM d'Alacant salen como tranvía, como el resto de su red: su
  horario en el Punto de Acceso Nacional los declara como tren y como metro, y el T2 salía como
  «Cercanías / Rodalies». La atribución de esas redes y el aviso legal lo indican.
- La ficha de cada tren de Renfe dice «Localidad» (la población por la que pasa) donde antes decía
  «Núcleo», que no lo era.
- Trenes sin datos: los de Alta Velocidad, Larga y Media Distancia que según su horario deberían estar
  circulando y de los que Renfe no publica nada (ni posición, ni retraso, ni cancelación). Salen en gris,
  aparte de las cancelaciones, en la última estación por la que deberían haber pasado: no se sabe si
  circulan.
- Cada cancelación sale una sola vez: el tren que Renfe publica a la vez en el fichero de Cercanías y en
  el de Larga Distancia se junta en una (su ficha dice en qué otro fichero sale), un tren cancelado ya
  no sale además como «sin datos», y las cancelaciones que el operador retiró ayer ya no siguen saliendo
  al día siguiente (tampoco las de ayer que Renfe quita de su tiempo real de madrugada). El aviso de un
  tren que sale a la misma hora en sentido contrario ya no se pega a la cancelación de otro, y el número
  de la pestaña Incidencias cuenta sólo las que siguen publicadas (las retiradas, al pasar por encima).
- Contexto y emergencias: incidencias de tráfico y obras en carretera (capas separadas), avisos
  meteorológicos, focos de calor por satélite, áreas quemadas con su ficha, terremotos, alertas
  de catástrofes y demanda eléctrica.
- Terremotos desde magnitud 1,5, también los pequeños como los enjambres sísmicos, del servicio
  oficial del IGN y con el sitio que les pone el IGN, en texto legible («Terremoto M2.5 · al noreste de
  Gójar (Granada)», «Terremoto M2.7 · Golfo de Cádiz»); antes llegaban del EMSC con su región, tan amplia
  que uno del golfo de Cádiz salía como «Estrecho de Gibraltar» y uno de Huelva como «Portugal». Del EMSC
  quedan los que no localiza el IGN (sobre todo de Francia, Portugal y Marruecos), y ya no salen los que
  el IGN quita al revisarlos. Un terremoto que publican los dos sale una vez, el del IGN. La hora de los
  de Canarias, en hora canaria, y si se sintió, con qué intensidad.
- Cada suceso sale del mapa cuando deja de estar vigente:
  - los terremotos, a los dos días (la capa del IGN trae los de diez);
  - las obras de la DGT, al llegar su fin previsto, que se muestra en su ficha con su última revisión;
  - las incidencias de los ayuntamientos de Bilbao y Vitoria-Gasteiz (de Tráfico de Euskadi), al llegar
    su fin, que sí dicen; salen con su nombre («Manifestación», «Corte total en…»);
  - las incidencias de tráfico de una fuente que lleva una hora sin responder.
- Avisos oficiales de emergencias: planes de protección civil activados y cortes de luz que publican
  Canarias, Baleares, Cataluña, Andalucía, Castilla-La Mancha, La Rioja y Castilla y León, y los de las
  notas de prensa de los gobiernos de Murcia, Cantabria, Galicia, el País Vasco y Asturias (las de la
  Comunidad y el Ayuntamiento de Madrid, en pausa). Su texto se
  cita tal cual, con la atribución de cada administración; se sitúan en el centro de su isla, pueblo,
  provincia o comunidad, y dejan de verse cuando se publica su fin. Los cortes de luz y los planes en
  alerta o emergencia dan alerta, y a igual gravedad los cortes de luz salen los primeros de la lista.
  Qué hay de cada comunidad y por qué falta lo que falta, en *Emergencias y cortes de luz: qué hay de
  cada comunidad*. La página de incidencias y la leyenda del mapa explican cuándo sale un corte de luz
  y cuándo no.
- Un aviso nuevo que dice ser de todo el archipiélago o de toda la comunidad («pasando a prealerta por
  lluvias en toda Canarias», «METEOCAM. Castilla-La Mancha», «en toda Galicia») sustituye a los
  anteriores de su riesgo en cada isla o provincia: el mapa ya no sigue mostrando una alerta que se ha
  rebajado. Uno que no se ha podido situar no tapa a los demás.
- Apagón total de una isla de Canarias, de Ceuta o de Melilla: alerta a los pocos minutos cuando su
  demanda real cae muy por debajo de la esperada en dos datos seguidos (uno suelto puede estar mal
  medido), con datos de Red Eléctrica. Con los del 2-11-2026 avisa del apagón de La Palma con el dato
  de las 06:45 (el corte fue a las 06:42), en cuanto e·sios lo publica, y la alerta sigue hasta que
  la isla recupera más de la mitad de lo esperado, sin cerrarse por el camino. En tres días normales,
  ninguna alerta.
- Red ferroviaria, líneas de metro, tranvía y Cercanías, y estaciones.
- Nombres del mapa base en español.
- Se descartan los retrasos imposibles que a veces llegan en los datos.
- En los trenes de Renfe se descartan también las posiciones que su fuente repite o que saltan de
  forma imposible: ya no van y vienen en el mapa. Las fuentes cuya licencia pide no alterar los
  datos se muestran tal cual.
- Los autobuses que Renfe pone en algunas líneas de Cercanías se muestran como autobuses y no
  cuentan en los retrasos ni en las alertas de los trenes.
- Colores de línea legibles sobre el mapa oscuro, aunque el operador publique uno muy oscuro.

**Trenes**
- Pictograma por tipo de vehículo y color según el retraso.
- Ficha de cada tren, con la vía de la estación en la que para o a la que llega.
- Recorrido de los últimos 45 minutos del tren seleccionado y, como capa opcional, la estela de
  todos los trenes.
- El recorrido reciente y la estela de cada tren siguen tras cada versión nueva de la web: ya no
  empiezan de cero en cada despliegue.
- En Cercanías, metro y tranvía, el recorrido va pegado a la vía de su línea, con sus curvas.
- En Alta Velocidad, Larga y Media Distancia, el recorrido también va por la vía, con la red
  ferroviaria que publica Adif: aunque el tren pase un rato sin dar su posición (túneles, zonas sin
  cobertura), la línea ya no corta por el mar ni por el monte.
- Lo que le queda a cada tren hasta su destino, dibujado por su vía y pasando por las paradas que le
  quedan: en Cercanías por el trazado de su viaje (el que publica Renfe no siempre es el del viaje:
  donde se aparta, el dibujo se corta en vez de ir por donde no pasa el tren); en Alta Velocidad,
  Larga y Media Distancia por la red de Adif; en Metro Bilbao con el trazado de su viaje, en FGC con
  el de su línea y en metros y tranvías estimados con su horario. Comprobado con todos los viajes de
  sus horarios.
- Lo que le queda a cada Cercanías, revisado tren a tren con todos los del mapa (4-nov-2026: de 56 con
  fallo, quedan los que no tienen vía conocida hasta su destino):
  - un tren parado en su estación de origen ya no se queda sin línea porque el GPS lo ponga unos
    metros por delante o por detrás de ella (C1 de Bilbao en Santurtzi, C3 en Abando, R1 en Calella,
    R7 en Montcada, C1 en Irun, C5 en Santa Justa);
  - el C4 de Sevilla, circular, se dibuja con el tren en Santa Justa y, al volver a ella, no empieza
    otra vez la vuelta;
  - la vía de montaña y las llegadas con curva ya no cortan la línea antes de tiempo (la rampa de
    Pesquera en el C1 Santander–Reinosa, la llegada a Alicante-Terminal y a Estació de França);
  - si el trazado que da Renfe no llega a su destino (un C6 a Vinaròs con el que acaba en Castelló,
    un C5 a Dos Hermanas con el que va a Jardines de Hércules), lo que falta va por la red de Adif;
  - y la flecha de cada tren sale de esa línea, no de sus últimas posiciones.
- La próxima parada de un Avant ya no se queda en una parada del horario que está en el mismo sitio
  que una estación por la que ya ha pasado (el A Coruña → Ourense salía «hacia Santiago-Turístico» a
  59 km de Santiago).
- Al seleccionar un vehículo, el mapa encuadra su viaje y salen todas sus paradas con su nombre: el
  origen, el destino y la próxima destacados, blancas las que le quedan y grises las que ya ha pasado
  (si los nombres no caben, se ocultan los que chocan, nunca esos tres). En la ficha, la lista
  con la hora de su horario y la prevista con su retraso (en Cercanías, sólo la prevista que publica
  Renfe; FGC no da horas). En Alta Velocidad, Larga y Media Distancia, Cercanías, FGC, metros, tranvías
  y autobuses con horario.
- Los nombres de las paradas ya no se montan unos sobre otros ni caen sobre el punto de otra parada.
  El origen, el destino y la próxima se colocan primero, y cada nombre va debajo de su punto o, si no
  cabe, encima, sin salirse de la pantalla en el móvil.
- Todos los trenes, metros y tranvías van por su vía, también donde el operador publica su trazado
  casi solo con las estaciones o no lo publica: esos tramos se rehacen con la red ferroviaria del IGN,
  que también tiene metro, tranvía y funicular. Revisado con todos los vehículos del mapa:
  Metrovalencia, Metro de Sevilla, TRAM d'Alacant, FGC y Ouigo ya no cortan en recta por calles y
  campos, y Ouigo dibuja también lo que le queda hasta su destino.
- Flecha de hacia dónde va cada vehículo al acercar el mapa, por su vía cuando se conoce su
  recorrido.
- En Cercanías, el origen, el destino y la próxima parada salen de las paradas de cada viaje: ni el
  nombre de la línea ni el trazado que publica Renfe dicen siempre en qué sentido va.
- Metro Bilbao con nombres de estación, origen y destino.
- Los trenes de Alta Velocidad y Larga Distancia mantienen su origen y destino aunque Renfe
  renueve su horario ese día.
- Un tren de Larga Distancia que da la vuelta en una estación (los Alvia en Monforte de Lemos)
  conserva su recorrido: su salida hacia atrás tras la parada ya no se toma por un salto erróneo.
- Cuando el operador pasa el número de un tren a otro convoy, lo anterior cuenta como otro viaje:
  ni se une con una recta en el mapa ni da alertas de retraso falsas. Los túneles no cuentan como
  salto.
- El recorrido de los trenes de Renfe ya no da saltos atrás: una posición que vuelve por detrás del
  tren se descarta si el siguiente dato sigue hacia delante, y si un viaje empieza con la posición de
  otra estación, el recorrido empieza donde está de verdad.
- Si Renfe da un tren de Cercanías parado en una estación pero con una posición a kilómetros (a veces
  deja de actualizarla durante minutos), la ficha lo avisa y el tren no salta en el mapa. En Alta
  Velocidad, Larga y Media Distancia ese «parado» lejos de la estación es que ya ha salido: se muestra
  en camino, con su próxima parada.
- FGC con nombres de estación en el recorrido, la parada y la próxima, en vez de sus códigos, y con
  lo que le queda a cada tren hasta su destino, por el trazado de su línea (también los refuerzos,
  como el R5R, y la cremallera de Montserrat).
- Lista y buscador con todos los vehículos (pestaña «Vehículos»).

**Estaciones**
- Pestaña «Estaciones» con buscador y una ficha para cada estación: los trenes parados en ella y los
  que van hacia ella (con vía, hora y retraso), los avisos de Renfe de la estación, sus líneas y las
  conexiones a pie con metro y tranvía.
- Además de las de Renfe, unas 870 estaciones de metro, tranvía, FGC, Euskotren y Metro Bilbao (15
  redes), sacadas del horario de cada operador en el Punto de Acceso Nacional: sus líneas con sus
  colores, accesibilidad, los trenes que llegan (en directo o estimados por horario), las conexiones
  con Cercanías y la atribución y fecha de los datos de su operador. La pestaña filtra por red y en
  el mapa salen al acercar a la ciudad, para no tapar las de Renfe.
- Datos de cada estación: dirección, accesibilidad en silla de ruedas (según Renfe y, si Renfe no
  dice nada, según Wikidata), año de apertura, número de vías y ancho de vía.
- Enlaces a Wikipedia, a la ficha técnica en PDF de Renfe (en las estaciones que la tienen), a
  OpenStreetMap y «Cómo llegar» con Google Maps.
- Foto de unas 1.200 estaciones de Renfe y unas 670 de las otras redes, de Wikimedia Commons, con
  su autor y su licencia. Se buscan en Wikidata, en la categoría de la estación, en su artículo de
  Wikipedia y entre las fotos hechas a su lado, y se revisan todas: sólo licencias que se pueden
  cumplir, sin personas reconocibles en primer plano, sin repetir una foto en dos estaciones y con
  retirada a petición del autor o de quien sale en ellas.
- Sin estaciones repetidas en el mapa: la misma estación con otro código o la parada de los trenes
  turísticos pegada a la normal ya no salen dos veces.
- Las estaciones se pueden pulsar desde más lejos y su nombre aparece antes al acercar el mapa.

**Alertas**
- Motor de reglas que avisa de:
  - trenes detenidos en plena vía y varios trenes parados en la misma zona;
  - saltos bruscos de retraso y retrasos muy grandes (ir adelantado cuenta como ir en hora: un tren
    que espera en su origen antes de su hora no da un aviso falso al salir);
  - terremotos y posibles incendios cerca de trenes;
  - avisos meteorológicos naranja o rojo;
  - caídas de la demanda eléctrica peninsular y fuentes de datos caídas;
  - posible apagón total de una isla de Canarias, de Ceuta o de Melilla (demanda de e·sios), a los
    pocos minutos;
  - cortes de luz y planes de emergencia en alerta o emergencia que publican protección civil, los
    112 y los gobiernos de doce comunidades, con su fuente y su fecha.
- Al pulsar una alerta, el mapa muestra sólo lo suyo; se pueden combinar varias.
- Las capas que enciende una alerta se marcan como temporales y se pueden apagar sin perder la
  selección.
- Un Cercanías que Renfe da parado en una estación lejana (su posición no está al día) ya no da un
  aviso falso de tren detenido en plena vía.
- Avisos oficiales más fiables:
  - no cuentan como corte de luz las frases que lo niegan («no se han registrado cortes»), lo prevén
    («ante posibles cortes»), son de un simulacro, hablan de otro apagón con su fecha o de un solo
    edificio;
  - Andalucía sólo muestra un corte si la noticia dice dónde, y una luz que vuelve en un sitio que no
    se sabe situar no cierra los cortes del resto;
  - una sequía o una alerta sanitaria o alimentaria no es un plan de protección civil, y un aviso que
    no dice su riesgo ni su nivel no sustituye ni cierra los de los demás;
  - cada aviso deja el mapa y las alertas a su hora aunque su fuente deje de responder;
  - un plan activado por un apagón deja de mostrarse como «corte de luz» al día, o antes si es en una
    isla y su demanda eléctrica pasa de la mitad de lo que consumía: el 2-11-2026, La Palma a las 09:45;
  - la demanda de las islas no toma un dato vacío por 0 MW.

**Interfaz**
- [Explorar](https://radarespana.es/explorar): el botón «Explorar» de la barra del mapa lleva a una página con
  todo lo que tiene Radar España además del mapa (la puntualidad de los trenes, la indemnización por retraso,
  el día en cifras, las incidencias, los avisos por Telegram…), con lo nuevo marcado. El botón lleva un punto
  mientras haya algo que ese navegador no ha visto. Arriba, un mapa pequeño con los trenes, metros y tranvías
  de ahora: al pulsarlo se vuelve al mapa en directo. También en inglés.
- Compartir: cada incidencia, tren, autobús y estación tiene su enlace (radarespana.es/incidencia/…,
  /vehiculo/…, /estacion/…), y al pegarlo en WhatsApp, Telegram o X sale su tarjeta: qué pasa, dónde, las
  horas que da su fuente, si sigue en el directo y su atribución, con España y el sitio marcado. Quien abre
  el enlace ve el mapa con eso abierto y encuadrado. Cada ficha lleva el botón «Compartir» (en el móvil, el
  menú de compartir del sistema; en el ordenador, copia el enlace). Si la incidencia ya no está en el
  directo, su enlace dice lo último que se supo de ella durante tres días (seis horas los vehículos detenidos
  de la DGT); nunca que «ha terminado». Si su fuente la vuelve a publicar con otro identificador (la DGT lo
  hace a veces al actualizar una), el enlace enseña la nueva: misma fuente, tipo y título, en el mismo sitio y
  sin otra igual con la que confundirla.
- La incidencia elegida se marca en el mapa: su zona resaltada si la trae (los avisos de AEMET), un anillo
  alrededor de su icono o, si su sitio es aproximado (el centro de una isla o de una provincia), un anillo
  discontinuo.
- En Incidencias, «Todas · Ninguna» encima de los filtros por tipo, para ver uno solo sin quitar los demás uno
  a uno.
- Vista para el móvil, con el mapa a pantalla completa y un panel que sube desde abajo.
- Panel de capas pensado para el móvil: pastillas fáciles de pulsar, agrupadas por temas, con
  «Todas · Ninguna», la leyenda plegada y las preferencias guardadas en el navegador.
- Aviso al entrar sobre los datos públicos que todavía faltan.
- Páginas que explican cada parte del mapa y versión en inglés.
- La web en inglés, con el interruptor ES/EN de la barra superior: en español por defecto, se recuerda en
  el navegador y se puede enlazar con `?lang=en` (las páginas en inglés llevan así al mapa). Se traduce
  lo que escribe Radar España: pestañas, fichas, capas y leyenda, las alertas del motor, «Siguiendo»,
  «El día en cifras», fechas y números. Los nombres de estaciones, líneas y operadores, los avisos que
  publica cada fuente (Renfe, AEMET, protección civil…) y las atribuciones que piden las licencias se
  quedan tal cual. Al cambiar de idioma, el mapa vuelve al mismo sitio y a la misma pestaña, y quien ve
  la web en español no descarga el diccionario. Los botones del propio mapa (acercar, alejar, cerrar)
  también salen ya en el idioma de la web.
- Sin avisos en la consola del navegador por los iconos que pide el mapa base y no trae.
- Se puede instalar en el móvil como una app, desde Chrome o Safari («Añadir a pantalla de inicio»).
- Preparada para los buscadores: título y descripción a medida en cada página (sin que Google las
  corte), sitemap con la fecha de cada cambio y datos estructurados del sitio y de su autor.
- La barra de arriba dice quién lo ha creado: la foto y el nombre llevan a su portafolio, y un icono,
  al código en GitHub. En el móvil solo salen la foto y el icono. La foto se sirve desde la propia
  web, sin pedir nada a otros sitios.
- La pestaña y el grupo de capas de la lista se llaman «Vehículos», no «Trenes»: también incluyen
  autobuses, metros y tranvías.
- La pestaña Fuentes dice hasta cuándo vale el horario de cada red y avisa cuando le quedan dos
  semanas o menos (y el servidor lo apunta en su registro): si el operador no publica uno nuevo, sus
  vehículos dejan de salir. Todas sus fechas llevan el año.
- La pestaña Fuentes cita la vía del IGN en cada red cuyo trazado se rehace con ella también justo
  después de cada arranque, sin esperar a que caduque la copia guardada.
- Servidor MCP en `/mcp`: un asistente de IA (Claude, ChatGPT, Cursor…) consulta el directo (trenes,
  estaciones, incidencias, alertas, resumen y fuentes) con herramientas de sólo lectura, citando las
  fuentes. Habla la versión 2026-07-28 del protocolo y las anteriores. Lo propuso y escribió Edgar Milá
  ([DemboNauta](https://github.com/DemboNauta)) en la PR #1. Sus datos van en español, pero pide al
  asistente que conteste en el idioma de quien pregunta, y el README lo describe también en inglés.
- «Siguiendo»: con la estrella de su ficha se sigue un tren, un autobús, un metro o un tranvía concreto,
  su línea o una estación, y la pestaña Siguiendo dice cómo va cada cosa ahora (si circula, su retraso,
  si se ha cancelado y los avisos de su línea). Se guarda sólo en el navegador, sin cuentas.
- Puntualidad de los últimos días en la ficha de cada servicio y de cada línea, para cualquier vehículo
  cuyo operador publique su retraso: cuántos llegaron tarde, el retraso máximo y las cancelaciones.
- [Puntualidad de los trenes](https://radarespana.es/puntualidad): cada mes, las líneas y los trenes de
  Cercanías y de Alta Velocidad, Larga y Media Distancia de Renfe que más veces llegaron tarde, con su tarjeta
  para compartir y los meses pasados guardados. Un tren ya parado en su estación de destino deja de sumar
  retraso; las cifras de Cercanías de los días medidos antes de este cambio salen como aproximadas. También
  en inglés.
- Indemnización por retraso: la ficha de cada tren de Renfe, el bot y la tarjeta para compartir dicen, en
  condicional, lo que devolvería Renfe si el tren llega con ese retraso, según sus compromisos de puntualidad
  y la Ley 9/2025. La página [Indemnización por retraso](https://radarespana.es/indemnizacion-por-retraso)
  explica cuánto, en qué plazo y dónde se reclama en cada red. También en inglés.
- [El día en cifras](https://radarespana.es/el-dia-en-cifras): el resumen de cada día, con cuántos
  vehículos circularon a la vez de cada tipo, los retrasos, las cancelaciones por línea, las alertas y los
  avisos (meteorológicos, terremotos y emergencias), comparado con el mismo día de la semana anterior y
  con los días pasados para navegar.
- Avisos por Telegram con el bot [@RadarEspanaBot](https://t.me/RadarEspanaBot): avisa si lo que sigues
  se cancela, va con retraso, deja de dar datos o tiene avisos del operador en su línea, y de los avisos
  de tu provincia; y, si se le pide, manda un parte cada día a la hora elegida. Cada ficha lleva arriba
  el botón «Avísame por Telegram», que lo sigue con un toque, y cada cosa de Siguiendo, el suyo. Guarda
  sólo lo necesario para avisar, y con `/baja` se borra todo.
- El bot avisa además, en una estación, de los avisos de Renfe de la estación (ascensores, accesos), los
  mismos que su ficha en la web; y en una provincia, de los posibles apagones de las islas, Ceuta y Melilla
  y, si se piden (`/provincia Granada incendios`), de los focos de calor por satélite más claros, agrupados
  y como posible incendio, nunca como incendio confirmado.
- El bot avisa también del tráfico: con `/carretera A-7` (o `/carretera A-7 Málaga`, sólo ese tramo), de
  los cortes, los accidentes y las incidencias graves de esa carretera, y en las provincias seguidas, de sus
  cortes y accidentes graves; pocas y sin repetir, con el texto y la atribución de la DGT, el Servei Català
  de Trànsit y Tráfico de Euskadi. La ficha de cada incidencia de tráfico lleva su «Avísame por Telegram».
- El bot de Telegram también en inglés, por chat: se elige con `/idioma` (o `/language`), lo ofrece la
  primera vez a quien tiene Telegram en otro idioma y lo abre ya en inglés el botón de la web en inglés.
  Traduce todo lo que escribe el bot, también lo de las carreteras, los trayectos, los focos de calor y los
  apagones, con sus órdenes en inglés (`/journey`, `/road`…) y los días de un trayecto escritos en inglés
  (`Mon-Fri`, `weekends`), y deja tal cual los nombres, los avisos de cada fuente y las atribuciones, como
  la web.
- Todo lo anterior vale para cualquier tipo de vehículo: todos comparten las mismas claves para
  seguirlos y un registro de tipos, así que un tipo nuevo (barcos, aviones) sólo necesita su entrada en
  el registro y el adaptador de su fuente.
- «Mi trayecto» en el bot: `/trayecto Alcalá de Henares > Atocha 7:00-9:00 L-V` avisa de los trenes que van
  de una estación a otra y salen en esa franja esos días, sin saber su número: si se cancelan o no paran en
  alguna de las dos, si van con retraso y si su operador no publica nada de ellos. `/estado` y el parte
  dicen cómo van los próximos. Las estaciones se eligen del catálogo, con una lista si hay varias con ese
  nombre.
- Seguir una estación escribiendo su nombre: `/estacion Sants` (o `/seguir estación de Atocha`, o sin orden),
  con una lista si hay varias (la de metro que se llama así y la de Renfe que lleva ese nombre, las dos);
  `/seguir` pone delante la estación que se llama así, salvo el nombre de una provincia, que sigue siendo la
  provincia, y `/estado` dice cómo está. Las de metro y tranvía llevan su red en el nombre, porque hay nombres
  repetidos entre redes.
- Un aviso oficial que su administración publica isla por isla llega una vez a quien sigue la provincia (antes,
  uno por isla).
- Buscar una ciudad en el bot ya no ofrece «líneas» que son todos los trenes de un producto en toda España (los
  Avant, los Media Distancia…) o la misma línea de varias ciudades: salen escribiendo su nombre, y su botón dice
  que son todos («Avant · Renfe (todos sus trenes)»).
- El bot, revisado con datos reales (seis probadores, uno de ellos intentando romperlo, y una revisión del
  código): la ronda de avisos y el parte siguen siendo rápidos con miles de chats, trayectos y huelgas con
  decenas de cancelaciones; ningún aviso se pierde ni se repite por muchos que se recuerden; los avisos largos van
  en varios mensajes, enteros, con sus saltos de línea y su atribución; lo mismo no llega dos veces por dos cosas
  seguidas; reabrir una carretera no vuelve a avisar; en una provincia, lo más grave primero; quien escribe en
  inglés lee inglés; los trayectos eligen estaciones de la misma red y avisan si ningún tren las une; y se guarda
  menos: una sola clave por cosa, nada de lo que ya no sigue nadie y, en lo más seguido, sólo lo que siguen varias
  personas (nunca un trayecto).
- Guardar lo que sigue cada chat del bot ya no para el servidor: con miles de chats se hace y se escribe por partes,
  y la web y el bot siguen atendiendo mientras tanto; lo guardado es siempre justo lo leído hasta ese momento.
- Probado a fondo antes de subirlo, haciendo de distintos tipos de usuario (en el móvil, quien sigue de
  todo, quien escribe sobre el día, quien usa el bot, quien intenta romperlo y quien revisa las
  cancelaciones), con los datos reales del entorno de pruebas. De ahí salieron, ya hechos:
  - las seis pestañas del panel en dos filas de tres, también en el móvil, donde además el panel se puede
    ocultar para ver el mapa entero y vuelve con el botón «Panel», bajo «Capas» (lejos del borde de abajo,
    que en el móvil comparten la barra del navegador y los gestos del sistema);
  - botones de seguir y de Telegram cómodos para el dedo; un servicio se nombra con su línea («Cercanías
    C3 20071») y una línea, por el tipo de vehículo que más se ve en ella;
  - el día en cifras: fechas que no existen, días sin datos con salida, sin porcentajes de retraso en
    horas con muy pocos vehículos, alertas repetidas agrupadas y hoy siempre al día, aunque se pida con
    su fecha;
  - Siguiendo: el número real de cancelaciones de una línea, consultas sin repetir y un reparto justo
    entre quienes consultan;
  - el bot: rondas rápidas aunque se sigan muchas estaciones, botones de listas viejas que ya no siguen
    otra cosa, mensajes largos partidos sin cortar frases, avisos de retraso sólo cuando empeora y
    nombres que no repiten el texto de enlaces inventados.

**Rendimiento y fiabilidad**
- Los autobuses de AMB vuelven a leerse aunque su servidor no envíe la cadena completa de su
  certificado: se completa con el certificado intermedio de su autoridad, sin dejar de verificarla.
- FGC se lee a un ritmo que no agota su cupo diario de peticiones, sumando la web y el entorno de
  pruebas.
- Monitorización privada del servidor, con avisos por Telegram si algo falla: si la web, la API y el
  servidor MCP responden, el tráfico y los errores por ruta, el uso de cada herramienta MCP, el estado
  de cada fuente, la memoria y los registros. Sólo cuenta, sin guardar quién pregunta.
- Panel del bot de Telegram en la monitorización: cuánta gente lo usa, qué sigue (lo más seguido y por
  tipo), quién pide el parte, altas y bajas, avisos y mensajes por orden, de cada día y desde el
  principio. Todo en conjunto, sin el número de ningún chat, y con los totales guardados con lo demás
  del bot: no vuelven a 0 al reiniciar ni al desplegar.
- Directo servido desde caché, preparado para picos de muchas visitas a la vez.
- Un fichero de tiempo real que llega mal formado ya no se pierde entero: se usa todo lo que se puede
  leer (le pasaba a ratos al de Euskotren). Uno que llega vacío lo dice así en el estado de su fuente.
- Respuestas de la API calculadas una sola vez y compartidas entre todas las visitas.
- Arranque sin bloquear el servidor mientras carga los horarios de más de cien redes, y menos
  memoria al leerlos. Los horarios más grandes se leen por partes, sin cargarlos enteros.
- Al arrancar, el mapa no se queda sin líneas aunque las pida antes de que estén listas.
- Tras una actualización, los Cercanías aparecen en segundos: lo que se calcula de su horario se
  guarda en disco, y la renovación diaria de los horarios de Renfe ya no detiene los trenes.
- Los horarios de metros, tranvías y autobuses también se guardan ya leídos: tras una
  actualización o un reinicio el mapa vuelve completo en segundos, no en minutos.
- Cálculos pesados en hilos aparte y reintentos rápidos de las fuentes que fallan.
- Protección frente a sobrecarga: peticiones costosas acotadas, colas con tope y fallos aislados,
  para que ni un pico de tráfico ni una fuente que responda mal tumben el servidor.
- El servidor arranca en segundos aunque haya que rehacer el catálogo de estaciones (fotos,
  fichas): arranca con la copia guardada y lo rehace después.
- Un reinicio a mitad de una descarga nunca deja un fichero cortado que se siga usando: todo se
  guarda de golpe.
- Si una parte de los datos falla al cargar (el horario de un operador, una red de líneas, las fotos
  de las estaciones), se reintenta en minutos y sólo esa parte, en vez de esperar al día siguiente.
- Una fuente nunca deja de leerse por un fallo inesperado.
- Fuera el directo antiguo, que ya nadie usaba: la web consulta el directo desde la caché.
- La ficha de las áreas quemadas sólo consulta zonas de España, con un ritmo máximo y su propia
  cola, y los clics cercanos comparten la misma respuesta guardada.
- Arquitectura hexagonal más estricta: los casos de uso cambian el estado sólo a través del puerto
  del repositorio, y el cálculo de las posiciones estimadas por horario está en el dominio.
- El recorrido y lo que le queda de cada tren se calculan como mucho una vez cada pocos segundos, se
  comparten entre todas las visitas (también en Cloudflare) y tienen su propio tope de cálculos: si
  muchas visitas abren trenes distintos a la vez, el mapa vuelve a pedirlos solo un momento después.
- Las líneas se rehacen por la vía en segundo plano, una a una y sin dejar de atender al mapa;
  mientras tanto se sirven las del operador sin guardarlas en caché, para que nadie se quede con
  ellas. La red del IGN se descarga una vez al mes y se guarda en disco ya reducida; la nueva se monta
  en el siguiente arranque, no con el servidor en marcha.
- La búsqueda del camino por la vía de AVE, Larga y Media Distancia sólo mira las vías del ancho del
  tren y no busca en la red métrica, a la que no puede llegar; los regionales de la antigua Feve van
  por la suya.
- La flecha de cada Cercanías se calcula sólo hasta sus próximas paradas, no hasta su destino, y
  cada trazado se prepara una sola vez: el directo se prepara en la mitad de tiempo. Lo calculado de
  los trenes que acaban su viaje sale de la memoria poco a poco, sin vaciarla de golpe.
- El puerto de las fuentes declara todo lo que los casos de uso les piden (paradas que le quedan a
  cada tren, red de sus trazados y lo que le queda a cada posición estimada).
- El servidor se queda menos veces ocupado de golpe: el XML de la DGT se lee en un hilo aparte, y la
  lectura de los horarios y la evaluación de alertas repiten menos trabajo.
- Las respuestas guardadas de la API caducan y tienen un tope de memoria, aunque se pidan muchas
  variantes distintas.
- Las fuentes de avisos oficiales descargan con un tope de tamaño, la de Baleares sólo lee sus notas
  recientes y la búsqueda de pueblos en CartoCiudad tiene un máximo por lectura y se detiene si el
  servicio no responde.
- Los horarios se leen del ZIP por trozos en vez de descomprimirlos enteros: cada medianoche, al leerlos
  todos para el día nuevo, la memoria sube menos de la mitad que antes por cada horario grande.

**Despliegue y seguridad**
- La aplicación funciona aislada, en un contenedor con recursos limitados y cabeceras de
  seguridad.
- Cada cambio pasa los tests antes de publicarse y, si no arranca bien, la web vuelve sola a la
  versión anterior.
- Entorno de pruebas privado: cada cambio se prueba con datos reales antes de llegar a producción.
- Pipeline en GitHub Actions (tests → pruebas → aprobación manual → producción), y producción sólo
  publica la misma versión que se ha probado.
- Despliegues sin cortes: la versión nueva arranca al lado de la que funciona y sólo recibe visitas
  cuando ya ha cargado los datos. Si algún día el servidor no respondiera, se ve un aviso de que se
  está actualizando en vez de un error.
- Las subidas se detectan en unos segundos y el pipeline avanza en cuanto cada paso termina.
- Un fallo pasajero de GitHub mientras el pipeline espera a las pruebas o al despliegue en
  producción ya no lo para: vuelve a preguntar al momento.
- Una fuente nueva que no responde desde el servidor para la verificación de pruebas: ya no llega a
  producción sin funcionar.
- Pruebas automáticas que no dependen de la velocidad de la máquina: dan lo mismo en el servidor,
  más lento y ocupado, que en un ordenador rápido.
- Limpieza automática del servidor, también de las teselas del mapa que ya nadie mira.
- Revisión de seguridad del código, con cada hallazgo comprobado por separado, y arreglo de lo que
  podía dejar la web sin servicio:
  - lo que llega de cada fuente se comprueba al entrar (textos, posiciones y fechas): un registro mal
    formado se descarta sin dejar sin servicio el mapa, la API ni el servidor MCP;
  - el texto de las fuentes se analiza en un tiempo proporcional a su tamaño, aunque llegue hecho a
    propósito para atascarlo;
  - los horarios descargados tienen un tamaño máximo al descomprimirse, y las frecuencias imposibles
    se ignoran;
  - las peticiones que llevan claves no siguen redirecciones a otros sitios, y ninguna pasa de https a
    http;
  - el servidor MCP rechaza nada más llegar las peticiones mal formadas;
  - una regla de alertas que falla no deja sin evaluar las demás y queda en el registro;
  - el despliegue comprueba lo que lee de los contenedores antes de usarlo.
- El repositorio público ya no detalla cómo se prepara ni se protege el servidor: esas notas se
  guardan fuera de él.
- Diagramas de la arquitectura, del camino de cada dato hasta el mapa, de las ramas y del despliegue,
  en el README y en `docs/despliegue.md`, que GitHub dibuja solos.
- Estadísticas de visitas sin cookies.
- Guía para contribuir ([CONTRIBUTING.md](CONTRIBUTING.md)): cómo avisar de fallos, proponer fuentes y
  enviar cambios, y qué pasa con lo que se aporta, ya que el código no es libre.

**Licencias**
- Sólo datos públicos cuya licencia permite reutilizarlos, con las atribuciones que exige cada
  fuente, aviso legal y página de privacidad.
- Revisión de todas las fuentes, horarios, fotos y librerías: licencia vigente de cada conjunto,
  fecha de actualización de cada horario, enlace a la licencia de cada librería y, en privacidad,
  qué webs externas contacta el navegador y cuándo.
- La ficha de cada tren, metro, autobús e incidencia cita su fuente con la atribución que pide su
  licencia y la fecha de sus datos; en los grupos de autobuses, sólo la de su operador.
- Atribuciones que faltaban: TMB y AUVASA en el pie del mapa, AEMET en las alertas que cruzan sus
  avisos con los trenes, Renfe en la ficha de sus estaciones y el título de cada foto. La web ya no
  dice que todos los datos se muestran sin alterar: cada fuente indica qué se hace con ella.
- Atribuciones al día de lo que se dibuja con la red de Adif y con los horarios del Punto de Acceso
  Nacional de FGC y Metro Bilbao (dato explotado y fecha de actualización).
- Lo que se rehace por la vía con la red del IGN lo dice en el mapa, en la ficha de cada vehículo, en
  la pestaña Fuentes y en el aviso legal («Obra derivada de IGR-RT 2026 CC-BY 4.0 scne.es»).
- Terremotos: los del IGN, de la capa de su servicio oficial de visualización INSPIRE de geofísica, que
  declara la licencia CC BY 4.0 ign.es, con la misma atribución del catálogo; del EMSC-CSEM (CC BY 4.0,
  con su crédito), sólo los que no localiza el IGN. El aviso legal dice qué se hace con cada uno: la
  localización del IGN en texto legible, la región del EMSC en español y los dos últimos días.
- Cercanías y Metro Bilbao citan también el trazado del Punto de Acceso Nacional con el que se
  dibuja lo que le queda a cada tren, y cada red de trazados muestra su fecha de actualización en el
  aviso legal y en la pestaña Fuentes.
- El aviso legal muestra el titular y el contacto aunque el navegador no ejecute JavaScript.
- Los avisos de EMT Madrid usan la aplicación registrada de Radar España en MobilityLabs en cuanto
  EMT la activa; mientras tanto, se leen como hasta ahora.
- El servidor no guarda registro de las visitas, como dice la página de privacidad.
- Las tarjetas para compartir citan la fuente de cada incidencia con su atribución, y el aviso legal, la librería
  que las dibuja (resvg, MPL-2.0), su letra (DejaVu) y los contornos de España (Natural Earth, dominio público).
- Lo que va por carretera cita CartoCiudad («Obra derivada de CartoCiudad 2026 CC-BY 4.0 scne.es») en la ficha
  del autobús y en el aviso legal; los autobuses que van por el trazado de su horario lo dicen en su atribución
  (dato explotado).
- El contador de visitas cuenta los enlaces compartidos por tipo (incidencia, vehículo, estación), nunca cuál.

### Preparadas, pendientes de subir

Ninguna por ahora.

## Posibles mejoras

- Avisar de los cortes de línea. Hoy la alerta de trenes detenidos solo salta con trenes parados en plena
  vía, y en un corte los trenes se quedan esperando en las estaciones: el 19-dic-2026, con la alta
  velocidad Madrid-Andalucía cortada entre La Sagra y Mora por el viento, el radar no sacó ninguna alerta
  propia. Señales que se podrían juntar en un mismo eje:
  - en un sentido no circula ningún tren, cuando según el horario debería haber varios;
  - varios trenes seguidos sin datos (ese día, cinco de los que salían de Atocha hacia el sur, el
    primero echado en falta ya desde las 15:30);
  - trenes del otro sentido parados en estaciones, con el retraso subiendo.
- Trenes sin datos:
  - decir cuándo no consta que hayan salido: si su operador no ha publicado nada de él desde su hora de
    salida, decirlo así, y no solo «ahora iría entre…» (que sale de su horario). Ese día, un viajero del
    Intercity de las 15:20 a Cádiz contó a las 18:22 que seguían en Atocha; el radar lo situaba allí
    (su siguiente parada en el horario era Jerez) y lo echaba en falta desde las 15:30;
  - juntar en una sola ficha los que coinciden en la misma estación, en lugar de varios iconos uno
    encima de otro.
- Decir en la ficha en qué estación está parado un tren: Renfe dio el Avlo 02137 como parado en una
  estación (Ciudad Real) y la ficha no lo decía; con el AVE parado en Córdoba sí salía.
- Más páginas que encuentren los buscadores: hoy casi todo vive dentro del mapa y solo se indexan unas
  pocas páginas. Páginas servidas desde el servidor, con caché, por línea, núcleo, estación, tramo de
  alta velocidad y día de «El día en cifras» (vehículos e incidencias seguirían sin indexar); sitemap
  índice, hreflang, datos estructurados, IndexNow y enlaces desde las fichas. Donde se puede ganar es en
  las búsquedas diarias con dato vivo («retrasos R2 hoy», «trenes cancelados hoy»).
- Ideas para que se conozca más (estudio del 25-11-2026), aún sin hacer:
  - servicios mínimos en directo los días de huelga: lo que circula frente a lo que se programó;
  - aviso temprano: medir cuánto antes ve el radar una incidencia que el aviso oficial;
  - observatorio de lo que no se publica: qué operadores y datos faltan frente a lo que pide la
    normativa europea;
  - moviola: volver a ver en el mapa cualquier día pasado (hace falta guardar las posiciones);
  - «hasta dónde llegas sin coche» (isócronas) y municipios sin transporte público, con los horarios
    del NAP y calculado fuera del servidor del radar;
  - vista 3D de noche;
  - widgets para medios y modo pantalla;
  - canales automáticos por núcleo (Telegram, Bluesky, Mastodon);
  - más rápidas: ascensores fuera de servicio, modo ligero para emergencias y avisos web push.
- Un agente que proponga publicaciones en X (y en Bluesky o Mastodon) con lo más relevante del radar y
  de las noticias del día:
  - fuera del servidor del radar (Cloudflare Workers), leyendo su API pública como un visitante más;
  - las noticias, solo como aviso para mirar qué enseña el radar en ese sitio, nunca como fuente;
  - las cifras, con plantillas, para que no diga nada que no esté en los datos, y la atribución de cada
    fuente;
  - con imagen: la tarjeta de compartir que ya genera el radar o una captura del mapa en ese tramo;
  - cada publicación, aprobada a mano antes de salir (una cuenta que publique sola tiene que llevar la
    etiqueta de automatizada de X).

- El enlace de cada aviso en los mensajes del bot de Telegram: al reenviarlo por WhatsApp saldría con su tarjeta.
- Paradas de los autobuses con GPS (hoy sólo su recorrido y lo que les queda): de su horario, como las de los
  que van por horario.
- Los trazados muy toscos de EMT Fuenlabrada (unos 27 puntos para 13 km), por carretera entre punto y punto.

- El aviso legal también en inglés (hoy sólo en español; la web en inglés lo indica).
- Tiempo real de TMB y posiciones de los autobuses de EMT Madrid desde sus API, cuando EMT apruebe nuestra
  aplicación de MobilityLabs (ver
  *Pendiente y conocido*).
- Puntualidad por franja horaria (hoy se da por día), para ver a qué horas llega tarde cada línea.
- Alertas de retraso más estables: algunas se abren y se cierran muchas veces en el mismo día cuando
  el retraso de un tren baila alrededor del umbral; darles un margen antes de cerrarlas.
- Avisos por correo, además de por Telegram, para quien no lo use.
- Historial del bot de más de 30 días (lo que guarda Prometheus): un resumen de cada día guardado
  aparte, para ver cómo crece a lo largo de meses.
- Incidencias en días de huelga: un buscador por número de tren o por línea y agrupar por línea o
  núcleo, porque la lista enseña las primeras 250.
- Bot, «Mi trayecto»: la hora de cada tren de Cercanías en el origen sale de por dónde va (Renfe no la
  publica en su tiempo real); con la de su horario, el aviso de retraso llegaría antes y sin aproximar.
- Bot: «/seguir <provincia>» que ofrezca también la provincia, y ciudades como provincia (Bilbao, Gijón);
  no avisar de la cancelación de un tren que ya ha salido.
- Si tras un reinicio falla uno de los ficheros de Renfe en la primera lectura, sus cancelaciones salen
  un minuto como retiradas y pierden desde cuándo se ven: recordar qué fichero no se ha leído aún.
- En el móvil, el cuadro de atribuciones del mapa empieza desplegado y tapa parte del mapa.
- Patrones con el histórico: retrasos o pérdidas de velocidad que se repiten en el mismo tramo, día
  tras día. No prueban un fallo, pero son señales para revisar. Hace falta:
  - guardar las posiciones y los retrasos de cada tren (hoy el histórico solo guarda alertas y KPIs);
  - situarlos en su tramo de vía, con la red del IGN que ya se usa para los recorridos;
  - con una posición cada 20 s se miden bien el retraso y la velocidad media de cada tramo, no una
    frenada concreta.
- Pasos a nivel en el mapa.
- Servidor más fluido al leer los autobuses por horario: en cada lectura guarda el historial de
  posiciones de miles de vehículos a la vez y crea mucha memoria que luego hay que limpiar, y mientras
  tanto tarda más en responder (alguna vez 1–3 s). Para los vehículos con posición estimada bastaría
  con el recorrido que ya sale de su horario, o con repartir ese trabajo entre lecturas.
- Qué le pasa a la red, no solo dónde está cada tren:
  - incidencias de Adif por tramo, si llegan a publicarse con licencia de reutilización (hoy su web
    responde 403; ver *Pendiente y conocido*);
  - posiciones reales de Iryo, si las publica (hoy no publica nada).
- Más información de autobuses y trenes (revisión del NAP y de las webs de operadores y
  ayuntamientos, 11-11-2026):
  - Avisos, retrasos y cancelaciones que ya se publican y el radar aún no lee:
    - **Autobuses de Euskadi** (unos 25 operadores, Open Data Euskadi, CC BY 4.0): hoy solo se leen sus
      posiciones, pero publican también avisos de servicio y, muchos, retrasos y cancelaciones. El
      11-11, Bizkaibus tenía 181 avisos y TUVISA avisaba de una huelga y tenía 3 viajes cancelados.
    - **FGC**: avisos de servicio (59 el 11-11) y retrasos y cancelaciones en GTFS-RT. Su fichero de
      retrasos llega con texto de error del servidor delante de los datos y da horas, no retrasos:
      hay que compararlas con su horario.
    - **EMT Fuenlabrada**: avisos (líneas modificadas por obras, con las paradas anuladas) y retrasos.
      Sus paradas suprimidas, solo cuando el dato sea fiable: marca como suprimidas paradas por las
      que el autobús ya ha pasado.
    - **EMT Málaga**: retrasos de cada viaje (sus avisos y posiciones ya se leen).
    - **AMB**: avisos de servicio, junto a los retrasos y cancelaciones que ya se leen.
    - **Metro Bilbao, Euskotren y Autobuses La Unión**: avisos de servicio.
    - **Vigo**: los avisos de transporte del Ayuntamiento (desvíos, cortes y huelgas, con las líneas y
      paradas afectadas; JSON, CC BY 4.0).
    - **AUCORSA (Córdoba)**: avisos, retrasos y posiciones en GTFS-RT. Antes hay que pedirle la
      licencia por escrito: su aviso legal es no comercial y se contradice.
  - Más redes con posición estimada, que tienen horario vigente en el NAP:
    - los interurbanos de Madrid (Consorcio de Transportes, 354 líneas, muchas de ALSA);
    - Cataluña (Generalitat, con Alsina Graells, de ALSA);
    - los consorcios de Andalucía (492 líneas);
    - la Xunta de Galicia (7.675 líneas);
    - Ibiza, Sagalés en Mallorca y tres líneas de Aragón.

    Antes, medir la memoria en el VPS. EMT Madrid se queda fuera, porque su horario va por
    frecuencias.
  - Contexto para avisar de posibles desvíos: las incidencias en la vía pública de Madrid (Ayuntamiento,
    CC BY 4.0, cada 5 minutos) y los tiempos de paso por poste de Zaragoza.
  - Renfe no publica en abierto la composición, la ocupación ni la serie del tren que hace cada
    servicio. Sus fichas por serie (data.renfe.com, de 2019-2020) solo servirían si se supiera qué
    serie hace cada tren.
  - Pedir el tiempo real a ALSA, Iryo, Ouigo, Adif y al Consorcio de Transportes de Madrid, con la
    normativa europea como base (ver *Pendiente y conocido*).
- Barcos, con una fuente de posiciones AIS que tenga licencia de reutilización (por investigar).
- Trenes sin datos también en Cercanías y Rodalies.
- Pedir a Renfe que publique la posición de todos sus trenes de Alta Velocidad, Larga y Media
  Distancia: la tarde del 5-nov-2026 faltaba la de unos 80 de 200, casi la mitad en el eje de Andalucía.
- Terremotos: leer el RSS del IGN (los de magnitud 2,6 o más) como repuesto si un día falla la capa de
  su servicio de visualización. Y poner la isla a los de Baleares y La Gomera: en un año no ha salido
  ninguno con su sufijo, y no se sabe cómo lo escribe el IGN.
- Renfe AV/LD/MD: algunos números de tren salen dos veces en el tiempo real con posiciones a decenas
  de kilómetros (tres regionales la mañana del 2-nov); quedarse con la que sigue al tren.
- Las vías que aún no tiene la red del IGN (la ampliación del tranvía de Sevilla, la variante de
  Durango de Euskotren), con otra fuente con licencia abierta cuando la haya.
- Capa discreta con las vías subterráneas de FGC y de los metros: el mapa base oscuro no dibuja las
  vías en túnel, y el recorrido parece pasar por encima de los edificios.
- Obras de la DGT que llevan mucho sin revisarse (algunas, desde 2023 o 2024): marcarlas o
  esconderlas. Ya se muestra su última revisión y salen al pasar su fin previsto, pero que una obra
  siga activa depende de que quien la gestiona la dé por terminada.
- Aviones y aeropuertos. Para los aviones hace falta una fuente de posiciones con licencia de
  reutilización: adsb.lol se quitó en su día, y otras, como OpenSky Network, son solo para uso no
  comercial (revisar sus condiciones). Los aeropuertos, con datos abiertos: su ubicación y, si se
  publica, su estado.
- Balizas V16 conectadas. La DGT ya las publica en el mismo DATEX II, con la fuente «DGT3.0» (60
  activas la mañana del 2-nov), y el radar ya las muestra, pero como «Vehículo detenido u obstáculo».
  Pendiente:
  - identificarlas como baliza V16, con icono propio, filtro y cuánto llevan encendidas;
  - confirmar con la DGT la licencia del conjunto (consulta pendiente a nap@dgt.es).
- Accesibilidad de las estaciones con más detalle:
  - en Madrid, qué accesos y andenes son accesibles, con los datos abiertos del
    [Consorcio de Transportes](https://www.crtm.es/licencia-de-uso/), cuando se revise su calidad;
  - en toda España, pedir a Adif que publique como datos abiertos las estaciones accesibles y las
    que tienen asistencia [Adif Acerca](https://www.spain.info/es/descubrir-espana/accesibilidad-trenes/).
  - Fuentes revisadas: [`docs/accesibilidad-estaciones.md`](docs/accesibilidad-estaciones.md).
- Estaciones de Metro de Madrid y del tranvía de Tenerife cuando vuelva a haber un horario vigente
  en el Punto de Acceso Nacional (el de Metro de Madrid caducó en mayo de 2026).
- Fotos de [Flickr](https://www.flickr.com/creativecommons/) con licencia Creative Commons (con autor y
  enlace) para las estaciones que siguen sin foto en Wikimedia Commons; hace falta una clave gratuita.
- Servir las fotos de las estaciones desde nuestro servidor, con caché, en lugar de enlazarlas en
  Wikimedia Commons: Commons lo permite pero no lo recomienda, y así Wikimedia no recibiría la IP de
  quien abre la ficha.
- Servidor MCP:
  - publicarlo en el registro oficial de servidores MCP, para que los asistentes lo encuentren solos;
  - el esquema de lo que devuelve cada herramienta (`outputSchema`), para que el cliente lo compruebe.
- Cortes de luz en el resto de España:
  - Baleares: Red Eléctrica sólo publica en tiempo real su demanda programada, no la real, así que su
    apagón no se puede detectar como el de las islas de Canarias, Ceuta o Melilla;
  - avisos de las comunidades que no tienen un canal que se pueda leer con su licencia (Comunitat
    Valenciana, Aragón, Extremadura, Navarra, Ceuta y Melilla), los del 112 de Asturias y de Galicia
    (AXEGA) y un RSS de las noticias del Principado de Asturias: pedirles permiso o que lo publiquen
    como datos abiertos; y el acceso a las webs de la Comunidad y del Ayuntamiento de Madrid (borradores en
    [docs/solicitudes](docs/solicitudes/README.md));
  - los cortes por barrio o por calle sólo los tienen las distribuidoras eléctricas, que no los
    publican con licencia de reutilización: pedir permiso a e-distribución, i-DE y UFD.

## Contribuir

Se agradecen avisos de fallos, fuentes de datos con licencia de reutilización y mejoras del código.
Cómo hacerlo (issues, fuentes nuevas, ramas, tests, commits y pull requests) y qué pasa con lo que
aportas, en [CONTRIBUTING.md](CONTRIBUTING.md) (en inglés, [CONTRIBUTING.en.md](CONTRIBUTING.en.md)). Los fallos de seguridad, por correo y no en una
issue pública.

## Licencia

Todos los derechos reservados (ver [LICENSE](LICENSE)). El código se publica sólo para que se pueda
consultar: no se puede copiar, modificar, redistribuir, usar en otros proyectos ni explotar
comercialmente sin permiso por escrito del autor.

Los datos que muestra no son de este proyecto: cada fuente tiene su propia licencia y su
atribución obligatoria (ver `/legal`).
