// Las páginas de la puntualidad del mes las escribe el servidor en cada idioma (/puntualidad… y /en/punctuality…, ver
// server/adapters/inbound/http/puntualidad-page.js). El interruptor ES/EN es un enlace a la otra: aquí sólo se guarda lo
// elegido, como en el resto de la web (i18n.js), y quien ya eligió el otro idioma va a su página.
const KEY = 'radar-es:idioma';
const page = document.documentElement.lang === 'en' ? 'en' : 'es';

const read = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // almacenamiento bloqueado: se queda en esta
  }
};
const store = (lang) => {
  try {
    localStorage.setItem(KEY, lang);
  } catch { /* almacenamiento bloqueado: sólo esta vez */ }
};

const other = document.querySelector(`.lang-switch a[data-lang="${page === 'en' ? 'es' : 'en'}"]`);
const asked = new URLSearchParams(location.search).get('lang');
if (asked === 'es' || asked === 'en') store(asked);
const wanted = asked ?? read();
if ((wanted === 'es' || wanted === 'en') && wanted !== page && other) location.replace(other.href);

for (const a of document.querySelectorAll('.lang-switch a[data-lang]')) a.addEventListener('click', () => store(a.dataset.lang));
