// Lo que se podría pedir a Renfe por un retraso (server/domain/indemnizacion.js), en palabras: para la ficha de un tren
// (map.js) y para la página que lo explica (indemnizacion.js). Siempre en condicional y «si llega así»: lo que cuenta es
// el retraso al llegar a la estación de destino del billete, el radar sólo sabe el de ahora, y no sabe su causa (que
// puede dejarlo fuera).
import { PAGE_PATH } from '../../server/domain/indemnizacion.js';
import { esc } from './format.js';
import { lang, t } from './i18n.js';

/** La página que lo explica, en el idioma de la web. */
export const compensationPath = () => PAGE_PATH[lang()] ?? PAGE_PATH.es;

/**
 * En corto, lo que se podría pedir: «el 50 % del billete», «viaje gratis (Devolución Exprés)», «al menos el 25 % (mínimo
 * de la UE)» o «el 50 % del billete o un viaje gratis (Devolució Xpress)».
 */
export function shareText(c) {
  const { reached: s, rule: r, alternative: alt } = c;
  if (s.free) return t('viaje gratis ({name})', { name: s.free });
  if (r.minimum) return t('al menos el {share} % (mínimo de la UE)', { share: s.share });
  return alt ? t('el {share} % del billete o un viaje gratis ({name})', { share: s.share, name: alt.free }) : t('el {share} % del billete', { share: s.share });
}

/** La frase entera: «Si llega así a tu destino, podrías pedir a Renfe el 50 % del billete (aprox.; depende de la causa del retraso)». */
export function compensationText(c) {
  const { reached: s, rule: r, alternative: alt } = c;
  if (s.free) return t('Si llega así a tu destino, podrías pedir a {who} un viaje gratis ({name}) (aprox.; depende de la causa del retraso)', { who: r.who, name: s.free });
  if (r.minimum) {
    return t('Si llega así a tu destino, podrías pedir a {who} al menos el {share} % del billete (mínimo de la UE; aprox.; depende de la causa del retraso)', { who: r.who, share: s.share });
  }
  return alt
    ? t('Si llega así a tu destino, podrías pedir a {who} el {share} % del billete o, en su lugar, un viaje gratis ({name}) (aprox.; depende de la causa del retraso)', { who: r.who, share: s.share, name: alt.free })
    : t('Si llega así a tu destino, podrías pedir a {who} el {share} % del billete (aprox.; depende de la causa del retraso)', { who: r.who, share: s.share });
}

/** El escalón siguiente: «con 91 min o más, el 100 %»; '' si no hay. */
export function nextStepText(c) {
  const n = c.next;
  if (!n || n.free) return '';
  return c.rule.minimum ? t('con {n} min o más, al menos el {share} %', { n: n.min, share: n.share }) : t('con {n} min o más, el {share} %', { n: n.min, share: n.share });
}

/** Lo que va en la ficha del tren: la frase, el escalón siguiente, que cuenta el retraso al llegar y el enlace a la página. */
export function compensationHtml(c) {
  const next = nextStepText(c);
  return `${esc(compensationText(c))}${next ? `; ${esc(next)}` : ''}.`
    + `<span class="comp-note">${esc(t('Cuenta el retraso al llegar a la estación de destino de tu billete, no el de ahora.'))} `
    + `<a href="${compensationPath()}">${esc(t('Cómo funciona'))}</a></span>`;
}
