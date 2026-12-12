/* Apply saved theme and language before first paint (avoids a flash). */
try {
  var s = JSON.parse(localStorage.getItem('alsharq-hubs-settings') || '{}'), d = document.documentElement;
  var dark = s.theme === 'dark' || ((!s.theme || s.theme === 'system') && matchMedia('(prefers-color-scheme: dark)').matches);
  d.dataset.theme = dark ? 'dark' : 'light';
  var l = s.lang || ((navigator.language || 'en').slice(0, 2) === 'ar' ? 'ar' : (navigator.language || '').slice(0, 2) === 'tr' ? 'tr' : 'en');
  d.lang = l; d.dir = l === 'ar' ? 'rtl' : 'ltr';
} catch (e) {}
