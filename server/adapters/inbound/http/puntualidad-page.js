// Las páginas de la puntualidad de cada mes (/puntualidad, /puntualidad/AAAA-MM y, en inglés, /en/punctuality…), escritas
// en el servidor con el resumen del mes (domain/puntualidad-mes.js): así los buscadores leen las cifras sin JavaScript.
// Cada idioma tiene su dirección (hreflang), y el interruptor ES/EN lleva a la otra (public/js/puntualidad-mes.js).
// Los nombres (líneas, estaciones, operadores) y las atribuciones van tal cual en los dos idiomas.

import { MIN_FINISHED_SHOWN, monthPath } from '../../../domain/puntualidad-mes.js';

const LOCALE = { es: 'es-ES', en: 'en-GB' };
/** El autor, como en el pie de las páginas estáticas. */
const AUTHOR = 'Florin Emanuel Todor Gliga';

// Frase en español → en inglés. Las variables, entre llaves (las mismas en las dos).
export const EN = {
  'Puntualidad de los trenes en España: el mes, línea a línea': 'Train punctuality in Spain: the month, line by line',
  'Puntualidad de los trenes en {month}': 'Train punctuality in Spain, {month}',
  'Qué parte de los AVE, Alvia, Regionales, Cercanías y Rodalies iban con retraso en {month}, línea a línea y tren a tren, con el tiempo real de Renfe.':
    'How often AVE, Alvia, regional, Cercanías and Rodalies trains ran late in {month}, line by line and train by train, from Renfe’s live data.',
  'Abrir el mapa en directo →': 'Open the live map →',
  'Estás en': 'You are here',
  Puntualidad: 'Punctuality',
  'Del {from} al {to}, según lo que publica Renfe en su tiempo real: qué parte del tiempo iba con retraso cada línea, cuántas veces llegó tarde cada tren de larga y media distancia y qué se canceló.':
    'From {from} to {to}, according to what Renfe publishes in its live data: how much of the time each line was running late, how often each long and medium distance train arrived late and what was cancelled.',
  'El {day}, según lo que publica Renfe en su tiempo real: qué parte del tiempo iba con retraso cada línea, cuántas veces llegó tarde cada tren de larga y media distancia y qué se canceló.':
    'On {day}, according to what Renfe publishes in its live data: how much of the time each line was running late, how often each long and medium distance train arrived late and what was cancelled.',
  'No es la puntualidad oficial: la calcula Radar España con esos datos (ver «Cómo se cuenta»).': 'This is not the official punctuality: Radar España calculates it from that data (see “How it is counted”).',
  'El mes está en curso: cuenta hasta ayer y se actualiza cada día.': 'The month is still running: it counts up to yesterday and is updated every day.',
  'El radar guarda la puntualidad desde el {day}.': 'The radar has been recording punctuality since {day}.',
  'Hasta el {day}, las cifras de Cercanías y Rodalies son aproximadas, algo más altas que las reales: contaban también los minutos de los trenes ya parados en su estación de destino, en los que Renfe sigue sumando retraso. Desde el día siguiente no cuentan.':
    'Up to {day}, the Cercanías and Rodalies figures are approximate and somewhat higher than the real ones: they also counted the minutes of trains already standing at their destination station, during which Renfe keeps adding delay. From the next day on, they do not count.',
  'Todavía no ha acabado ningún día de {month}.': 'No day of {month} has finished yet.',
  'Otros meses': 'Other months',
  'Elegir el mes': 'Choose the month',
  'en curso': 'in progress',
  Resumen: 'Summary',
  'Alta velocidad, larga y media distancia': 'High speed, long and medium distance',
  'Cada servicio de Renfe, de más a menos puntual.': 'Each Renfe service, from most to least punctual.',
  Servicio: 'Service',
  'Lecturas con {late} min o más': 'Readings {late} min or more late',
  'Recorridos que acabaron con {late} min o más': 'Journeys that ended {late} min or more late',
  'Viajes cancelados o con paradas suprimidas': 'Trips cancelled or with skipped stops',
  'Los trenes que más veces llegaron tarde': 'The trains that most often arrived late',
  'Los trenes más puntuales': 'The most punctual trains',
  'Trenes de alta velocidad, larga y media distancia que circularon al menos {n} días del mes. Un día llegó tarde si su último retraso publicado antes de llegar a su destino era de {late} min o más.':
    'High speed, long and medium distance trains that ran on at least {n} days of the month. A day counts as late if its last published delay before reaching its destination was {late} min or more.',
  Tren: 'Train',
  Recorrido: 'Route',
  'Días que circuló': 'Days it ran',
  'Días que llegó con {late} min o más': 'Days it arrived {late} min or more late',
  'Retraso medio al llegar': 'Average arrival delay',
  'Cercanías y Rodalies': 'Cercanías and Rodalies',
  'Las líneas con más retraso': 'The lines with the most delay',
  'Las líneas con menos retraso': 'The lines with the least delay',
  'Líneas con al menos {n} lecturas en el mes.': 'Lines with at least {n} readings in the month.',
  'Por núcleo': 'By network',
  Línea: 'Line',
  Núcleo: 'Network',
  'Cifras aproximadas hasta el {day} (ver arriba).': 'Approximate figures up to {day} (see above).',
  'Más viajes cancelados o con paradas suprimidas': 'Most trips cancelled or with skipped stops',
  'Cómo se cuenta': 'How it is counted',
  'Qué no entra y por qué': 'What is left out and why',
  'Fuentes': 'Sources',
  '{pct} de las lecturas con {late} min o más de retraso': '{pct} of readings {late} min or more late',
  '{n} viajes cancelados o con paradas suprimidas': '{n} trips cancelled or with skipped stops',
  '1 viaje cancelado o con paradas suprimidas': '1 trip cancelled or with skipped stops',
  '{n} de {total} ({pct})': '{n} of {total} ({pct})',
  '{n} min': '{n} min',
  'aprox.': 'approx.',
  'Alta velocidad': 'High speed',
  'Larga distancia': 'Long distance',
  'Media distancia': 'Medium distance',
  'Cercanías / Rodalies': 'Cercanías / Rodalies',
  '<strong>Lecturas</strong>: el radar mira cada minuto el retraso que publica Renfe de cada tren que circula. La parte de esas lecturas con {late} minutos o más de retraso dice cuánto del tiempo iba con retraso una línea. Una lectura con el tren ya parado en su destino no cuenta.':
    '<strong>Readings</strong>: every minute the radar looks at the delay Renfe publishes for each running train. The share of those readings that are {late} minutes or more late tells how much of the time a line was running late. A reading taken when the train is already standing at its destination does not count.',
  '<strong>Llegar tarde</strong>: un tren llega tarde si su último retraso antes de llegar a su destino es de {late} minutos o más. Si deja de publicarse antes de llegar, cuenta su último retraso: el radar no puede distinguirlo.':
    '<strong>Arriving late</strong>: a train arrives late if its last delay before reaching its destination is {late} minutes or more. If it stops being published before arriving, its last delay counts: the radar cannot tell the difference.',
  '<strong>Pocos datos</strong>: una línea entra en las clasificaciones con al menos {samples} lecturas en el mes, y un tren con al menos {days} días en que circuló. Un porcentaje de pocas lecturas no dice nada.':
    '<strong>Not enough data</strong>: a line is ranked with at least {samples} readings in the month, and a train with at least {days} days on which it ran. A percentage from a handful of readings says nothing.',
  '<strong>Cancelaciones</strong>: los viajes que Renfe da como cancelados o con paradas suprimidas en su tiempo real. Cada viaje cuenta una vez al día.':
    '<strong>Cancellations</strong>: the trips Renfe reports as cancelled or with skipped stops in its live data. Each trip counts once a day.',
  '<strong>No es la puntualidad oficial</strong>: estas cifras las calcula Radar España con los datos abiertos de Renfe y los criterios de esta página. Renfe y Adif publican las suyas con sus propios criterios.':
    '<strong>This is not the official punctuality</strong>: these figures are calculated by Radar España from Renfe’s open data, with the criteria on this page. Renfe and Adif publish their own figures with their own criteria.',
  'Iryo y los trenes de mercancías no publican nada en abierto, y Ouigo no publica su retraso: no se puede medir su puntualidad.':
    'Iryo and freight trains publish nothing openly, and Ouigo does not publish its delay: their punctuality cannot be measured.',
  'Tampoco entran los metros, tranvías y autobuses: de muchos no se publica el retraso, y del resto aún no se ha comprobado que se pueda medir igual.':
    'Metro, tram and bus services are not included either: for many of them no delay is published, and for the rest it has not yet been checked that it can be measured in the same way.',
  'Publican su retraso, pero aún no se ha comprobado que se pueda medir igual: {list}.': 'They publish their delay, but it has not yet been checked that it can be measured in the same way: {list}.',
  'Los autobuses de Renfe que sustituyen trenes no entran.': 'Renfe buses replacing trains are not included.',
  'Radar España no es una web oficial ni tiene relación con Renfe: estas cifras las calcula Radar España con los datos abiertos de Renfe, que pueden tener errores o faltar. Las fuentes y sus licencias están en <a href="/legal#fuentes">fuentes y licencias</a>.':
    'Radar España is not an official website and has no connection with Renfe: these figures are calculated by Radar España from Renfe’s open data, which may contain errors or be missing. The sources and their licences are listed under <a href="/legal#fuentes">sources and licences</a> (in Spanish).',
  'Datos modificados: los porcentajes, los recorridos que llegaron tarde y las clasificaciones son cálculos de Radar España a partir de esos datos; Renfe no los publica ni los respalda.':
    'Modified data: the percentages, the late arrivals and the rankings are calculated by Radar España from that data; Renfe neither publishes nor endorses them.',
  'Datos del {from} al {to}.': 'Data from {from} to {to}.',
  'Más información': 'More information',
  'Indemnización por retraso': 'Delay compensation',
  'Mapa en directo': 'Live map',
  'El día en cifras': 'The day in figures',
  'Trenes en tiempo real': 'Live trains',
  'Incidencias y emergencias': 'Incidents and emergencies',
  'Aviso legal, privacidad y fuentes': 'Legal notice, privacy and sources (in Spanish)',
  'Radar España es un proyecto independiente de {author}.': 'Radar España is an independent project by {author}.',
  'Ver en español': 'Ver en español',
  'View in English': 'View in English',
  'Idioma · Language': 'Idioma · Language',
  'Tarjeta de la puntualidad de {month} en Radar España': 'Radar España card for train punctuality in {month}',
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (all, k) => (k in vars ? String(vars[k]) : all));
/** La frase en el idioma de la página, con sus variables (sin escapar: quien la usa decide). */
export const tr = (lang, es, vars = {}) => fill(lang === 'en' ? EN[es] ?? es : es, vars);

