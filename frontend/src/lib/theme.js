import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router';

// Admin and staff pages are light, every other page is dark. The page decides, not the role.
// Case-insensitive, like the router's own path matching.
const LIGHT_PATHS = /^\/(admin|scan)(\/|$)/i;

/**
 * Puts the theme of `pathname` on <html>, so that dialogs and menus rendered outside the layout
 * get it too. index.html starts dark; main.jsx calls this before the first render.
 * @param {string} pathname
 */
export function applyTheme(pathname) {
  const root = document.documentElement;
  const dark = !LIGHT_PATHS.test(pathname);
  if (root.classList.contains('dark') === dark) return;
  // Without this, buttons fade from the old theme's colours and are unreadable for a moment.
  root.classList.add('theme-switching');
  root.classList.toggle('dark', dark);
  getComputedStyle(root).color; // applies the new colours while transitions are off
  root.classList.remove('theme-switching');
}

/** Keeps the theme in step with the route, before the new page is painted. */
export function useRouteTheme() {
  const { pathname } = useLocation();
  useLayoutEffect(() => applyTheme(pathname), [pathname]);
}
