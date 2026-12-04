# Indemnización por retraso: qué se podría pedir a Renfe

El radar dice qué parte del billete se podría pedir a Renfe si un tren llegara a su destino con el retraso que
lleva ahora. Sale en cuatro sitios, y en todos va **en condicional y aproximado** («podrías pedir a Renfe el 50 % del
billete (aprox.; depende de la causa del retraso)»), nunca como «Renfe devuelve»:

- en la ficha del tren, en la fila «Indemnización»;
- en la página que lo explica, con la lista en directo de los trenes que llegarían a un escalón
  (`/indemnizacion-por-retraso` y `/en/delay-compensation`);
- en el aviso de retraso del bot de Telegram;
- en la tarjeta de compartir un tren.

Lo que cuenta es el retraso al llegar a la estación de destino del billete, y el radar sólo sabe el de ahora.
Tampoco sabe la causa del retraso, que puede dejarlo fuera. Un tren ya parado en la estación de su destino no enseña
nada: ha llegado, y su retraso de ahora ya no es el de su llegada.

La lista de la página lleva la atribución de Renfe tal cual («Origen de los datos: Renfe Operadora (CC BY 4.0; datos
modificados).»), que el porcentaje lo calcula Radar España y la hora de los datos. La fila de Renfe de `/legal` dice
también que el porcentaje es un cálculo del radar.

## Dónde está

- `server/domain/indemnizacion.js`: las reglas y `compensationFor(v)`. Es dominio puro y también se sirve al
  navegador (`SHARED_DOMAIN_MODULES`).
- `public/js/indemnizacion-texto.js`: los textos de la ficha y de la lista.
- `public/js/indemnizacion.js`: la lista en directo de la página. Lee `/api/live` cada minuto, mientras la página
  está a la vista, y va en el idioma de la página.
- `server/domain/seguidos/avisos.js` (`delayFacts`) y `server/domain/compartir.js` (`vehicleShare`): el bot y la
  tarjeta.

## Qué trenes entran

Sólo los trenes de Renfe: fuentes `renfe-ld` y `renfe-cercanias`, tipos AV, LD, MD y Cercanías. No entran sus
autobuses. Tiene que haber un retraso publicado por Renfe; una posición estimada por el horario no cuenta. El
retraso va en minutos enteros.

## Reglas (consultadas el 3-12-2026, `RULES_CHECKED`)

Renfe escribe «igual o superior a 60 minutos» (desde el minuto 60) y «superior a 90» (desde el 91).

- **AVE, Avlo, AVE Euromed, Euromed, Intercity y Alvia**: 50 % desde 60 min; 100 % con más de 90.
- **Avant**: 50 % con más de 15 min; 100 % con más de 30.
- **Regional, Media Distancia, Regional Exprés y Proximidad**: 25 % con más de 30 min, 50 % con más de 45 y
  100 % con más de 60. Desde el 13-11-2026, Media Distancia, Regional Exprés y Proximidad van dentro de Regional.
  Los billetes de Media Distancia comprados antes siguen con la regla anterior; eso sólo lo cuenta la página.
- **Cercanías**: 50 % desde 60 min; 100 % con más de 90. En el núcleo de Valencia, la Devolución Exprés: un billete
  sencillo gratis con más de 15 min, **en lugar del dinero** (quien la elige renuncia a la devolución en metálico).
  Se pide hasta 30 días después, con el billete validado al entrar y al salir. El núcleo se lee de la clave de la
  línea del tren.
- **Rodalies**: un viaje gratis (Devolució Xpress) con más de 15 min, que no se acumula con otras indemnizaciones;
  en dinero, 50 % con más de 30 y 100 % con más de 60. En Rodalies de Barcelona se pide en la estación de destino o
  hasta 24 h después; en Regionals y Rodalies de Camp de Tarragona, Girona y Lleida, hasta 15 días naturales.
- Con un porcentaje y el viaje gratis a la vez (Valencia desde 60 min, Rodalies desde 31), `compensationFor` lo da
  como `alternative` y los textos dicen «el 50 % del billete o, en su lugar, un viaje gratis».
