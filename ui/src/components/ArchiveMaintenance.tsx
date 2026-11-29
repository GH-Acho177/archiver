import { useEffect, useRef, useState } from 'react';
import { cancelCheck, downloadMissing, getCheckStatus, getPosts, openFile, redownloadFile, startCheck, type CheckStatus, type PostEntry } from '../api';
import { useLang } from '../i18n';

export function ArchiveMaintenance({ platform, accountId, name, onClose }: {
  platform: string; accountId: string; name: string; onClose: () => void;
}) {
  const { lang } = useLang();
  const zh = lang === 'zh';
  const dialog = useRef<HTMLDialogElement>(null);
  const refreshPending = useRef(false);
  const [posts, setPosts] = useState<PostEntry[]>([]);
  const [job, setJob] = useState<CheckStatus>({ running: false, done: 0, total: 0 });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('unchecked');
  const [limit, setLimit] = useState(50);
  const labels: Record<string, string> = zh
    ? { unchecked: '未确认', missing: '本地缺失', gone: '远端不可用', ok: '已确认可用' }
    : { unchecked: 'Unconfirmed', missing: 'Missing locally', gone: 'Unavailable remotely', ok: 'Available' };
  useEffect(() => {
    dialog.current?.showModal();
    let alive = true, timer: ReturnType<typeof setTimeout>;
    let wasRunning = false;
    const load = async () => {
      try { const value = await getPosts(platform, accountId); if (alive) setPosts(value); }
      catch (reason) { if (alive) setError(String(reason)); }
      finally { if (alive) setLoading(false); }
    };
    const poll = async () => {
      try {
        const status = await getCheckStatus(platform, accountId);
        if (!alive) return;
        setJob(status);
        if ((wasRunning || refreshPending.current) && !status.running) { refreshPending.current = false; void load(); }
        wasRunning = status.running;
      } catch (reason) { if (alive) setError(String(reason)); }
      if (alive) timer = setTimeout(poll, 1500);
    };
    void load(); void poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [platform, accountId]);
  const act = async (action: () => Promise<unknown>) => {
    setError(''); setBusy(true);
    try { await action(); } catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  };
  const statusOf = (post: PostEntry) => post.check_error || post.status === 'error' ? 'unchecked' : post.status;
  const visible = posts.filter(post => statusOf(post) === filter);
  const missing = posts.filter(post => post.status === 'missing').map(post => post.post_id);
  const reasons: Record<string, string> = zh
    ? { network: '网络或登录异常，已暂停；15 分钟后可重试', batch_limit: '本轮已完成，可继续检查剩余帖子', time_limit: '已达到本轮时间上限，可继续检查', cancelled: '已取消，进度已保存', interrupted: '上次检查中断，进度已保存', error: '检查失败，进度已保存' }
    : { network: 'Network or login failure; retry after 15 minutes', batch_limit: 'Batch finished; continue to check remaining posts', time_limit: 'Time limit reached; progress saved', cancelled: 'Cancelled; progress saved', interrupted: 'Interrupted; progress saved', error: 'Check failed; progress saved' };
  return <dialog ref={dialog} className="delete-dialog-panel" style={{width: 'min(680px, calc(100vw - 32px))'}} onCancel={onClose} onClose={onClose}>
    <header className="mb-4 flex items-center justify-between gap-4">
      <div><h2>{zh ? '检查归档' : 'Check archive'}</h2><p>{name}</p></div>
      <button aria-label={zh ? '关闭' : 'Close'} onClick={onClose}>×</button>
    </header>
    <div className="flex flex-wrap items-center gap-2">
      <button disabled={busy || job.running || loading} onClick={() => void act(async () => {
        const result = await startCheck(platform, accountId);
        if (!result.ok) throw new Error(result.error || 'Could not start check');
        refreshPending.current = true;
        setJob({ running: true, done: 0, total: 0 });
      })} className="bg-accent text-white disabled:opacity-40">{job.status === 'paused' ? (zh ? '继续检查' : 'Continue check') : (zh ? '检查未确认／过期帖子' : 'Check unconfirmed / stale posts')}</button>
      {job.running && <button disabled={busy} onClick={() => void act(async () => setJob(await cancelCheck(platform, accountId)))}>{zh ? '取消检查' : 'Cancel check'}</button>}
      {missing.length > 0 && <button disabled={busy || job.running} onClick={() => void act(async () => {
        await downloadMissing(platform, accountId, missing);
        setNotice(zh ? '补下载已开始，可在同步页面查看进度' : 'Download started; progress is in Sync');
      })}>{zh ? `补全缺失 (${missing.length})` : `Download missing (${missing.length})`}</button>}
    </div>
    <p role="status" className="my-3 text-dim">
      {job.running ? `${job.done} / ${job.total || '…'}` : job.reason ? reasons[job.reason] : job.status === 'completed' ? (zh ? '本轮检查完成' : 'Check completed') : ''}
      {job.last_checked && <span className="ml-2">{new Date(job.last_checked * 1000).toLocaleString()}</span>}
    </p>
    {error && <p role="alert" className="my-3 text-red-400">{error}</p>}
    {notice && <p role="status" className="my-3 text-accent">{notice}</p>}
    <nav className="my-3 flex flex-wrap gap-2" aria-label={zh ? '归档状态' : 'Archive status'}>
      {Object.entries(labels).map(([key, label]) => <button key={key} aria-pressed={filter === key} className={filter === key ? 'bg-hover text-text' : 'text-dim'} onClick={() => { setFilter(key); setLimit(50); }}>{label} · {posts.filter(post => statusOf(post) === key).length}</button>)}
    </nav>
    <div className="max-h-80 overflow-auto border-t border-border">
      {loading ? <p className="py-4 text-dim">{zh ? '加载中…' : 'Loading…'}</p> : visible.length === 0 ? <p className="py-4 text-dim">{zh ? '没有帖子' : 'No posts'}</p> : visible.slice(0, limit).map(post => <details key={post.post_id} className="border-b border-border py-2">
        <summary className="cursor-pointer text-sm">{post.date || post.post_id}<span className="ml-3 text-xs text-dim">{post.checked || (zh ? '未检查' : 'Not checked')}</span></summary>
        {(post.files?.length ? post.files : [post.file]).filter(Boolean).map(file => <button key={file} onClick={() => void act(() => openFile(file))} className="block max-w-full truncate text-left text-xs text-dim" title={file}>{file}</button>)}
        <button disabled={busy} onClick={() => void act(() => redownloadFile(platform, post.file || undefined, post.post_id))}>{zh ? '重新下载' : 'Redownload'}</button>
      </details>)}
      {visible.length > limit && <button onClick={() => setLimit(value => value + 50)}>{zh ? '加载更多' : 'Load more'}</button>}
    </div>
  </dialog>;
}
