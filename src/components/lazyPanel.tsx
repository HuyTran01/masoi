import React, { useEffect, useState } from 'react';
import { Button } from './ui/Button';
import { Sheet } from './ui/Sheet';

const TEXT = {
  vi: { newTitle: 'Chưa tải được phần này', newBody: 'Có thể vừa có bản mới. Tải lại để dùng tiếp.', offTitle: 'Mất mạng', offBody: 'Có mạng lại rồi tải lại.', reload: 'Tải lại', close: 'Đóng' },
  en: { newTitle: 'This part did not load', newBody: 'There may be a new version. Reload to go on.', offTitle: 'You are offline', offBody: 'Reload once the network is back.', reload: 'Reload', close: 'Close' },
};

/** Stands in for the one part whose chunk did not load; everything else keeps running. */
function LoadFailed({ lang, onClose }: { lang?: 'vi' | 'en'; onClose?: () => void }) {
  const [offline, setOffline] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    // onLine alone lies on a dead network, so also ask the server.
    const check = () => {
      if (!navigator.onLine) return setOffline(true);
      fetch(window.location.href, { method: 'HEAD', cache: 'no-store' }).then(
        () => live && setOffline(false),
        () => live && setOffline(true)
      );
    };
    check();
    window.addEventListener('online', check);
    window.addEventListener('offline', check);
    return () => {
      live = false;
      window.removeEventListener('online', check);
      window.removeEventListener('offline', check);
    };
  }, []);

  if (offline === null) return null;
  const t = TEXT[lang === 'en' ? 'en' : 'vi'];
  const body = (
    <div role="alert" className="space-y-3 text-center">
      <p className="text-body">{offline ? t.offBody : t.newBody}</p>
      {/* A real reload: React.lazy keeps a failed import, and offline it would lose the whole page. */}
      <Button variant="primary" disabled={offline} onClick={() => window.location.reload()}>
        {t.reload}
      </Button>
    </div>
  );
  const title = offline ? t.offTitle : t.newTitle;
  if (onClose) {
    return (
      <Sheet title={title} closeLabel={t.close} onClose={onClose} data-testid="load-failed">
        {body}
      </Sheet>
    );
  }
  return (
    <div data-testid="load-failed" className="fixed inset-x-0 top-1/3 z-[45] flex justify-center px-4 pointer-events-none">
      <div className="ui-panel pointer-events-auto max-w-sm w-full space-y-2 text-center">
        <h2 className="text-name text-accent">{title}</h2>
        {body}
      </div>
    </div>
  );
}

/** React.lazy for a part of the screen: a chunk that will not load shows LoadFailed there instead of the crash screen. */
export function lazyPanel<P extends object>(load: () => Promise<React.ComponentType<P>>) {
  return React.lazy(() =>
    load().then(
      (Component) => ({ default: Component }),
      () => ({ default: LoadFailed as React.ComponentType<P> })
    )
  );
}
