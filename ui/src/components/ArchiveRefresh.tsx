import { useEffect, useRef, useState } from 'react';
import { getDailyCalendar } from '../api';
import { useLang } from '../i18n';

export function ArchiveRefresh() {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; clearTimeout(timer.current); }; }, []);
  const refresh = async (force: boolean) => {
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    try {
      const result = await getDailyCalendar(month, force);
      if (!mounted.current) return;
      if (result.refreshing) timer.current = setTimeout(() => refresh(false), 1500);
      else {
        setBusy(false); setMessage(t('set.archive_done'));
        window.dispatchEvent(new Event('archiver:archive-refreshed'));
      }
    } catch (reason) {
      if (mounted.current) { setBusy(false); setError(String(reason)); }
    }
  };
  return <div className="mt-4 border-t border-border pt-4">
    <div className="flex items-center justify-between gap-4">
      <div><h3 className="text-sm text-text">{t('set.archive_refresh')}</h3><p className="mt-1 text-xs text-dim">{t('set.archive_hint')}</p></div>
      <button disabled={busy} onClick={() => { setBusy(true); setMessage(''); setError(''); void refresh(true); }} className="shrink-0 rounded border border-border px-3 py-2 text-xs text-text hover:bg-hover disabled:opacity-50">{busy ? t('daily.updating') : t('refresh')}</button>
    </div>
    {message && <p role="status" className="mt-2 text-xs text-accent">{message}</p>}
    {error && <p role="alert" className="mt-2 text-xs text-red-400">{error}</p>}
  </div>;
}
