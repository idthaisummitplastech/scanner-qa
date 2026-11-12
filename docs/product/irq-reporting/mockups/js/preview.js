/* Local presentation preference only; never submits or saves business data. */
(() => {
  const selector = document.getElementById('language');
  const storageKey = 'irq-review-language';
  function applyLanguage(locale) {
    const language = locale === 'id' ? 'id' : 'en';
    const strings = window.IRQ_PREVIEW_LOCALES[language];
    document.documentElement.lang = language;
    document.querySelectorAll('[data-i18n]').forEach(element => {
      element.textContent = strings[element.dataset.i18n];
    });
    document.querySelectorAll('[data-i18n-aria]').forEach(element => {
      element.setAttribute('aria-label', strings[element.dataset.i18nAria]);
    });
    document.title = 'System-QGate · ' + strings.guide;
    selector.value = language;
  }
  let saved = 'en';
  try { saved = localStorage.getItem(storageKey) || 'en'; } catch { /* Storage may be unavailable. */ }
  const fromUrl = new URLSearchParams(location.search).get('lang');
  if (fromUrl === 'en' || fromUrl === 'id') saved = fromUrl;
  function updateLinks() {
    // Carry the presentation preference on file:// navigation as well as HTTP.
    document.querySelectorAll('a[href$=".html"], a[href*=".html?lang="]').forEach(link => {
      const target = new URL(link.getAttribute('href'), location.href);
      target.searchParams.set('lang', selector.value);
      link.href = target.href;
    });
  }
  applyLanguage(saved);
  updateLinks();
  selector.addEventListener('change', () => {
    applyLanguage(selector.value);
    updateLinks();
    try { localStorage.setItem(storageKey, selector.value); } catch { /* The page still works. */ }
  });
})();
