import { useState } from 'react';

/**
 * Decoration behind a movie's header (A8): its poster, blurred, under a shade that keeps light
 * text readable even on a white poster. Nothing without a poster; the parent's plain colour shows.
 * The parent is `relative isolate overflow-hidden`.
 * @param {{ posterUrl: string | null }} props
 */
export function PosterBackdrop({ posterUrl }) {
  const [failedUrl, setFailedUrl] = useState(null);
  if (!posterUrl || failedUrl === posterUrl) return null;
  return (
    <div aria-hidden="true" className="absolute inset-0 -z-10">
      <img
        src={posterUrl}
        alt=""
        referrerPolicy="no-referrer"
        className="size-full scale-125 object-cover blur-2xl"
        onError={() => setFailedUrl(posterUrl)}
      />
      <div className="absolute inset-0 bg-linear-to-r from-background/90 to-background/70" />
    </div>
  );
}
