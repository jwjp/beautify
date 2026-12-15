import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import App from './App';
import { parseRoute } from './pages';
import './styles.css';
import './comparison.css';

const base = import.meta.env.BASE_URL;
const root = document.getElementById('root')!;
// Hydration resets the text area, so anything typed or pasted while the page was loading is handed over.
const field = root.querySelector('textarea');
const earlyInput = field && field.value !== field.defaultValue ? field.value : undefined;
const app = <StrictMode><App route={parseRoute(location.pathname, base)} earlyInput={earlyInput} /></StrictMode>;

// Built pages contain the rendered app; the dev server starts with an empty root.
if (root.firstElementChild) hydrateRoot(root, app);
else createRoot(root).render(app);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register(`${base}sw.js`).catch(() => { /* works online without it */ }); });
}
