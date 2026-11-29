import { useEffect, useState } from 'react';
import { browseFolder } from '../api';
import { useLang } from '../i18n';
type Progress = {running: boolean; status: string; done: number; total: number; error?: string};
export function MediaMigration() {
  const {lang} = useLang(); const zh = lang === 'zh';
  const [job, setJob] = useState<Progress>({running:false,status:'idle',done:0,total:0});
  const [target,setTarget] = useState(''); const [error,setError] = useState(''); const [busy,setBusy] = useState(false);
  const phases: Record<string,string> = zh ? {copying:'复制并校验',updating_index:'更新路径和数据库',rebuilding_index:'重建媒体索引',verifying:'最终校验',cleaning:'清理源文件'} : {copying:'Copying and verifying',updating_index:'Updating paths and database',rebuilding_index:'Rebuilding media index',verifying:'Final verification',cleaning:'Removing source files'};
  useEffect(()=>{if(job.status==='completed')window.dispatchEvent(new Event('archiver:media-migrated'));},[job.status]);
  useEffect(() => {
    let alive = true;
    const poll = async () => { try { const response = await fetch('/api/media-migration'); if(response.ok) {const value = await response.json(); if(alive) setJob(value);} } catch {} };
    void poll(); const timer = setInterval(poll,1500); return () => {alive=false;clearInterval(timer);};
  },[]);
  return <section><h2>{zh ? '迁移下载文件' : 'Migrate downloaded files'}</h2>
    <div className="flex flex-wrap items-center gap-3"><button disabled={job.running || busy} className="rounded border border-border px-3 py-2 disabled:opacity-40" onClick={async()=>{const result=await browseFolder().catch(()=>null);if(result?.path)setTarget(result.path);}}>{zh?'选择目标文件夹':'Choose destination'}</button>
    {target && <><span className="break-all text-xs text-dim">{target}</span><button disabled={job.running || busy} className="rounded bg-accent px-3 py-2 text-white disabled:opacity-40" onClick={async()=>{
      setBusy(true);setError('');try {const response=await fetch(`/api/media-migration?target=${encodeURIComponent(target)}`,{method:'POST'});const value=await response.json();if(!response.ok)throw new Error(value.detail);setJob(value);}catch(reason){setError(String(reason));}finally{setBusy(false);}
    }}>{zh?'开始迁移':'Start migration'}</button></>}</div>
    {job.running && <p role="status" className="mt-2 text-xs text-dim">{phases[job.status] || job.status} · {['updating_index','rebuilding_index'].includes(job.status) ? (zh?'进行中':'In progress') : `${job.total?Math.floor(job.done/job.total*100):0}%`} · {zh?'请勿退出应用':'Keep the app open'}</p>}
    {job.status==='completed' && <p role="status" className="mt-2 text-xs text-accent">{zh?'迁移完成，下载目录已更新':'Migration complete; download location updated'}</p>}
    {(error || job.error) && <p role="alert" className="mt-2 text-xs text-red-400">{error || job.error}</p>}
  </section>;
}
