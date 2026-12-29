// Loaded before the page is drawn, so that a chosen theme does not flash the other one first.
try {
  const theme = localStorage.getItem('beautify-theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch { /* storage is blocked */ }
