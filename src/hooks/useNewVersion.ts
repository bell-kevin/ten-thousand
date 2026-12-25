/**
 * Notices when a newer version of the game has gone live while this page was
 * open, so it can offer a reload. Checks a small version.json from the site
 * now and then, and when the page comes back on screen. It never reloads by
 * itself: the screen decides when offering one wouldn't interrupt anything.
 */
import { useEffect, useState } from 'react';

const EVERY_MS = 5 * 60 * 1000;
const FIRST_MS = 15 * 1000;

/** True when the site says it's on a different build from this page. */
export function isNewBuild(remote: unknown, mine: string): boolean {
  if (!remote || typeof remote !== 'object') return false;
  const build = (remote as { build?: unknown }).build;
  return typeof build === 'string' && build.length > 0 && build.length < 100 && build !== mine;
}

export function useNewVersion(): boolean {
  const [newer, setNewer] = useState(false);
  useEffect(() => {
    // Only the built site has version.json; the dev server doesn't.
    if (!import.meta.env.PROD || newer) return;
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState !== 'visible' || !navigator.onLine) return;
      busy = true;
      try {
        const url = new URL('version.json', document.baseURI);
        url.searchParams.set('t', String(Date.now()));
        const res = await fetch(url, { cache: 'no-store' });
        if (res.ok && isNewBuild(await res.json(), __BUILD_ID__)) setNewer(true);
      } catch {
        /* offline or blocked: try again later */
      } finally {
        busy = false;
      }
    };
    const first = window.setTimeout(check, FIRST_MS);
    const tick = window.setInterval(check, EVERY_MS);
    const onShow = () => void check();
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('online', onShow);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(tick);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('online', onShow);
    };
  }, [newer]);
  return newer;
}
