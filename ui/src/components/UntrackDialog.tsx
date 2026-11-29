import { useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n';

export function UntrackDialog({ name, platform, accountId, archived = false, onConfirm, onClose }: {
  name: string; platform: string; accountId: string; archived?: boolean; onConfirm: () => Promise<void>; onClose: () => void;
}) {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { lang } = useLang();
  const dialog = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<{keep: number; delete: number; refreshing: boolean} | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => { previous?.focus(); };
  }, []);
  useEffect(() => {
    let cancelled = false;
    setPreview(null); setError('');
    fetch(`/api/accounts/untrack-preview?${new URLSearchParams({platform, account_id: accountId})}`)
      .then(async response => { if (!response.ok) throw new Error(await response.text()); return response.json(); })
      .then(value => { if (!cancelled) setPreview(value); })
      .catch(reason => { if (!cancelled) setError(String(reason)); });
    return () => { cancelled = true; };
  }, [platform, accountId, attempt]);
  return <dialog ref={dialog} aria-label={t(archived ? 'acc.delete_archive' : 'ctx.remove_acc')} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }} className="delete-dialog-panel bg-panel text-text backdrop:bg-black/60">
      <h2 className="mb-2 font-semibold">{t(archived ? 'acc.delete_archive' : 'ctx.remove_acc')}</h2>
      <p className="mb-4 text-sm">{name}</p>
      <p className="mb-4 text-xs text-red-400">{t('acc.untrack_warning')}</p>
      <p className="mb-3 text-sm" role="status">{preview ? (lang === 'zh' ? `保留 ${preview.keep} 帖 · 删除 ${preview.delete} 帖` : `Keep ${preview.keep} posts · Delete ${preview.delete} posts`) : t('loading')}</p>
      {preview?.refreshing && <p className="mb-3 text-xs">{lang === 'zh' ? '归档正在更新，数量可能变化。请刷新预览。' : 'Archive is updating; counts may change. Refresh the preview.'}</p>}
      {(error || preview?.refreshing) && <button disabled={busy} className="text-xs underline" onClick={() => setAttempt(v => v + 1)}>{lang === 'zh' ? '刷新预览' : 'Refresh preview'}</button>}
      {error && <p role="alert" className="mb-4 text-xs text-red-400">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button autoFocus disabled={busy} onClick={onClose} className="rounded px-3 py-2 hover:bg-hover">{t('cancel')}</button>
        <button disabled={busy || !preview || preview.refreshing} onClick={async () => {
          setBusy(true); setError('');
          try { await onConfirm(); onClose(); }
          catch (e) { setError(e instanceof Error ? e.message : String(e)); }
          finally { setBusy(false); }
        }} className="rounded bg-red-600 px-3 py-2 text-white disabled:opacity-50">{busy ? t('loading') : t(archived ? 'acc.delete_archive' : 'acc.untrack_delete')}</button>
      </div>
  </dialog>;
}
