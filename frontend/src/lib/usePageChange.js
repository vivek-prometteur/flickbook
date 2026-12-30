import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router';

/** Moves the focus to the page's <main> (AppLayout), when what had it is gone. */
export function focusMain() {
  document.getElementById('main')?.focus({ preventScroll: true });
}

/**
 * What a browser does by itself when a new page loads: starts at its top and moves the focus
 * there, so that the keyboard and screen readers do not stay on a link that is gone. Not for a
 * change of filters only (same path). On Back the browser restores the scroll position.
 */
export function usePageChange() {
  const { pathname } = useLocation();
  const isBack = useNavigationType() === 'POP';
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (!isBack) window.scrollTo(0, 0);
    // A page may have put the focus in a field already; the admin menu keeps it.
    if (!document.activeElement?.closest('#main')) focusMain();
  }, [pathname, isBack]);
}