function formats(lang) {
  const locale = LOCALE[lang];
  const pct = new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const num = new Intl.NumberFormat(locale);
  const one = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const monthFmt = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const dayFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const fullFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return {
    pct: (share) => (share === null || share === undefined ? '—' : pct.format(share)),
    num: (n) => num.format(n),
    one: (n) => one.format(n),
    month: (m) => monthFmt.format(Date.parse(`${m}-15T12:00:00Z`)),
    day: (iso) => dayFmt.format(Date.parse(`${iso}T12:00:00Z`)),
    fullDay: (iso) => fullFmt.format(Date.parse(`${iso}T12:00:00Z`)),
  };
}

const MODE_LABEL = { av: 'Alta velocidad', ld: 'Larga distancia', md: 'Media distancia', cercanias: 'Cercanías / Rodalies' };

/** Una tabla: cabeceras y filas (cada celda ya en HTML), con data-label para el móvil (ver style.css). */
function table(heads, rows) {
  const head = heads.map((h) => `<th scope="col">${h}</th>`).join('');
  const body = rows.map((cells) => `<tr>${cells.map((c, i) => `<td${i ? ` data-label="${esc(heads[i].replace(/<[^>]+>/g, ''))}"` : ''}>${c}</td>`).join('')}</tr>`).join('');
  return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

/**
 * La página entera.
 * @param {{ summary: object|null, month: string, months: string[], lang?: 'es'|'en', origin: string, general?: boolean,
 *           current?: boolean, card?: string|null, author?: string|null }} o
 *   month: el mes que se enseña; months: los que tienen resumen (para enlazarlos); general: es la página sin mes
 *   (/puntualidad); current: el mes en curso; card: la dirección de su tarjeta (sin ella, la imagen general).
 */
export function renderPunctualityPage({ summary, month, months, lang = 'es', origin, general = false, current = false, card = null, author = AUTHOR }) {
  const t = (es, vars) => tr(lang, es, vars);
  const f = formats(lang);
  const monthName = f.month(month);
  const path = monthPath(lang, general ? null : month);
  const url = `${origin}${path}`;
  const alt = (l) => `${origin}${monthPath(l, general ? null : month)}`;
  const title = general ? `${t('Puntualidad de los trenes en España: el mes, línea a línea')}` : `${t('Puntualidad de los trenes en {month}', { month: monthName })} · Radar España`;
  const description = t('Qué parte de los AVE, Alvia, Regionales, Cercanías y Rodalies iban con retraso en {month}, línea a línea y tren a tren, con el tiempo real de Renfe.', { month: monthName });
  const late = summary?.lateMinutes ?? 5;
  const approxDay = summary?.approxUntil ? f.fullDay(summary.approxUntil) : null;
  const aprox = approxDay ? ` <span class="muted">(${t('aprox.')})</span>` : '';
  const hasData = Boolean(summary && (summary.totals.samples || summary.totals.cancelled));

  const sections = [];
  // Entradilla: qué días y de dónde.
  const lead = [];
  if (summary) {
    // «Del 10 al 30 de noviembre»: el mes sólo al final (un resumen es siempre de un solo mes).
    lead.push(summary.from === summary.to
      ? t('El {day}, según lo que publica Renfe en su tiempo real: qué parte del tiempo iba con retraso cada línea, cuántas veces llegó tarde cada tren de larga y media distancia y qué se canceló.', { day: f.day(summary.to) })
      : t('Del {from} al {to}, según lo que publica Renfe en su tiempo real: qué parte del tiempo iba con retraso cada línea, cuántas veces llegó tarde cada tren de larga y media distancia y qué se canceló.', { from: Number(summary.from.slice(8)), to: f.day(summary.to) }));
  }
  if (summary) lead.push(t('No es la puntualidad oficial: la calcula Radar España con esos datos (ver «Cómo se cuenta»).'));
  if (current) lead.push(t('El mes está en curso: cuenta hasta ayer y se actualiza cada día.'));
  if (summary && !summary.complete && summary.from.slice(0, 7) === month && !summary.from.endsWith('-01')) {
    lead.push(t('El radar guarda la puntualidad desde el {day}.', { day: f.fullDay(summary.from) }));
  }
  const notes = [];
  if (approxDay) notes.push(`<p class="punt-aviso">${esc(t('Hasta el {day}, las cifras de Cercanías y Rodalies son aproximadas, algo más altas que las reales: contaban también los minutos de los trenes ya parados en su estación de destino, en los que Renfe sigue sumando retraso. Desde el día siguiente no cuentan.', { day: approxDay }))}</p>`);

  if (!hasData) {
    sections.push(`<p>${esc(t('Todavía no ha acabado ningún día de {month}.', { month: monthName }))}</p>`);
  } else {
    // Resumen por tipo.
    const order = ['av', 'ld', 'md', 'cercanias'];
    const modes = [...summary.byMode].sort((a, b) => order.indexOf(a.mode) - order.indexOf(b.mode));
    const cancelled = (n) => (n === 1 ? t('1 viaje cancelado o con paradas suprimidas') : t('{n} viajes cancelados o con paradas suprimidas', { n: f.num(n) }));
    sections.push(`<h2 id="resumen">${esc(t('Resumen'))}</h2><ul class="punt-resumen">${modes.map((m) => `<li><strong>${esc(t(MODE_LABEL[m.mode] ?? m.mode))}</strong>: ${esc(t('{pct} de las lecturas con {late} min o más de retraso', { pct: f.pct(m.lateShare), late }))}${m.mode === 'cercanias' ? aprox : ''} · ${esc(cancelled(m.cancelled))}</li>`).join('')}</ul>`);

    // Productos de larga y media distancia.
    if (summary.products.length) {
      sections.push(`<h2 id="larga-distancia">${esc(t('Alta velocidad, larga y media distancia'))}</h2><p>${esc(t('Cada servicio de Renfe, de más a menos puntual.'))}</p>`
        + table([esc(t('Servicio')), esc(t('Lecturas con {late} min o más', { late })), esc(t('Recorridos que acabaron con {late} min o más', { late })), esc(t('Viajes cancelados o con paradas suprimidas'))],
          summary.products.map((p) => [esc(p.line ?? p.name), f.pct(p.lateShare),
            p.finished >= MIN_FINISHED_SHOWN ? esc(t('{n} de {total} ({pct})', { n: f.num(p.finishedLate), total: f.num(p.finished), pct: f.pct(p.finishedLate / p.finished) })) : '—',
            f.num(p.cancelled)])));
    }

    // Trenes.
    const trainRows = (list) => list.map((s) => [esc(s.name), esc([s.origin, s.destination].filter(Boolean).join(' → ')), f.num(s.ran),
      esc(t('{n} de {total} ({pct})', { n: f.num(s.late), total: f.num(s.ran), pct: f.pct(s.lateShare) })), esc(t('{n} min', { n: f.one(s.meanDelay ?? 0) }))]);
    const trainHeads = [esc(t('Tren')), esc(t('Recorrido')), esc(t('Días que circuló')), esc(t('Días que llegó con {late} min o más', { late })), esc(t('Retraso medio al llegar'))];
    const trainNote = `<p class="muted">${esc(t('Trenes de alta velocidad, larga y media distancia que circularon al menos {n} días del mes. Un día llegó tarde si su último retraso publicado antes de llegar a su destino era de {late} min o más.', { n: summary.minTrainDays, late }))}</p>`;
    if (summary.trains.worst.length) sections.push(`<h2 id="trenes-tarde">${esc(t('Los trenes que más veces llegaron tarde'))}</h2>${table(trainHeads, trainRows(summary.trains.worst))}${trainNote}`);
    if (summary.trains.best.length) sections.push(`<h2 id="trenes-puntuales">${esc(t('Los trenes más puntuales'))}</h2>${table(trainHeads, trainRows(summary.trains.best))}${trainNote}`);

    // Cercanías y Rodalies.
    if (summary.nucleos.length) {
      const lineRows = (list, withScope) => list.map((l) => [esc(l.line ?? l.name), ...(withScope ? [esc(l.scope ?? '')] : []), f.pct(l.lateShare), f.num(l.cancelled)]);
      const heads = (withScope) => [esc(t('Línea')), ...(withScope ? [esc(t('Núcleo'))] : []), esc(t('Lecturas con {late} min o más', { late })), esc(t('Viajes cancelados o con paradas suprimidas'))];
      const approxNote = approxDay ? `<p class="muted">${esc(t('Cifras aproximadas hasta el {day} (ver arriba).', { day: approxDay }))}</p>` : '';
      let html = `<h2 id="cercanias">${esc(t('Cercanías y Rodalies'))}</h2>${approxNote}`;
      if (summary.lines.worst.length) html += `<h3>${esc(t('Las líneas con más retraso'))}</h3>${table(heads(true), lineRows(summary.lines.worst, true))}`;
      if (summary.lines.best.length) html += `<h3>${esc(t('Las líneas con menos retraso'))}</h3>${table(heads(true), lineRows(summary.lines.best, true))}`;
      if (summary.lines.ranked) html += `<p class="muted">${esc(t('Líneas con al menos {n} lecturas en el mes.', { n: f.num(summary.minLineSamples) }))}</p>`;
      html += `<h3 id="nucleos">${esc(t('Por núcleo'))}</h3>`;
      for (const n of summary.nucleos) {
        html += `<h4>${esc(n.scope)} · ${esc(t('{pct} de las lecturas con {late} min o más de retraso', { pct: f.pct(n.lateShare), late }))}</h4>${table(heads(false), lineRows(n.lines, false))}`;
      }
      sections.push(html);
    }

    if (summary.mostCancelled.length) {
      sections.push(`<h2 id="cancelaciones">${esc(t('Más viajes cancelados o con paradas suprimidas'))}</h2>`
        + table([esc(t('Línea')), esc(t('Viajes cancelados o con paradas suprimidas'))], summary.mostCancelled.map((l) => [esc(l.name), f.num(l.cancelled)])));
    }
  }

  // Cómo se cuenta, qué no entra y de dónde salen los datos.
  sections.push(`<h2 id="como-se-cuenta">${esc(t('Cómo se cuenta'))}</h2><ul class="dia-notes">${[
    t('<strong>Lecturas</strong>: el radar mira cada minuto el retraso que publica Renfe de cada tren que circula. La parte de esas lecturas con {late} minutos o más de retraso dice cuánto del tiempo iba con retraso una línea. Una lectura con el tren ya parado en su destino no cuenta.', { late }),
    t('<strong>Llegar tarde</strong>: un tren llega tarde si su último retraso antes de llegar a su destino es de {late} minutos o más. Si deja de publicarse antes de llegar, cuenta su último retraso: el radar no puede distinguirlo.', { late }),
    t('<strong>Pocos datos</strong>: una línea entra en las clasificaciones con al menos {samples} lecturas en el mes, y un tren con al menos {days} días en que circuló. Un porcentaje de pocas lecturas no dice nada.',
      { samples: f.num(summary?.minLineSamples ?? 0), days: summary?.minTrainDays ?? 0 }),
    t('<strong>Cancelaciones</strong>: los viajes que Renfe da como cancelados o con paradas suprimidas en su tiempo real. Cada viaje cuenta una vez al día.'),
    t('<strong>No es la puntualidad oficial</strong>: estas cifras las calcula Radar España con los datos abiertos de Renfe y los criterios de esta página. Renfe y Adif publican las suyas con sus propios criterios.'),
  ].map((li) => `<li>${li}</li>`).join('')}</ul>`);
  const excluded = summary?.excluded?.length ? `<li>${esc(t('Publican su retraso, pero aún no se ha comprobado que se pueda medir igual: {list}.', { list: summary.excluded.map((x) => x.name).join(', ') }))}</li>` : '';
  sections.push(`<h2 id="que-no-entra">${esc(t('Qué no entra y por qué'))}</h2><ul class="dia-notes"><li>${esc(t('Iryo y los trenes de mercancías no publican nada en abierto, y Ouigo no publica su retraso: no se puede medir su puntualidad.'))}</li>`
    + `<li>${esc(t('Tampoco entran los metros, tranvías y autobuses: de muchos no se publica el retraso, y del resto aún no se ha comprobado que se pueda medir igual.'))}</li>`
    + `${excluded}<li>${esc(t('Los autobuses de Renfe que sustituyen trenes no entran.'))}</li></ul>`);
  if (summary?.credits?.length) {
    sections.push(`<h2 id="fuentes">${esc(t('Fuentes'))}</h2><p>${summary.credits.map((c) => esc(c)).join('<br>')}</p>`
      + `<p>${esc(t('Datos modificados: los porcentajes, los recorridos que llegaron tarde y las clasificaciones son cálculos de Radar España a partir de esos datos; Renfe no los publica ni los respalda.'))}</p>`
      + `<p class="muted">${esc(t('Datos del {from} al {to}.', { from: f.fullDay(summary.from), to: f.fullDay(summary.to) }))}</p>`);
  }

  // Los demás meses.
  const monthList = months.length > 1 || (general && months.length)
    ? `<nav class="punt-meses" aria-label="${esc(t('Elegir el mes'))}"><strong>${esc(t('Otros meses'))}:</strong> ${[...months].reverse().map((m) => {
      const name = esc(f.month(m));
      const isThis = m === month;
      const label = m === months.at(-1) && current && m === month ? `${name} (${esc(t('en curso'))})` : name;
      return isThis && !general ? `<span aria-current="page">${label}</span>` : `<a href="${monthPath(lang, m)}">${label}</a>`;
    }).join(' · ')}</nav>`
    : '';

  const image = card ? `${origin}${card}` : `${origin}/og.png`;
  const crumbs = general
    ? `<a href="${lang === 'en' ? '/?lang=en' : '/'}">Radar España</a> › ${esc(t('Puntualidad'))}`
    : `<a href="${lang === 'en' ? '/?lang=en' : '/'}">Radar España</a> › <a href="${monthPath(lang)}">${esc(t('Puntualidad'))}</a> › ${esc(monthName)}`;
  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Radar España', item: `${origin}/` },
      { '@type': 'ListItem', position: 2, name: t('Puntualidad'), item: `${origin}${monthPath(lang)}` },
      ...(general ? [] : [{ '@type': 'ListItem', position: 3, name: monthName, item: url }]),
    ],
  };
  const authorLink = author ? `<a href="https://florintodor.dev" rel="author">${esc(author)}</a>` : 'Radar España';
  const home = lang === 'en' ? '/?lang=en' : '/';
  const foot = [
    [home, t('Mapa en directo')], ['/el-dia-en-cifras', t('El día en cifras')], [lang === 'en' ? '/en/live-trains' : '/trenes-en-tiempo-real', t('Trenes en tiempo real')],
    [lang === 'en' ? '/en/incidents-and-emergencies' : '/incidencias-y-emergencias', t('Incidencias y emergencias')],
    [lang === 'en' ? '/en/delay-compensation' : '/indemnizacion-por-retraso', t('Indemnización por retraso')], ['/legal', t('Aviso legal, privacidad y fuentes')],
  ].map(([href, text]) => `<a href="${href}">${esc(text)}</a>`).join(' · ');

  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${esc(url)}">
  <link rel="alternate" hreflang="es" href="${esc(alt('es'))}">
  <link rel="alternate" hreflang="en" href="${esc(alt('en'))}">
  <link rel="alternate" hreflang="x-default" href="${esc(alt('es'))}">
  <meta name="theme-color" content="#1a1a19">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="Radar España">
  <meta property="og:locale" content="${lang === 'en' ? 'en_GB' : 'es_ES'}">
  <meta property="og:title" content="${esc(general ? title : t('Puntualidad de los trenes en {month}', { month: monthName }))}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(url)}">
  <meta property="og:image" content="${esc(image)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  ${card ? `<meta property="og:image:alt" content="${esc(t('Tarjeta de la puntualidad de {month} en Radar España', { month: monthName }))}">` : ''}
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/favicon.ico" sizes="48x48">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="stylesheet" href="/style.css">
  <script type="application/ld+json">${JSON.stringify(breadcrumb).replace(/</g, '\\u003c')}</script>
