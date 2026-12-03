# Puntualidad histórica

El radar guarda, día a día, cómo llega cada servicio y cómo va cada línea, para **cualquier tipo de vehículo
cuyo operador publique su retraso** (trenes, autobuses, metros, tranvías y los tipos que se añadan). Sólo
usa las claves `follow` de cada vehículo y de cada cancelación (ver [vehiculos.md](vehiculos.md)): no sabe
de fuentes ni de tipos.

Donde un operador no publica el retraso (horarios sin tiempo real, posiciones estimadas sólo por horario),
no hay puntualidad, y la ficha lo dice.

## Qué se guarda

Por día de servicio en Madrid y durante **60 días**:

- **De cada servicio** (clave `s-…`, un tren o un autobús concreto que se repite cada día):
  - su **último retraso conocido**, que es el de su llegada;
  - el **máximo** del día;
  - si su operador lo **canceló** o le **suprimió paradas** (cancelaciones con la misma clave).
- **De cada línea** (clave `l-…`):
  - cuántas **lecturas** con dato de retraso hubo y cuántas con 5 minutos o más;
  - cuántos **vehículos** distintos se vieron;
  - cuántos **servicios acabaron**, y cuántos tarde;
  - el **máximo** y las **cancelaciones**.

  Así también hay puntualidad para los autobuses y metros que no tienen un servicio reconocible de un día a
  otro.

## Definiciones

- **Tarde**: 5 minutos o más de retraso, como en los indicadores del radar.
- **Llegada**: un recorrido que lleva **15 minutos sin verse** ha acabado. Puede que haya llegado o que haya
  desaparecido del tiempo real de su operador antes de llegar; para el radar es lo mismo, porque no lo puede
  distinguir. Su último retraso cuenta como el de su llegada.
- **Parado en su destino**: un vehículo parado en la estación de su destino, después de haberse movido, ya ha
  llegado. Sólo cuenta su primera lectura allí, la de su llegada; las siguientes no, tanto si el tiempo real lo da
  «parado en» esa estación como «en camino desde» ella (el de Cercanías alterna las dos mientras espera): Renfe sigue sumando un minuto
  de retraso por minuto a los Cercanías que esperan en su estación final, y la llegada se quedaría con un retraso
  que no tuvo (en larga y media distancia el retraso no crece mientras esperan, y además dejan de verse al llegar).
  Se mide así desde el día siguiente al despliegue de este cambio; hasta ese día, las cifras de Cercanías y
  Rodalies son algo más altas que las reales, y la página del mes dice hasta cuándo. Una línea circular sale de su
  destino: no ha llegado hasta que se ha movido, y si vuelve a salir de él cuenta otra vez hasta que vuelve a llegar.
- **El mismo recorrido**: si vuelve a verse antes de **2 horas**, era un hueco en los datos y sigue el mismo
  recorrido (y no se cuenta dos veces en su línea). Si vuelve después, es otro recorrido.
- **El día de un recorrido** es el de su primera lectura: un tren que sale a las 23:30 y llega pasada la
  medianoche cuenta en el día en que salió.
- **Una lectura** es la foto de cada minuto de los vehículos de las fuentes que han respondido en los últimos
  5 minutos. Los de una fuente caída no son lecturas nuevas.

## Dónde se ve

- **Ficha de un vehículo, de una cancelación o de un tren sin datos**: el resumen de su servicio («llegó con
  5 min o más de retraso 7 de los últimos 10 días en que circuló») y una tira con los últimos 14 días. Cada día
  lleva un signo, además del color: ✓ a tiempo, + tarde, × cancelado, – con paradas suprimidas, … en curso.
  Si no hay datos del servicio, sale el de su línea: qué parte de las lecturas iba tarde, hoy y los días
  anteriores, y unas barras por día.
- **API**: `/api/puntualidad/<clave>` (servicio o línea), con caché de un minuto.
- **MCP**: herramienta `puntualidad`, con la clave del campo `follow` de `buscar_trenes` o de `incidencias`.

- **Puntualidad de cada mes**: ver más abajo.

Cada dato lleva la atribución de la fuente del retraso. Son datos modificados: el radar se queda con el último
retraso de cada recorrido y lo cuenta por día.

