import { useEffect, useMemo, useRef, useState } from "react";
import { UntrackDialog } from '../components/UntrackDialog';
import { ArchiveMaintenance } from '../components/ArchiveMaintenance';
import { deleteArchivedAccount } from '../api';
import { useLang } from '../i18n';

export default function Viewer({
  active, target, request = 0, origin = null, fullscreen = false,
}: {
  active: boolean;
  target: string;
  request?: number;
  origin?: string | null;
  fullscreen?: boolean;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const { lang } = useLang();
  const [untrack, setUntrack] = useState<{name: string; id: string; platform: string} | null>(null);
  const [maintenance, setMaintenance] = useState<{name: string; id: string; platform: string} | null>(null);
  const hasOpened = useRef(active);
  if (active) hasOpened.current = true;
  const [feedSession] = useState(() => crypto.randomUUID());

  useEffect(() => {
    let sending = false;
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== new URL(src).origin) return;
      if (active && event.data?.type === 'archiver:confirm-untrack') {
        const account = event.data.account;
        if (account && ['name', 'id', 'platform'].every(key => typeof account[key] === 'string')) setUntrack(account);
      }
      if (active && event.data?.type === 'archiver:check-archive') {
        const account = event.data.account;
        if (account && ['name', 'id', 'platform'].every(key => typeof account[key] === 'string')) setMaintenance(account);
      }
      if (event.data?.type === 'archiver:mirror-state' && !sending) {
        const api = window.pywebview?.api;
        if (!api?.mirror_update) return;
        sending = true;
        void api.mirror_update(active ? event.data.state : {visible: false}).catch(() => {}).finally(() => { sending = false; });
      }
      if (event.data?.type === 'archiver:mirror-focus-check') {
        void (window.pywebview?.api.mirror_has_focus?.() ?? Promise.resolve(false)).then(focused => {
          frame.current?.contentWindow?.postMessage({type: 'archiver:mirror-focus-result', focused}, '*');
        }).catch(() => {});
      }
    };
    window.addEventListener('message', receive);
    return () => {
      window.removeEventListener('message', receive);
      void window.pywebview?.api.mirror_update?.({visible: false}).catch(() => {});
    };
  }, [active, target, feedSession]);

  const src = useMemo(() => {
    const base = ((window as unknown as Record<string, unknown>).__apiBase as string) || window.location.origin;
    const params = new URLSearchParams({ embedded: "1", ui: "12", seed: feedSession });
    params.set('request', String(request));
    params.set('parentOrigin', window.location.origin);
    if (origin) params.set('returnTo', origin);
    if (target.startsWith("file:")) params.set("file", target.slice(5));
    else if (target.startsWith("history:")) params.set("runs", target.slice(8));
    else if (target.startsWith("daily:")) {
      const [, day, dailyFilter] = target.split(":");
      params.set("day", day);
      params.set("dailyFilter", dailyFilter);
      const nonce = target.split(':')[3];
      if (nonce) params.set('session', nonce);
    }
    else if (target) params.set("account", target);
    return `${base}/viewer/?${params}`;
  }, [target, feedSession, request, origin]);

  useEffect(() => {
    const toggle = async () => {
      const bridge = (window as unknown as {
        pywebview?: { api?: { toggle_fullscreen?: () => Promise<boolean> } };
      }).pywebview;
      try {
        const fullscreen = await bridge?.api?.toggle_fullscreen?.();
        window.dispatchEvent(new CustomEvent("archiver:viewer-fullscreen-layout", {
          detail: Boolean(fullscreen),
        }));
        frame.current?.contentWindow?.postMessage({
          type: "archiver:viewer-fullscreen-changed", fullscreen: Boolean(fullscreen),
        }, "*");
      } catch {
        window.dispatchEvent(new CustomEvent("archiver:viewer-fullscreen-layout", {
          detail: false,
        }));
        frame.current?.contentWindow?.postMessage({
          type: "archiver:viewer-fullscreen-changed", fullscreen: false,
        }, "*");
      }
    };
    const handleMessage = (event: MessageEvent) => {
      if (event.source === frame.current?.contentWindow && event.data?.type === 'archiver:toggle-viewer-fullscreen') void toggle();
    };
    const exit = () => { if (fullscreen) void toggle(); };
    const key = (event: KeyboardEvent) => {
      if (fullscreen && event.key === 'Escape') { event.preventDefault(); exit(); }
    };
    window.addEventListener('message', handleMessage);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('keydown', key);
    };
  }, [fullscreen]);

  const syncFullscreen = () => frame.current?.contentWindow?.postMessage({
    type: 'archiver:viewer-fullscreen-changed', fullscreen,
  }, '*');
  useEffect(syncFullscreen, [fullscreen]);

  const syncActivity = () => frame.current?.contentWindow?.postMessage({
    type: 'archiver:viewer-active', active,
  }, '*');
  useEffect(syncActivity, [active]);
  const syncLanguage = () => frame.current?.contentWindow?.postMessage({type: 'archiver:language', lang}, new URL(src).origin);
  useEffect(syncLanguage, [lang, src]);

  // Keep the document and its feed/scroll/media state alive after first use.
  // Activity messages pause playback without reloading or reseeding the list.
  if (!hasOpened.current) return null;

  return <><iframe ref={frame} src={src} title="Archive Viewer" tabIndex={active ? 0 : -1} onLoad={() => { syncFullscreen(); syncActivity(); syncLanguage(); }}
    className="h-full w-full border-0 bg-black" allow="autoplay; fullscreen" />
    {maintenance && <ArchiveMaintenance platform={maintenance.platform} accountId={maintenance.id} name={maintenance.name} onClose={() => setMaintenance(null)} />}
    {untrack && <UntrackDialog name={untrack.name} platform={untrack.platform} accountId={untrack.id} onClose={() => setUntrack(null)} onConfirm={async () => {
      await deleteArchivedAccount(untrack.platform, untrack.id);
      window.dispatchEvent(new Event('archiver:task-started'));
      frame.current?.contentWindow?.postMessage({type: 'archiver:untrack-started'}, new URL(src).origin);
    }} />}</>;
}
