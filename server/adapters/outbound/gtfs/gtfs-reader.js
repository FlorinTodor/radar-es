// Lectura de GTFS estático: descomprime sólo los ficheros pedidos (el stop_times de
// Cercanías ocupa 290 MB: ese se lee por trozos) y recorre los CSV fila a fila.
import { Readable } from 'node:stream';
import { createInflateRaw, inflateRaw } from 'node:zlib';
import { promisify } from 'node:util';

const inflate = promisify(inflateRaw);
const CHUNK_BYTES = 1 << 20;

/**
 * Tope de lo que se descomprime de un GTFS en una misma lectura, sumando todas las llamadas a openGtfs
 * (y a csvColumnsStreamed con `budget`) que comparten presupuesto: parseSchedule descomprime los ficheros
 * pequeños y lee por trozos stop_times.txt y shapes.txt, y los trazados y las estaciones de una red, dos. Sin él, un ZIP de ~1 MB se inflaba a más de
 * 1 GB y el contenedor (1 GB) caía en cada arranque mientras la copia siguiera en data/cache.
 * El mayor GTFS real entero es el de Cercanías (292 MB descomprimidos en noviembre de 2026, 316 MB
 * semanas antes), y lo más que se lee de verdad en una lectura son 91 MB (el horario de Villavesas):
 * 384 MB dejan pasar los dos con holgura y, sumados al pico del arranque (~350 MB en un hilo, ~530 MB
 * con dos), caben en el contenedor.
 */
export const MAX_GTFS_BYTES = 384 * 1024 * 1024;

/**
 * Presupuesto de descompresión de una lectura: quien llama varias veces a openGtfs con el mismo ZIP le
 * pasa a todas el mismo, para que el tope sea de la suma y no de cada llamada.
 *   const budget = gtfsBudget();
 *   const f = await openGtfs(zip, ['trips.txt'], budget);
 *   const g = await openGtfs(zip, ['stop_times.txt'], budget);
 */
export const gtfsBudget = (bytes = MAX_GTFS_BYTES) => ({ left: bytes });

/**
 * Ritmo para los bucles largos (un stop_times de millones de filas): tras cada ~20 ms de trabajo
 * cede el hilo un instante para que el servidor siga atendiendo peticiones. Sin esto, al arrancar
 * o al cambiar de día dejaba de responder durante minutos y el chequeo de salud lo daba por caído.
 *   const pace = createPacer();
 *   for (const row of csvRows(bytes)) { if (pace.due()) await pace.pause(); … }
 */
export function createPacer(sliceMs = 20) {
  let last = performance.now();
  let n = 0;
  return {
    due: () => (++n & 63) === 0 && performance.now() - last >= sliceMs,
    pause: () => new Promise((resolve) => setImmediate(() => {
      last = performance.now();
      resolve();
    })),
  };
}

/**
 * Descomprime los ficheros pedidos con zlib asíncrono, en los hilos de libuv y no en el principal:
 * descomprimir de golpe un GTFS de 20 MB dejaba el servidor sin responder medio segundo.
 * - Cada fichero se descomprime en un solo bloque del tamaño final que dice el ZIP: con los bloques
 *   de 16 KB por defecto, zlib juntaba al final dos copias (el stop_times de Cercanías son 290 MB)
 *   y dejaba la memoria fragmentada: el pico subía de ~580 a ~920 MB.
 * - Uno detrás de otro, no a la vez: así sólo hay un fichero grande en memoria a medio hacer.
 * - Antes de descomprimir nada se comprueba todo el ZIP, para que un fichero dañado sea un error
 *   normal (que quien llama registra) y no una promesa rechazada sin dueño que tumbe el proceso.
 * - También antes, lo que declaran los ficheros pedidos se descuenta de `budget` (gtfsBudget): si no
 *   cabe, error. Y ningún fichero puede dar más de lo que declara, así que el presupuesto se cumple.
 * - Los ZIP64 (tamaños o posiciones que no caben en 32 bits) dan error: ningún GTFS lo necesita (el
 *   mayor ZIP son 18 MB) y por ahí se descomprimía con fflate lo que dijera el ZIP, sin tope.
 * @param {Uint8Array} zipBytes
 * @param {string[]} files
 * @param {{ left: number }} [budget]  lo que queda por descomprimir en esta lectura (se descuenta)
 * @returns {Promise<Record<string, Uint8Array>>} nombre de fichero → contenido
 */