## Memoria y disco

Todo va en arrays tipados, con un hueco por clave y día: 4 bytes por servicio y día y 21 por línea y día. Lo
que se sabe de cada clave va en una tabla de textos compartida.

- **Topes**: 80.000 servicios y 8.000 líneas. Las claves que llevan 60 días sin verse dejan su sitio.
- **Medido con 40.000 servicios y 300 líneas** durante 60 días: unos 28 MB en memoria; la lectura de cada
  minuto tarda unos 2,5 ms; preparar la copia tarda unos 30 ms.
- **La copia** se guarda comprimida en `data/cache/puntualidad.v1.gz` cada cuarto de hora y al apagar, y se
  recupera al arrancar. Si el servidor se cae sin apagarse, se pierde como mucho ese cuarto de hora.

## Puntualidad de cada mes

Páginas indexables con el resumen de cada mes, escritas en el servidor (los buscadores leen las cifras sin
JavaScript): `/puntualidad` (el último mes con datos) y `/puntualidad/AAAA-MM`, y en inglés `/en/punctuality` y
`/en/punctuality/AAAA-MM`. El servidor las añade a `/sitemap.xml`, junto a las páginas estáticas de
`public/sitemap.xml`.

- **Qué entra**: sólo los trenes de Renfe (Cercanías, Rodalies, alta velocidad, larga y media distancia), porque
  es lo único cuyo retraso se ha comprobado que se puede medir bien. Las demás fuentes que publican retraso se
  citan en la página como fuera de la clasificación: unas dan 0 cuando no saben el retraso y otras dan retrasos
  que no cuadran. Iryo, Ouigo y los trenes de mercancías no publican su retraso en abierto. Las fuentes que entran
  se eligen al componer la aplicación (`server/main.js`).
- **Qué se cuenta**:
  - De cada línea, la parte de sus lecturas con 5 minutos o más de retraso, y sus viajes cancelados o con paradas
    suprimidas.
  - De cada tren de larga y media distancia, cuántos de los días en que circuló llegó con 5 minutos o más, y su
    retraso medio al llegar en todos esos días (un adelanto cuenta como 0).
  - El porcentaje de recorridos acabados con retraso de cada servicio (AVE, Avant, Regional…) sólo se enseña con
    30 recorridos acabados o más.
  - Las clasificaciones piden datos de sobra: 3.000 lecturas al mes por línea y 10 días por tren.
- **El mes en curso** cuenta hasta ayer: se rehace sólo al cambiar de día y cuando han llegado los trenes del día
  anterior. Cada mes tiene su propio resultado guardado en memoria, así que pedir varios meses a la vez no obliga a
  recalcular ninguno.
- **Un mes acabado** se cierra unas tres horas después de su último día, cuando han llegado los trenes que
  salieron ese día. Se guarda entonces en `data/puntualidad-meses/AAAA-MM.json`, que no se borra: sigue cuando la
  puntualidad de cada día (60 días) ya no lo tiene. Hasta que se cierra, se calcula como el en curso. Si no se
  puede escribir, se sigue enseñando y se vuelve a intentar cada hora. Un fichero de otra versión del resumen no se
  usa.
- **Caché**: la página de un mes ya guardado se guarda una hora en el navegador y un día en Cloudflare; la del mes
  en curso, la general y la de un mes aún sin guardar, 5 y 15 minutos. Un mes que no tiene resumen da la página de
  error con 404, y su tarjeta, 404 sin dibujarse.
- **Tarjeta para compartir**: `/api/tarjeta/puntualidad/AAAA-MM.png` (con `?lang=en`), con lo de cada tipo de
  tren y la línea «Cálculo de Radar España: no es la puntualidad oficial», por la misma cola y el mismo
  presupuesto de dibujo que las del resto de enlaces. Sólo se dibuja la de un mes que tiene página.
- **No es la puntualidad oficial**: las cifras las calcula Radar España con los datos abiertos de Renfe (datos
  modificados, CC BY 4.0), y Renfe y Adif publican las suyas con sus propios criterios. La página lo dice en la
  entradilla, en «Cómo se cuenta», en «Fuentes» y en el aviso del pie, y la tarjeta en su línea de estado.
