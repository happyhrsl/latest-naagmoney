(function(){
  try {
    if (window.location.pathname !== '/') return;
    var s = window.location.search || '';
    if (s.indexOf('oauth=') !== -1) return;
    var hasCache = false;
    try { hasCache = !!localStorage.getItem('va_player_cache'); } catch(e) {}
    if (!hasCache) return;

    var st = document.createElement('style');
    st.id = 'nm-app-loading-css';
    st.textContent = 'body>*:not(#nm-app-loading-overlay){visibility:hidden!important}#nm-app-loading-overlay,#nm-app-loading-overlay *{visibility:visible!important}';
    document.head.appendChild(st);

    var spinStyle = document.createElement('style');
    spinStyle.textContent = '@keyframes nmloadspin{to{transform:rotate(360deg)}}';
    document.head.appendChild(spinStyle);

    var d = document.createElement('div');
    d.id = 'nm-app-loading-overlay';
    d.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0a0a0a;color:#e5e7eb;font-family:system-ui,-apple-system,sans-serif;font-size:16px;z-index:2147483647';
    var inner = document.createElement('div');
    inner.style.cssText = 'display:flex;align-items:center;gap:10px';
    var spin = document.createElement('div');
    spin.style.cssText = 'width:18px;height:18px;border:2px solid #444;border-top-color:#fff;border-radius:50%;display:inline-block;animation:nmloadspin 0.8s linear infinite';
    inner.appendChild(spin);
    inner.appendChild(document.createTextNode('Loading...'));
    d.appendChild(inner);

    if (document.body) {
      document.body.appendChild(d);
    } else {
      document.addEventListener('DOMContentLoaded', function(){ document.body.appendChild(d); });
    }

    function removeLoading() {
      var el = document.getElementById('nm-app-loading-overlay');
      if (el) el.remove();
      var css = document.getElementById('nm-app-loading-css');
      if (css) css.remove();
      var ss = document.querySelectorAll('style');
      for (var i = 0; i < ss.length; i++) {
        if (ss[i].textContent && ss[i].textContent.indexOf('nmloadspin') !== -1) ss[i].remove();
      }
    }

    setTimeout(removeLoading, 4000);
  } catch(e) {}
})();
