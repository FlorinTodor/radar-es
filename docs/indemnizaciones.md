# Indemnización por retraso: qué devuelve Renfe

El radar dice qué parte del billete devolvería Renfe si un tren llegara a su destino con el retraso que lleva
ahora. Sale en cuatro sitios, y en todos es **aproximado**:

- en la ficha del tren, en la fila «Indemnización»;
- en la página que lo explica, con la lista en directo de los trenes que llegarían a un escalón
  (`/indemnizacion-por-retraso` y `/en/delay-compensation`);
- en el aviso de retraso del bot de Telegram;
- en la tarjeta de compartir un tren.

Lo que cuenta es el retraso al llegar a la estación de destino del billete, y el radar sólo sabe el de ahora.
Tampoco sabe la causa del retraso, que puede dejarlo fuera.

## Dónde está

- `server/domain/indemnizacion.js`: las reglas y `compensationFor(v)`. Es dominio puro y también se sirve al
  navegador (`SHARED_DOMAIN_MODULES`).
- `public/js/indemnizacion-texto.js`: los textos de la ficha y de la lista.
- `public/js/indemnizacion.js`: la lista en directo de la página. Lee `/api/live` cada minuto, mientras la página
  está a la vista.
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
- **Cercanías**: 50 % desde 60 min; 100 % con más de 90. En el núcleo de Valencia, además, la Devolución Exprés:
  un billete sencillo gratis con más de 15 min. El núcleo se lee de la clave de la línea del tren.
- **Rodalies**: un viaje gratis (Devolució Xpress) con más de 15 min; 50 % con más de 30 y 100 % con más de 60.
- **AVE Internacional, Trencelta, Avant Exprés y cualquier otro**: sólo el mínimo de la UE, que se enseña como
  «al menos».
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
  Regional por averías u obras y los plazos (desde 24 h tras la llegada y hasta 3 meses).
- Rodalies de Catalunya (Devolució Xpress) y Cercanías de Valencia (Devolución Exprés, se pide en 30 días).
- Ley 9/2025, disposición adicional 31.ª: los 15 y 30 minutos están pendientes de desarrollo y hoy no se aplican.

## Qué no se enseña

- Importes en euros.
- La palabra «automática».
- Los 15 y 30 minutos de la Ley 9/2025 como si ya valieran.
- Que los retrasos por limitaciones de velocidad «no se indemnizan»: el compromiso de Renfe las excluye, pero
  el mínimo de la UE no.

## Al cambiar una regla

1. Cambia `RULES` y `RULES_CHECKED`.
2. Cambia las tablas de las dos páginas y su `lastmod` en el sitemap.
3. Cambia este documento.
