import { Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';

const system = () => matchMedia('(prefers-color-scheme: light)');
const isLight = () => (document.documentElement.dataset.theme ?? (system().matches ? 'light' : 'dark')) === 'light';

/** Follows the system until it is used. `public/theme.js` applies the saved choice before the page is drawn. */
export function ThemeButton({ label }: { label: string }) {
  const [light, setLight] = useState(false);
  useEffect(() => {
    const update = () => setLight(isLight());
    update();
    const query = system();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  function toggle() {
    const next = isLight() ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    setLight(next === 'light');
    // Choosing what the system uses anyway goes back to following it.
    const matches = (next === 'light') === system().matches;
    try { if (matches) localStorage.removeItem('beautify-theme'); else localStorage.setItem('beautify-theme', next); } catch { /* storage is blocked */ }
    if (matches) delete document.documentElement.dataset.theme;
  }

  return <button className="theme-button" onClick={toggle} aria-label={label} title={label}>{light ? <Moon size={18} /> : <Sun size={18} />}</button>;
}
