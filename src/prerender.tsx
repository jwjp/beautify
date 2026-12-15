import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import App from './App';
import type { Route } from './pages';

export { pageMeta, routePath, routes } from './pages';

export function render(route: Route): string {
  return renderToString(<StrictMode><App route={route} /></StrictMode>);
}