- **AVE Internacional** (España-Francia): Renfe da reglas por tramo. El interior español va como AVE (50 % desde
  60, 100 % con más de 90). El francés: 25 % con más de 30, 50 % con más de 120 y 75 % con más de 180. El
  internacional: 25 % con más de 30 y 50 % con más de 120. El radar no sabe en qué tramo fue el retraso, así que
  sólo enseña el mínimo de la UE, como «al menos».
- **Trencelta, Avant Exprés y cualquier otro**: sólo el mínimo de la UE, también como «al menos».
- **Mínimo de la UE** (Reglamento (UE) 2021/782, art. 19.1): 25 % de 60 a 119 min; 50 % desde 120. Es el suelo
  de todas las reglas: ningún retraso da menos (lo comprueba el test).

## Fuentes

- Reglamento (UE) 2021/782, en [EUR-Lex](https://eur-lex.europa.eu/legal-content/ES/TXT/?uri=CELEX:32021R0782)
  (ELI `http://data.europa.eu/eli/reg/2021/782/oj`):
  - art. 19.1, importes;
  - 19.3, sobre el precio pagado;
  - 19.7, pago en un mes;
  - 19.8, umbral de 4 €;
  - 19.9, avisado antes de comprar;
  - 19.10, excepciones;
  - 28.2, reclamar en tres meses.
- renfe.com, «Compromiso de puntualidad», consultado el 3-12-2026. Incluye la exclusión de las limitaciones
  temporales de velocidad de Adif en los billetes comprados desde el 31-1-2026, la posible suspensión en Avant y
  Regional por averías u obras, los plazos (desde 24 h tras la llegada y hasta 3 meses) y las reglas por tramo de
  AVE Internacional. Se cita en texto, sin enlace: el aviso legal de renfe.com no deja enlazarlo sin autorización
  escrita.
- renfe.com, «Normativa», consultada el 3-12-2026: la Devolución Exprés de Cercanías de Valencia.
- Rodalies de Catalunya: la Devolució Xpress.
- Ley 9/2025 (BOE), disposición adicional 31.ª, «Criterios de puntualidad de RENFE»: «El Gobierno de España
  recuperará con efectos desde el 1 de enero de 2026, los compromisos de puntualidad y devoluciones de RENFE
  anteriores a las modificaciones producidas en julio de 2024, garantizando nuevamente las indemnizaciones por 15 y
  30 minutos de retraso, del 50 % y el 100 % del importe, respectivamente, en los servicios de alta velocidad y larga
  distancia». Renfe dice en su página del compromiso que la disposición «insta al Gobierno» y está «pendiente de
  desarrollo reglamentario», y que «Renfe continuará aplicando su actual política de indemnizaciones». Por eso el
  radar calcula con la política actual de Renfe. La página cita las dos cosas, sin opinar, y aconseja guardar el
  billete.
- Dónde reclamar: los canales de Renfe (web, app, taquillas, atención al cliente) y, para los derechos europeos,
  Your Europe (europa.eu, derechos de los pasajeros de tren).

## Qué no se enseña

- Importes en euros.
- La palabra «automática».
- «Renfe devuelve el X %»: siempre en condicional («podrías pedir»).
- Los 15 y 30 minutos de la Ley 9/2025 como si Renfe ya los aplicara, ni una opinión sobre quién tiene razón.
- El viaje gratis de Valencia o Rodalies «además» del dinero: es una cosa u otra.
- Un cálculo para abonos o títulos de consorcio: el de ellos es otro (Rodalies reparte el precio del abono entre sus
  viajes); la página lo avisa.
- Que los retrasos por limitaciones de velocidad «no se indemnizan»: el compromiso de Renfe las excluye, pero
  el mínimo de la UE no.

## Al cambiar una regla

1. Cambia `RULES` y `RULES_CHECKED`.
2. Cambia las tablas de las dos páginas y su `lastmod` en el sitemap.
3. Cambia este documento.
