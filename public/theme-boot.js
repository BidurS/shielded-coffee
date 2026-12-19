// Apply the saved theme before first paint (no flash). An external file, not an inline script, so
// the pages' Content-Security-Policy needs no 'unsafe-inline' and no hashes (public/_headers).
try {
  // The embedded button takes ?theme= (and ?density=) from its own address instead of this origin's
  // saved choice; on a hash-routed build the query sits inside the hash route (/#/embed/coffee?theme=dark#…).
  var l = location, e = /^\/embed\//.test(l.pathname) || /^#\/embed\//.test(l.hash);
  var q = e ? new URLSearchParams(l.search || (l.hash.split('?')[1] || '').split('#')[0]) : null;
  var t = e ? q.get('theme') : localStorage.getItem('gnoma:theme');
  if (['light', 'dark', 'dim', 'aurora', 'contrast'].indexOf(t) >= 0) document.documentElement.dataset.theme = t;
  if ((e ? q.get('density') : localStorage.getItem('gnoma:density')) === 'compact') document.documentElement.dataset.density = 'compact';
} catch (err) {}