export async function openGtfs(zipBytes, files, budget = gtfsBudget()) {
  const zip = Buffer.from(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const entries = centralDirectory(zip);
  if (!entries) throw new Error('es un ZIP64: ningún GTFS lo necesita y no se lee');
  const wanted = entries.filter((e) => files.includes(e.name)).map((e) => withData(zip, e));
  for (const e of wanted) {
    const size = e.method === 0 ? e.size : e.usize;
    if (size > budget.left) throw new Error(`${e.name}: el GTFS pasa del tope de ${MAX_GTFS_BYTES / 1048576} MB descomprimidos por lectura`);
    budget.left -= size;
  }
  const out = {};
  for (const e of wanted) {
    if (e.method === 0) {
      out[e.name] = e.data;
      continue;
    }
    try {
      out[e.name] = await inflate(e.data, { chunkSize: Math.min(Math.max(e.usize, MIN_CHUNK), MAX_CHUNK), maxOutputLength: Math.max(e.usize, 1) });
    } catch (err) {
      if (err.code === 'ERR_BUFFER_TOO_LARGE') throw new Error(`${e.name}: da más de lo que declara el ZIP (${e.usize} bytes)`);
      throw err;
    }
  }
  return out;
}

/**
 * Fecha del fichero más reciente del ZIP, como «AAAA-MM-DDThh:mm:ss» en la hora local de quien lo generó
 * (el formato ZIP no guarda la zona). Sirve de fecha de actualización de un GTFS que no la trae. null si no se sabe.
 * @param {Uint8Array} zipBytes
 */
export function zipLocalDate(zipBytes) {
  const zip = Buffer.from(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const pad = (n) => String(n).padStart(2, '0');
  const dates = (centralDirectory(zip) ?? [])
    .filter((e) => e.dosDate)
    .map(({ dosDate: d, dosTime: t }) => `${1980 + (d >> 9)}-${pad((d >> 5) & 15)}-${pad(d & 31)}T${pad(t >> 11)}:${pad((t >> 5) & 63)}:${pad((t & 31) * 2)}`);
  return dates.length ? dates.sort().at(-1) : null;
}

/** Entrada del ZIP con sus datos comprimidos (`data`), comprobando que el ZIP no esté dañado. */
function withData(zip, e) {
  if (e.method !== 0 && e.method !== 8) throw new Error(`${e.name}: compresión ${e.method} no soportada`);
  if (e.offset + 30 > zip.length || zip.readUInt32LE(e.offset) !== 0x04034b50) throw new Error(`${e.name}: cabecera local del ZIP dañada`);
  const start = e.offset + 30 + zip.readUInt16LE(e.offset + 26) + zip.readUInt16LE(e.offset + 28);
  if (start + e.size > zip.length) throw new Error(`${e.name}: el ZIP está cortado`);
  return { ...e, data: zip.subarray(start, start + e.size) };
}

/**
 * Como csvColumns, pero leyendo `name` del ZIP por trozos de 256 KB en vez de descomprimirlo entero:
 * el stop_times de Cercanías son 290 MB y así sólo hay un trozo en memoria. Entre trozo y trozo el
 * hilo queda libre. Los ZIP64 no se pueden leer así (da error).
 *   for await (const [tripId, stopId] of csvColumnsStreamed(zip, 'stop_times.txt', ['trip_id', 'stop_id'])) …
 * - Con `budget` (gtfsBudget), lo que declara el fichero cuenta en el tope de la lectura, como en openGtfs,
 *   y tampoco puede dar más de lo que declara. Sin él, el tope es de 512 MB.
 * - Con `optional`, un fichero que no está en el ZIP no da ninguna fila (sin él, error).
 * @param {Uint8Array} zipBytes
 * @param {string} name
 * @param {string[]} fields
 * @param {{ budget?: { left: number }, optional?: boolean }} [options]
 * @returns {AsyncGenerator<string[]>}
 */
export async function* csvColumnsStreamed(zipBytes, name, fields, { budget = null, optional = false } = {}) {
  const zip = Buffer.from(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const entries = centralDirectory(zip);
  const entry = entries?.find((e) => e.name === name);
  if (!entry) {
    if (entries && optional) return;
    throw new Error(`${name}: no está en el ZIP (o es un ZIP64)`);
  }
  const declared = entry.method === 0 ? entry.size : entry.usize;
  if (budget) {
    if (declared > budget.left) throw new Error(`${name}: el GTFS pasa del tope de ${MAX_GTFS_BYTES / 1048576} MB descomprimidos por lectura`);
    budget.left -= declared;
  }
  const { data, method } = withData(zip, entry);
  const state = { pick: () => fields };
  const decoder = new TextDecoder('utf-8');
  let rest = '';
  let total = 0;
  for await (const chunk of method === 0 ? slices(data, CHUNK_BYTES) : data.length ? inflating(data) : []) {
    total += chunk.length;
    if (total > MAX_CHUNK) throw new Error(`${name}: pasa de 512 MB descomprimido`);
    if (budget && total > declared) throw new Error(`${name}: da más de lo que declara el ZIP (${declared} bytes)`);
    const text = rest + decoder.decode(chunk, { stream: true });
    const cut = text.lastIndexOf('\n') + 1;
    rest = text.slice(cut);
    if (cut) yield* rowsOf(text.slice(0, cut), state);
  }
  rest += decoder.decode();
  if (rest) yield* rowsOf(`${rest}\n`, state);
}

function* slices(data, size) {
  for (let off = 0; off < data.length; off += size) yield data.subarray(off, off + size);
}

/** Datos descomprimidos poco a poco: lo comprimido entra de 64 KB en 64 KB y zlib no coge más hasta
 * que se ha leído lo anterior, así que no se adelanta a la lectura. */
function inflating(data) {
  const inflater = createInflateRaw({ chunkSize: 256 * 1024 });
  Readable.from(slices(data, 64 * 1024), { objectMode: false }).pipe(inflater);
  return inflater;
}

// El tamaño descomprimido lo declara el propio ZIP. En openGtfs, un fichero que da más de lo que
// declara es un error y la suma de lo declarado tiene su tope (MAX_GTFS_BYTES); al leer por trozos
// (csvColumnsStreamed) sólo hay un trozo en memoria, y ningún fichero puede pasar de 512 MB
// descomprimido: un ZIP malicioso (bomba de descompresión) da error.
const MIN_CHUNK = 64 * 1024;
const MAX_CHUNK = 512 * 1024 * 1024;

/** Entradas del directorio central ({ name, method, size, usize, offset }), o null si es ZIP64. */
function centralDirectory(zip) {
  let end = -1; // registro de fin: en los últimos 22 bytes más un comentario de hasta 64 KB
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('el fichero no es un ZIP');
  const count = zip.readUInt16LE(end + 10);
  let p = zip.readUInt32LE(end + 16);
  if (count === 0xffff || p === 0xffffffff) return null;
  const out = [];
  for (let k = 0; k < count; k++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('directorio del ZIP dañado');
    const size = zip.readUInt32LE(p + 20);
    const usize = zip.readUInt32LE(p + 24);
    const offset = zip.readUInt32LE(p + 42);
    if (size === 0xffffffff || usize === 0xffffffff || offset === 0xffffffff) return null;
    const nameLength = zip.readUInt16LE(p + 28);
    out.push({
      name: zip.toString('utf8', p + 46, p + 46 + nameLength).split('/').pop(), method: zip.readUInt16LE(p + 10), size, usize, offset,
      dosTime: zip.readUInt16LE(p + 12), dosDate: zip.readUInt16LE(p + 14),
    });
    p += 46 + nameLength + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  return out;
}

/** Celdas de una línea con comillas, carácter a carácter. */
function parseQuotedLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c !== '"') cur += c;
      else if (line[i + 1] === '"') { cur += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

/** Texto de un fichero UTF-8 en trozos de ~1 MB que acaban en salto de línea: pasar de golpe a una
 * sola cadena un stop_times de 100 MB dispararía el pico de memoria al cargar los horarios grandes. */
function* textChunks(bytes) {
  const decoder = new TextDecoder('utf-8');
  let rest = '';
  for (let off = 0; off < bytes.length; off += CHUNK_BYTES) {
    const end = Math.min(off + CHUNK_BYTES, bytes.length);
    const text = rest + decoder.decode(bytes.subarray(off, end), { stream: end < bytes.length });
    const cut = text.lastIndexOf('\n') + 1;
    if (cut) yield text.slice(0, cut);
    rest = text.slice(cut);
  }
  if (rest) yield `${rest}\n`;
}

// Todos los espacios que quita String.prototype.trim son < 33 o >= 0xA0: si la cadena no empieza ni
// acaba por uno de esos códigos, no hay nada que recortar (y casi nunca lo hay).
const isSpace = (code) => code <= 32 || code >= 0xa0;
const trimCell = (s) => (s.length && (isSpace(s.charCodeAt(0)) || isSpace(s.charCodeAt(s.length - 1))) ? s.trim() : s);

/**
 * Recorre un CSV y da, por cada fila, un array con las columnas que pide `pick(cabecera)`, recortadas.
 * Leer un horario es sobre todo esto (millones de filas de stop_times), así que no se crea una cadena
 * por línea ni por celda: sólo las de las columnas pedidas, cortadas directamente del trozo de texto.
 * Las líneas con comillas van por el analizador lento, carácter a carácter.
 */
function* columns(bytes, pick) {
  if (!bytes) return;
  const state = { pick };
  for (const text of textChunks(bytes)) yield* rowsOf(text, state);
}

/** Filas de un trozo de texto que acaba en salto de línea. `state` guarda la cabecera de un trozo al siguiente. */
function* rowsOf(text, state) {
  let quote = text.indexOf('"'); // próxima comilla del trozo (-1: ninguna)
  for (let from = 0, nl = text.indexOf('\n'); nl !== -1; from = nl + 1, nl = text.indexOf('\n', from)) {
    let start = from;
    const end = nl > start && text.charCodeAt(nl - 1) === 13 ? nl - 1 : nl;
    if (!state.slot && text.charCodeAt(start) === 0xfeff) start++;
    if (end === start || (isSpace(text.charCodeAt(start)) && !text.slice(start, end).trim())) continue;
    if (quote !== -1 && quote < start) quote = text.indexOf('"', start);
    const quoted = quote !== -1 && quote < end;
    if (!state.slot) {
      const line = text.slice(start, end);
      const header = (quoted ? parseQuotedLine(line) : line.split(',')).map(trimCell);
      const wanted = state.pick(header);
      // template: fila vacía, '' en las columnas pedidas que trae el fichero y undefined en las que no;
      // slot: columna del fichero → posición en la fila (-1: no se pide); lastCol: la última que hace falta leer.
      state.template = wanted.map((name) => (header.includes(name) ? '' : undefined));
      state.slot = new Int32Array(header.length).fill(-1);
      state.lastCol = -1;
      // Con columnas repetidas manda la última, como cuando cada fila era un objeto.
      wanted.forEach((name, i) => {
        const col = header.lastIndexOf(name);
        if (col >= 0) state.slot[col] = i;
        state.lastCol = Math.max(state.lastCol, col);
      });
      continue;
    }
    const { slot, lastCol } = state;
    const row = state.template.slice();
    if (quoted) {
      const cells = parseQuotedLine(text.slice(start, end));
      for (let c = 0; c <= lastCol && c < cells.length; c++) if (slot[c] >= 0) row[slot[c]] = trimCell(cells[c]);
    } else {
      for (let c = 0, p = start; c <= lastCol; c++) {
        let q = text.indexOf(',', p);
        if (q === -1 || q > end) q = end;
        if (slot[c] >= 0) row[slot[c]] = trimCell(text.slice(p, q));
        if (q === end) break;
        p = q + 1;
      }
    }
    yield row;
  }
}

/**
 * Copia propia de una cadena. Las celdas de csvColumns son trozos (SlicedString de V8) del texto
 * del que salen: guardar una sola mantiene vivo en memoria todo su bloque de 1 MB. Al concatenar
 * y volver a cortar, V8 aplana la cadena en una nueva y el bloque queda libre.
 * @param {string} s
 */
export const own = (s) => (s ? `${s} `.slice(0, -1) : s);

/**
 * Filas de un CSV GTFS como arrays con las columnas `fields`, en ese orden y recortadas: '' si la
 * fila no llega a esa columna, undefined si el fichero no la trae (igual que las claves de csvRows).
 * Es la forma rápida para los ficheros grandes:
 *   for (const [tripId, stopId] of csvColumns(bytes, ['trip_id', 'stop_id'])) …
 * Las celdas que se vayan a guardar más allá del bucle, con own().
 * @param {Uint8Array|undefined} bytes
 * @param {string[]} fields
 * @returns {Generator<string[]>}
 */
export function csvColumns(bytes, fields) {
  return columns(bytes, () => fields);
}

/** Filas de un CSV GTFS como objetos, con claves y valores recortados (Renfe deja espacios). Los
 * valores son copias propias: se pueden guardar sin retener el texto del fichero. */
export function* csvRows(bytes) {
  let keys = null;
  for (const values of columns(bytes, (header) => (keys = header))) {
    const row = {};
    for (let i = 0; i < keys.length; i++) row[keys[i]] = own(values[i]);
    yield row;
  }
}
