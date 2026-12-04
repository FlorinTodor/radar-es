// Lo que comparten el mapa en directo (map.js) y el mapa pequeño de «Explorar» (minimapa.js): el mapa base de
// OpenFreeMap, sus etiquetas en español, los iconos que pide y no trae, y las atribuciones que exigen las licencias
// (todas en el mapa en directo; en el pequeño, las de lo que pinta).
// No importa MapLibre: así se puede probar en Node.
import { t } from './i18n.js';

export const STYLE = 'https://tiles.openfreemap.org/styles/dark';

// Iconos que el estilo pide y su sprite no tiene (ver hideMissingBasemapImages). Sólo esos: uno de los
// nuestros que faltara es un error de verdad y tiene que verse.
const BASEMAP_IMAGE = /^(circle-11|wood-pattern)$/;

/**
 * El estilo de OpenFreeMap pide iconos que su sprite no trae («circle-11», el punto de los pueblos y ciudades, que en
 * su sprite se llama «circle_11», y «wood-pattern», la trama de los bosques) y MapLibre avisa en la consola de cada
 * uno. Nunca se han dibujado: se ponen transparentes para que el mapa se vea igual y sin avisos. MapLibre pregunta
 * aquí antes de darlos por perdidos (el evento styleimagemissing llega tarde para los iconos). Los nuestros se añaden
 * al cargar, antes que sus capas: no se tocan.
 */
export function hideMissingBasemapImages(map) {
  map.setMissingStyleImageResolver((id) => {
    if (BASEMAP_IMAGE.test(id) && !map.hasImage(id)) map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
  });
}

/**
 * Textos que exigen las licencias (el resto de atribuciones están en /legal#fuentes), con si tocan a los vehículos. Van tal
 * cual en los dos idiomas: son las fórmulas que pide cada licencia. Sólo se traduce el enlace a /legal. Es una función, y no
 * una lista hecha al cargar, para que salga en el idioma de la página que la pide (la de «Explorar» lo elige después de
 * importar esto).
 * @returns {Array<[string, boolean]>} [texto, ¿de los vehículos?]
 */
function attributions() {
  // La fecha va dentro de la fórmula del IGN, que se queda en español en los dos idiomas: también su fecha.
  const today = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short' }).format(new Date());
  return [
    [`<a href="/legal#fuentes">${t('Fuentes y licencias')}</a>`, true],
    ['Powered by <a href="https://www.transportes.gob.es/" target="_blank" rel="noopener">MITRAMS</a>', true],
    ['Powered by <a href="https://www.crtm.es/" target="_blank" rel="noopener">CRTM</a>', true],
    ['Powered by <a href="https://www.tram.cat/" target="_blank" rel="noopener">TRAM Barcelona</a>', true],
    ['Fuente: TMB', true],
    // Los autobuses de Valladolid: no salen en el mapa pequeño, que no pinta autobuses.
    ['Fuente: AUVASA', false],
    ['Origen de los datos: Renfe Operadora', true],
    ['© Administrador de infraestructuras ferroviarias', true],
    [`Obra derivada de Catálogo de terremotos IGN ${today} · CC-BY 4.0 <a href="https://www.ign.es" target="_blank" rel="noopener">ign.es</a>`, false],
    // Los terremotos pequeños (menos de magnitud 2,6), que el RSS del IGN no trae.
    ['Credit: <a href="https://www.seismicportal.eu" target="_blank" rel="noopener">EMSC-CSEM SeismicPortal</a>', false],
    // Los avisos oficiales que sólo nombran un municipio se sitúan con CartoCiudad (licencia del IGN).
    ['Obra derivada de CartoCiudad 2026 CC-BY 4.0 <a href="https://www.scne.es" target="_blank" rel="noopener">scne.es</a>', false],
    // Las vías del IGN: la capa «Red ferroviaria» (con sus colores invertidos) y los tramos de las líneas y de
    // los vehículos según horario que se rehacen por ellas. Siempre a la vista: las líneas se ven sin la capa.
    // Fórmula de la licencia con el producto y año de la tabla de productos del SCNE (scne.es/tablaProductos.php).
    ['Red ferroviaria y trazados por la vía: Obra derivada de IGR-RT 2026 CC-BY 4.0 <a href="https://www.scne.es" target="_blank" rel="noopener">scne.es</a>', true],
    ['© AEMET', false],
    ['Fuente: DGT', false],
    ['<a href="https://www.gdacs.org" target="_blank" rel="noopener">GDACS</a>', false],
    // La licencia del portal de la Junta pide esta fórmula «en un lugar visible».
    ['Información obtenida del Portal de la Junta de Andalucía', false],
    ['NASA FIRMS', false],
  ];
}

/** Todas: las del mapa en directo, que lo enseña todo. */
export const attribution = () => attributions().map(([text]) => text);

/** Las de los trenes, metros y tranvías: las del mapa pequeño de «Explorar», que sólo pinta eso. */
export const vehicleAttribution = () => attributions().filter(([, vehicles]) => vehicles).map(([text]) => text);

/**
 * La atribución del mapa base, tal y como la da OpenFreeMap (su TileJSON). El mapa en directo la saca del estilo con el
 * control de MapLibre; el pequeño la escribe debajo, sin control.
 */
export const BASEMAP_CREDIT = '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> '
  + '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">&copy; OpenMapTiles</a> '
  + 'Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

// El estilo de OpenFreeMap rotula en inglés (name_en: «Spain», «Castile and León»). Sus teselas traen
// el nombre en español (name:es); si un lugar no lo tiene, el nombre en alfabeto latino y, si no, el local.
const NAME_ES = ['coalesce', ['get', 'name:es'], ['get', 'name:latin'], ['get', 'name']];

export function spanishLabels(map) {
  for (const layer of map.getStyle().layers) {
    const field = layer.type === 'symbol' && layer.layout?.['text-field'];
    if (field && JSON.stringify(field).includes('name_en')) map.setLayoutProperty(layer.id, 'text-field', NAME_ES);
  }
}
