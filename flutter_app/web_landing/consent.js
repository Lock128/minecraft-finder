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

  function build() {
    if (read()) return;
    var isApp = window.location.pathname.indexOf('/app/') === 0;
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
      bar.hidden = true;
      // The app starts diagnostics only at launch, so reload once after opt-in.
      if (isApp && value === 'granted') window.location.reload();
    }
    accept.addEventListener('click', function () { choose('granted'); });
    reject.addEventListener('click', function () { choose('denied'); });
    bar.appendChild(p);
    bar.appendChild(reject);
    bar.appendChild(accept);
    document.body.appendChild(bar);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
