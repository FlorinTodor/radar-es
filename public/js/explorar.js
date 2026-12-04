// La página «Explorar» (/explorar y /en/explore): todo lo que tiene Radar España además del mapa, y arriba el mapa
// pequeño que vuelve al mapa en directo (minimapa.js). Cada página está escrita en su idioma: lo que pinta este script
// (las atribuciones del mapa pequeño) va en el de la página, no en el guardado de la web.
import { useLang } from './i18n.js';
import { miniMap, miniMapCredits } from './minimapa.js';
import { markSeen } from './novedades.js';

/** El enlace al bot de Telegram, si el servidor tiene uno (lo dice /api/about); si no, null. */
export function telegramUrl(about) {
  const bot = about?.telegram?.bot;
  return typeof bot === 'string' && /^\w{5,32}$/.test(bot) ? `https://t.me/${bot}` : null;
}

if (typeof document !== 'undefined' && document.getElementById('minimapa-mapa')) {
  // El idioma de la página por su dirección (i18n.js ya habrá cambiado <html lang> si la web se guardó en el otro).
  const pageLang = location.pathname.startsWith('/en/') ? 'en' : 'es';
  await useLang(pageLang);
  document.documentElement.lang = pageLang;

  markSeen(); // el punto del botón «Explorar» del mapa ya no sale hasta la próxima novedad
  const credits = document.getElementById('minimapa-creditos');
  if (credits) credits.innerHTML = miniMapCredits(); // después de useLang: el enlace a las fuentes, en su idioma
  miniMap(document.getElementById('minimapa-mapa'));

  // La tarjeta del bot sólo sale si el servidor tiene bot (en el entorno de pruebas, por ejemplo, no lo tiene).
  const card = document.getElementById('explorar-telegram'); // el <li>: oculto, no deja un hueco en la lista
  fetch('/api/about')
    .then((res) => (res.ok ? res.json() : null))
    .then((about) => {
      const url = telegramUrl(about);
      const link = card?.querySelector('a');
      if (link && url) {
        link.href = url;
        card.hidden = false;
      }
    })
    .catch(() => { /* sin servidor: sin tarjeta */ });
}
