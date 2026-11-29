import { useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n';

type Job = {platform: string; account_id: string; account: string; status: string; done: number; total: number; kept: number; error: string | null};
export function AccountDeletionStatus({ hidden = false }: { hidden?: boolean }) {
  const { lang } = useLang();
  const zh = lang === 'zh';
  const [jobs, setJobs] = useState<Job[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [attempt, setAttempt] = useState(0);
  const previousJobs = useRef(new Map<string, string>());
  useEffect(() => {
    let cancelled = false, polling = false;
    const previous = previousJobs.current;
    const poll = async () => {
      if (polling) return;
      polling = true;
      try {
        const response = await fetch('/api/accounts/deletion-jobs');
        if (!response.ok) throw new Error(await response.text());
        const value: Job[] = await response.json();
        if (cancelled) return;
        for (const job of value) {
          const key = `${job.platform}:${job.account_id}`;
          if (job.status === 'completed' && previous.has(key) && previous.get(key) !== 'completed') {
            window.dispatchEvent(new Event('archiver:account-deletion-finished'));
            window.dispatchEvent(new Event('archiver:archive-refreshed'));
          }
          previous.set(key, job.status);
        }
        setJobs(value); setError('');
      } catch (reason) { if (!cancelled) setError(String(reason)); }
      finally { polling = false; }
    };
    void poll();
    const timer = setInterval(() => { if (!document.hidden) void poll(); }, open ? 1500 : 5000);
    const refresh = () => { void poll(); };
    window.addEventListener('archiver:task-started', refresh);
    return () => { cancelled = true; clearInterval(timer); window.removeEventListener('archiver:task-started', refresh); };
  }, [open, attempt]);
  const active = jobs.filter(j => !['completed', 'error'].includes(j.status)).length;
  const failed = jobs.filter(j => j.status === 'error').length;
  const openFolder = async () => {
    try {
      const response = await fetch('/api/downloads/open?retained=true', {method: 'POST'});
      if (!response.ok) throw new Error(await response.text());
    } catch (reason) { setError(String(reason)); }
  };
  return <div tabIndex={0} aria-label={zh ? '后台任务' : 'Background tasks'} onFocus={() => setOpen(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false); }} onPointerEnter={() => setOpen(true)} onPointerLeave={event => { if (event.currentTarget.contains(document.activeElement)) (document.activeElement as HTMLElement)?.blur(); setOpen(false); }} className={`task-dock fixed z-[180] ${hidden ? 'bottom-2 left-2' : 'bottom-4 left-4'} max-w-sm text-xs text-text`}>
    <button aria-expanded={open} onFocus={() => setOpen(true)} onClick={() => setOpen(true)} className="rounded border border-border bg-panel px-3 py-2 shadow-lg">
      {zh ? '后台任务' : 'Background tasks'}{active ? ` · ${active}` : ''}{failed ? ` · ${failed} ${zh ? '失败' : 'failed'}` : ''}{error ? ' !' : ''}
    </button>
    {open && <section aria-label={zh ? '后台任务' : 'Background tasks'} className="mt-2 max-h-[60vh] overflow-auto rounded border border-border bg-panel p-4 shadow-xl">
      <div className="mb-3 flex justify-between gap-3"><strong>{zh ? '后台任务' : 'Background tasks'}</strong><button onClick={() => setOpen(false)} aria-label={zh ? '关闭' : 'Close'}>×</button></div>
      {error && <p role="alert" className="mb-3 text-red-400">{error} <button className="underline" onClick={() => setAttempt(v => v + 1)}>{zh ? '重试' : 'Retry'}</button></p>}
      {!jobs.length && <p>{zh ? '没有后台清理任务。' : 'No background cleanup tasks.'}</p>}
      {jobs.map(job => {
        const key = `${job.platform}:${job.account_id}`;
        const labels: Record<string, string> = zh ? {queued: '等待处理', preparing: '保留喜欢／收藏并准备清理', deleting: '正在删除其余帖子', completed: '已完成：喜欢／收藏已保留', error: '失败，可重试'} : {queued: 'Queued', preparing: 'Preserving liked/saved posts', deleting: 'Deleting remaining posts', completed: 'Completed; liked/saved posts kept', error: 'Failed; retry available'};
        return <article key={key} className="my-3 border-t border-border pt-3">
          <strong>{job.account || job.account_id}</strong><small className="ml-2 text-dim">{job.platform}</small>
          <p role="status" className="my-1">{labels[job.status] || job.status}{job.status === 'deleting' ? ` · ${job.done}/${job.total}` : ''}</p>
          {job.status === 'completed' && <p>{zh ? `保留 ${job.kept ?? 0} 帖 · 删除 ${job.done} 帖` : `Kept ${job.kept ?? 0} · Deleted ${job.done}`}</p>}
          {job.status === 'deleting' && <progress value={job.done} max={Math.max(1, job.total)} className="w-full" />}
          {job.error && <p role="alert" className="break-words text-red-400">{job.error}</p>}
          {job.status === 'error' && <button disabled={!!busy} className="mt-2 underline" onClick={async () => {
            setBusy(key);
            try {
              const response = await fetch('/api/accounts/delete-local', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({platform: job.platform, account_id: job.account_id})});
              if (!response.ok) throw new Error(await response.text());
              setAttempt(v => v + 1);
            } catch (reason) { setError(String(reason)); } finally { setBusy(''); }
          }}>{zh ? '重试任务' : 'Retry task'}</button>}
        </article>;
      })}
      <button className="mt-3 underline" onClick={openFolder}>{zh ? '打开“未分类”文件夹' : 'Open preserved posts folder'}</button>
    </section>}
  </div>;
}
