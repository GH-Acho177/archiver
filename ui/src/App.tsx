import { useEffect, useState } from 'react';
import Dashboard, { StartSyncModal } from './pages/Dashboard';
import Accounts from './pages/Accounts';
import Settings from './pages/Settings';
import Viewer from './pages/Viewer';
import DailyList from './pages/DailyList';
import { getStatus, startSync } from './api';
import { LangProvider, useLang } from './i18n';
import { TitleBar } from './components/TitleBar';
import { AccountDeletionStatus } from './components/AccountDeletionStatus';
import { IconButton } from './components/IconButton';

type Page = 'dashboard' | 'accounts' | 'viewer' | 'settings';
function Icon({ name }: { name: Page | 'panel' }) {
  const paths = { viewer: 'M4 4h16v16H4z M9 8l6 4-6 4z', dashboard: 'M20 7v5h-5 M4 17v-5h5 M6 7a7 7 0 0 1 12-1l2 3 M4 15l2 3a7 7 0 0 0 12-1', accounts: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 4a4 4 0 0 1 0 7 M22 21v-2a4 4 0 0 0-3-4', settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2', panel: 'M3 4h18v16H3z M15 4v16' };
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

function AppShell() {
  const { t, lang } = useLang();
  const [page, setPage] = useState<Page>('viewer');
  const [viewerTarget, setViewerTarget] = useState('');
  const [viewerRequest, setViewerRequest] = useState(0);
  const [viewerOrigin, setViewerOrigin] = useState<Page | null>(null);
  const [returnPage, setReturnPage] = useState<Page | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [cursorIdle, setCursorIdle] = useState(false);
  useEffect(() => {
    if (!fullscreen) { setCursorIdle(false); return; }
    let timer: ReturnType<typeof setTimeout>;
    let position = '';
    const wake = () => { setCursorIdle(false); clearTimeout(timer); timer = setTimeout(() => setCursorIdle(true), 2000); };
    const move = (event: PointerEvent) => {
      const next = `${event.screenX}:${event.screenY}`;
      if (next !== position) { position = next; wake(); }
    };
    const receive = (event: MessageEvent) => {
      const frame = document.querySelector('iframe');
      if (event.source === frame?.contentWindow && event.data?.type === 'archiver:pointer-activity') wake();
    };
    wake(); document.addEventListener('pointermove', move, true); document.addEventListener('pointerdown', wake, true);
    window.addEventListener('message', receive);
    return () => { clearTimeout(timer); document.removeEventListener('pointermove', move, true); document.removeEventListener('pointerdown', wake, true); window.removeEventListener('message', receive); };
  }, [fullscreen]);
  const [panelOpen, setPanelOpen] = useState(true);
  const [running, setRunning] = useState(false);
  const [showQuickSync, setShowQuickSync] = useState(false);
  const [starting, setStarting] = useState(false);
  const [syncError, setSyncError] = useState('');
  const quickSync = async (targets: string[] | null) => {
    if (starting || running) return;
    setStarting(true); setSyncError('');
    try { await startSync('update', 0, targets); setRunning(true); }
    catch (error) { setSyncError(String(error)); }
    finally { setStarting(false); }
  };
  const navigate = (next: Page) => {
    // Account details are a destination opened from Accounts, not Browse's root.
    if (next === 'viewer' && viewerTarget && !/^(daily|history|file):/.test(viewerTarget)) {
      setViewerTarget('');
      setViewerOrigin(null);
      setViewerRequest(value => value + 1);
    }
    setReturnPage(null); setPage(next);
  };
  useEffect(() => {
    let cancelled = false;
    const poll = () => { if (!document.hidden) void getStatus().then(status => { if (!cancelled) setRunning(status.running); }).catch(() => {}); };
    poll(); const timer = setInterval(poll, 5000);
    return () => { cancelled = true; clearInterval(timer); };
  }, []);
  useEffect(() => {
    const open = (event: Event) => {
      setReturnPage(page === 'viewer' ? null : page);
      setViewerOrigin(page === 'viewer' ? null : page);
      setViewerRequest(value => value + 1);
      setViewerTarget(String((event as CustomEvent<string>).detail || ''));
      setPage('viewer');
    };
    const full = (event: Event) => setFullscreen(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener('archiver:open-viewer', open);
    window.addEventListener('archiver:viewer-fullscreen-layout', full);
    return () => { window.removeEventListener('archiver:open-viewer', open); window.removeEventListener('archiver:viewer-fullscreen-layout', full); };
  }, [page]);
  useEffect(() => {
    const back = (event: MessageEvent) => {
      const iframe = document.querySelector('iframe');
      if (!iframe || event.source !== iframe.contentWindow || event.origin !== new URL(iframe.src).origin) return;
      const destination = returnPage ?? viewerOrigin;
      if (event.data?.type === 'archiver:back' && destination) { setPage(destination); setReturnPage(null); }
    };
    window.addEventListener('message', back);
    return () => window.removeEventListener('message', back);
  }, [returnPage, viewerOrigin]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (fullscreen) return;
      if (event.altKey && event.key === 'ArrowLeft' && returnPage) {
        event.preventDefault(); setPage(returnPage); setReturnPage(null); return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault(); window.dispatchEvent(new CustomEvent('archiver:focus-search')); return;
      }
      if ((event.target as HTMLElement)?.matches('input, textarea, select, [contenteditable="true"]') || !event.ctrlKey || event.altKey || event.metaKey) return;
      const next = ({ '1': 'dashboard', '2': 'viewer', '3': 'accounts', '4': 'settings' } as Record<string, Page>)[event.key];
      if (next) { event.preventDefault(); navigate(next); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [fullscreen, returnPage]);
  const nav = [{ id: 'viewer' as Page, label: t('nav.browse'), shortcut: 2 }, { id: 'accounts' as Page, label: lang === 'zh' ? '账号' : 'Accounts', shortcut: 3 }, { id: 'dashboard' as Page, label: t('nav.sync'), shortcut: 1 }, { id: 'settings' as Page, label: t('nav.setting'), shortcut: 4 }];
  const navPage = page === 'viewer' && viewerOrigin === 'accounts' && viewerTarget
    && !/^(daily|history|file):/.test(viewerTarget) ? 'accounts' : page;
  return <div className={`studio-shell ${fullscreen ? 'studio-fullscreen' : ''} ${cursorIdle ? 'cursor-idle' : ''}`}>
    {!fullscreen && <><TitleBar /><header className="studio-header">
      <nav className="studio-nav" aria-label={t('studio.navigation')}>{nav.map(item => <button key={item.id} aria-current={navPage === item.id ? 'page' : undefined} onClick={() => navigate(item.id)} title={`${item.label} (Ctrl+${item.shortcut})`}><Icon name={item.id} /><span>{item.label}</span></button>)}</nav>
      {page === 'viewer' && returnPage && <IconButton label={lang === 'zh' ? '返回' : 'Back'} onClick={() => { setPage(returnPage); setReturnPage(null); }}>←</IconButton>}
      {page !== 'dashboard' && <div role="group" aria-label={t('nav.sync')}>
        <button className="studio-sync-now" disabled={running || starting} onClick={() => { setSyncError(''); setShowQuickSync(true); }}><Icon name="dashboard" /><span>{running ? t('studio.syncing') : starting ? t('loading') : t('studio.sync_now')}</span></button>
      </div>}
      <IconButton label={t('studio.panel')} className="studio-panel-toggle" aria-expanded={panelOpen} onClick={() => setPanelOpen(value => !value)}><Icon name="panel" /></IconButton>
    </header></>}
    <div className="studio-workspace">
      <main className="studio-canvas">
        <div className="studio-page" aria-hidden={page !== 'viewer'} style={{visibility: page === 'viewer' ? 'visible' : 'hidden', pointerEvents: page === 'viewer' ? 'auto' : 'none'}}><Viewer active={page === 'viewer'} target={viewerTarget} request={viewerRequest} origin={viewerOrigin} fullscreen={fullscreen} /></div>
        <div className={`studio-page ${page === 'dashboard' ? '' : 'hidden'}`}><Dashboard active={page === 'dashboard'} /></div>
        <div className={`studio-page ${page === 'accounts' ? '' : 'hidden'}`}><Accounts active={page === 'accounts'} /></div>
        <div className={`studio-page ${page === 'settings' ? '' : 'hidden'}`}><Settings active={page === 'settings'} /></div>
      </main>
      {!fullscreen && panelOpen && <aside className="studio-rail" aria-label={t('studio.panel')}>
        <DailyList active={!fullscreen && panelOpen} running={running} compact />
      </aside>}
    </div>
    {syncError && <div role="alert" className="fixed right-4 top-28 z-50 max-w-sm rounded border border-red-400/40 bg-panel p-3 text-sm text-red-400">{syncError}<button className="ml-3 underline" onClick={() => setSyncError('')}>{t('close')}</button></div>}
    <AccountDeletionStatus hidden={fullscreen} />
    {showQuickSync && <StartSyncModal mode="update" fromDays={0} onClose={() => setShowQuickSync(false)} onStart={quickSync} />}
  </div>;
}
export default function App() { return <LangProvider><AppShell /></LangProvider>; }
