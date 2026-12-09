/* Cookie consent for minecraft.lockhead.cloud.
 * Stores the choice in localStorage under "lckhd_consent" ("granted" or "denied").
 * Dispatches a "lckhd:consent" window event on change. No analytics run before consent;
 * the Flutter app reads the same key before it starts Dash0 RUM. */
(function () {
  var KEY = 'lckhd_consent';
  function read() {
    try { return window.localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function write(value) {
    try { window.localStorage.setItem(KEY, value); } catch (e) { /* storage unavailable */ }
    window.dispatchEvent(new CustomEvent('lckhd:consent', { detail: { analytics: value === 'granted' } }));
  }
  window.lckhdConsent = { get: read, set: write };

  var isApp = window.location.pathname.indexOf('/app/') === 0;

  function build(previous) {
    if (document.getElementById('consent-banner')) return;
    var bar = document.createElement('div');
    bar.id = 'consent-banner';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', 'Privacy choices');
    var p = document.createElement('p');
    p.appendChild(document.createTextNode('We would like to send anonymous diagnostics (errors, page views, performance) to our processor Dash0 to keep the app reliable. No advertising, no tracking across sites. '));
    var link = document.createElement('a');
    link.href = '/privacy/';
    link.textContent = 'Privacy policy';
    p.appendChild(link);
    var accept = document.createElement('button');
    accept.id = 'consent-accept';
    accept.type = 'button';
    accept.textContent = 'Accept';
    var reject = document.createElement('button');
    reject.id = 'consent-reject';
    reject.type = 'button';
    reject.textContent = 'Reject';
    function choose(value) {
      write(value);
      bar.remove();
      // The app starts diagnostics only at launch, so reload when the choice changes.
      if (isApp && value !== previous && (value === 'granted' || previous === 'granted')) window.location.reload();
    }
    accept.addEventListener('click', function () { choose('granted'); });
    reject.addEventListener('click', function () { choose('denied'); });
    bar.appendChild(p);
    bar.appendChild(reject);
    bar.appendChild(accept);
    document.body.appendChild(bar);
  }
  // Withdrawal: reopen the banner so the visitor can change the stored choice.
  function reopen() {
    var previous = read();
    try { window.localStorage.removeItem(KEY); } catch (e) { /* storage unavailable */ }
    build(previous);
  }
  window.lckhdConsent.reopen = reopen;

  function init() {
    if (!read()) build(null);
    var links = document.querySelectorAll('[data-consent-settings]');
    for (var i = 0; i < links.length; i++) {
      links[i].addEventListener('click', function (e) { e.preventDefault(); reopen(); });
    }
    if (isApp) {
      // The Flutter page does not load style.css, so ship the minimal rules here.
      var st = document.createElement('style');
      st.textContent = '#consent-banner{position:fixed;left:0;right:0;bottom:0;background:#fff;color:#222;border-top:3px solid #2e7d32;padding:12px 16px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;z-index:2147483647;font:14px sans-serif}#consent-banner p{margin:0;flex:1 1 280px}#consent-banner button{font:inherit;padding:6px 14px;border-radius:6px;border:2px solid #2e7d32;background:#fff;cursor:pointer}#consent-accept{background:#2e7d32!important;color:#fff}';
      document.head.appendChild(st);
      // The Flutter page has no footer, so offer a small persistent entry point.
      var btn = document.createElement('button');
      btn.id = 'consent-settings';
      btn.type = 'button';
      btn.textContent = 'Privacy settings';
      btn.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:2147483646;font:12px sans-serif;padding:4px 8px;border-radius:4px;border:1px solid #888;background:rgba(255,255,255,.85);color:#333;cursor:pointer;opacity:.7';
      btn.addEventListener('click', reopen);
      document.body.appendChild(btn);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
