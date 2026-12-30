import { useEffect } from 'react';

const SITE = 'FlickBook';

/**
 * Names the page in the browser tab, the history and for screen readers. Stands next to the <h1>.
 * @param {{ children: string }} props
 */
export function PageTitle({ children }) {
  useEffect(() => {
    document.title = `${children} · ${SITE}`;
    return () => {
      document.title = SITE;
    };
  }, [children]);
  return null;
}
