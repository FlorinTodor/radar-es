// El resumen de la puntualidad de cada mes cerrado (domain/puntualidad-mes.js), un JSON por mes en
// data/puntualidad-meses/. No se borran: pesan unas decenas de kB y son lo único que queda de un mes cuando la
// puntualidad de cada día ya no se guarda (domain/puntualidad.js guarda sus últimos días). Se escribe de golpe
// (writeFileAtomic): durante un relevo hay dos servidores con la misma carpeta y ninguno debe leer uno a medio escribir.
import { mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { writeFileAtomic } from '../http/file-cache.js';

const FILE = /^(\d{4}-(?:0[1-9]|1[0-2]))\.json$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
// Uno normal pesa unos 40 kB: uno mucho mayor no es nuestro.
const MAX_BYTES = 4 * 1024 * 1024;

/**
 * @param {{ dir: URL, log: import('../../../application/ports.js').LoggerPort }} deps
 * @returns {import('../../../application/ports.js').MonthStorePort}
 */
export function createMonthStore({ dir, log }) {
  const fileOf = (month) => new URL(`${month}.json`, dir);
  return {
    async load(month) {
      if (!MONTH.test(month ?? '')) return null;
      try {
        if ((await stat(fileOf(month))).size > MAX_BYTES) {
          log.warn(`[puntualidad] el resumen de ${month} es demasiado grande para leerlo`);
          return null;
        }
        return JSON.parse(await readFile(fileOf(month), 'utf8'));
      } catch (err) {
        if (err.code !== 'ENOENT') log.warn(`[puntualidad] no se pudo leer el resumen de ${month}: ${err.message}`);
        return null;
      }
    },

    /** @returns {Promise<boolean>} si se ha guardado */
    async save(summary) {
      if (!MONTH.test(summary?.month ?? '')) return false;
      try {
        await mkdir(dir, { recursive: true });
        await writeFileAtomic(fileOf(summary.month), JSON.stringify(summary));
        return true;
      } catch (err) {
        log.warn(`[puntualidad] no se pudo guardar el resumen de ${summary.month}: ${err.message}`);
        return false;
      }
    },

    async months() {
      try {
        return (await readdir(dir)).map((n) => FILE.exec(n)?.[1]).filter(Boolean).sort();
      } catch (err) {
        if (err.code !== 'ENOENT') log.warn(`[puntualidad] ${err.message}`);
        return [];
      }
    },
  };
}
