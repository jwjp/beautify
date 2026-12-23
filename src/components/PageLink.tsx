import type { AnchorHTMLAttributes } from 'react';
import { routePath, type Route } from '../pages';

export const base = import.meta.env.BASE_URL;

/** A real link to a static page that switches without loading; modified clicks open it normally. */
export function PageLink({ to, onOpen, ...rest }: { to: Route; onOpen: () => void } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a {...rest} href={base + routePath(to)} onClick={(event) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpen();
  }} />;
}