</head>
<body class="doc">
  <header class="topbar">
    <a class="brand" href="${home}">
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="12" r="5.5" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".6"/><circle cx="12" cy="12" r="2" fill="currentColor"/></svg>
      <span>Radar España</span>
    </a>
    <a class="back" href="${home}">${esc(t('Abrir el mapa en directo →'))}</a>
    <div class="lang-switch" role="group" aria-label="${esc(t('Idioma · Language'))}"><a data-lang="es" lang="es" href="${monthPath('es', general ? null : month)}" title="${esc(tr('es', 'Ver en español'))}"${lang === 'es' ? ' aria-current="page"' : ''}>ES</a><a data-lang="en" lang="en" href="${monthPath('en', general ? null : month)}" title="${esc(tr('en', 'View in English'))}"${lang === 'en' ? ' aria-current="page"' : ''}>EN</a></div>
  </header>

  <main class="doc-body punt">
    <nav class="crumbs" aria-label="${esc(t('Estás en'))}">${crumbs}</nav>
    <h1>${esc(t('Puntualidad de los trenes en {month}', { month: monthName }))}</h1>
    ${lead.length ? `<p class="lead">${esc(lead.join(' '))}</p>` : ''}
    ${notes.join('\n    ')}
    ${monthList}
    ${sections.join('\n    ')}
    <p class="muted">${t('Radar España no es una web oficial ni tiene relación con Renfe: estas cifras las calcula Radar España con los datos abiertos de Renfe, que pueden tener errores o faltar. Las fuentes y sus licencias están en <a href="/legal#fuentes">fuentes y licencias</a>.')}</p>
  </main>

  <footer class="doc-foot">
    <nav aria-label="${esc(t('Más información'))}">${foot}</nav>
    <p class="credit">${t('Radar España es un proyecto independiente de {author}.', { author: authorLink })}</p>
  </footer>

  <script type="module" src="/js/puntualidad-mes.js"></script>
  <script type="module" src="/js/analytics.js"></script>
</body>
</html>
`;
}
