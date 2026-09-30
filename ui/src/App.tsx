import { useEffect, useState } from 'react';
import Dashboard, { StartSyncModal } from './pages/Dashboard';
import Accounts from './pages/Accounts';
import Settings from './pages/Settings';
import Viewer from './pages/Viewer';
import DailyList from './pages/DailyList';
import { getStatus, startSync } from './api';
import { LangProvider, useLang } from './i18n';
import { TitleBar } from './components/TitleBar';

type Page = 'dashboard' | 'accounts' | 'viewer' | 'settings';
function Icon({ name }: { name: Page | 'panel' }) {
  const paths = { viewer: 'M4 4h16v16H4z M9 8l6 4-6 4z', dashboard: 'M20 7v5h-5 M4 17v-5h5 M6 7a7 7 0 0 1 12-1l2 3 M4 15l2 3a7 7 0 0 0 12-1', accounts: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 4a4 4 0 0 1 0 7 M22 21v-2a4 4 0 0 0-3-4', settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2', panel: 'M3 4h18v16H3z M15 4v16' };
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

function AppShell() {
  const { t } = useLang();
  const [page, setPage] = useState<Page>('viewer');
  const [viewerTarget, setViewerTarget] = useState('');
  const [returnPage, setReturnPage] = useState<Page | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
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
    if (next === 'viewer') setViewerTarget('');
    setReturnPage(null); setPage(next);
  };
  useEffect(() => {
    let cancelled = false;
    const poll = () => getStatus().then(status => { if (!cancelled) setRunning(status.running); }).catch(() => {});
    poll(); const timer = setInterval(poll, 5000);
    return () => { cancelled = true; clearInterval(timer); };
  }, []);
  useEffect(() => {
    const open = (event: Event) => {
      setReturnPage(page === 'viewer' ? null : page);
      setViewerTarget(String((event as CustomEvent<string>).detail || ''));
      setPage('viewer');
    };
    const full = (event: Event) => setFullscreen(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener('archiver:open-viewer', open);
    window.addEventListener('archiver:viewer-fullscreen-layout', full);
    return () => { window.removeEventListener('archiver:open-viewer', open); window.removeEventListener('archiver:viewer-fullscreen-layout', full); };
  }, [page]);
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
  const nav = [{ id: 'viewer' as Page, label: t('nav.browse'), shortcut: 2 }, { id: 'accounts' as Page, label: t('nav.account'), shortcut: 3 }, { id: 'settings' as Page, label: t('nav.setting'), shortcut: 4 }];
  return <div className={`studio-shell ${fullscreen ? 'studio-fullscreen' : ''}`}>
    {!fullscreen && <><TitleBar /><header className="studio-header">
      <nav className="studio-nav" aria-label={t('studio.navigation')}>{nav.map(item => <button key={item.id} aria-current={page === item.id ? 'page' : undefined} onClick={() => navigate(item.id)} title={`${item.label} (Ctrl+${item.shortcut})`}><Icon name={item.id} /><span>{item.label}</span></button>)}</nav>
      <div className="studio-sync-group" role="group" aria-label={t('nav.sync')}>
        <button className="studio-sync-now" disabled={running || starting} onClick={() => { setSyncError(''); setShowQuickSync(true); }}><Icon name="dashboard" /><span>{running ? t('studio.syncing') : starting ? t('loading') : t('studio.sync_now')}</span></button>
        <button className="studio-sync-link" aria-current={page === 'dashboard' ? 'page' : undefined} onClick={() => navigate('dashboard')} title={`${t('studio.sync_page')} (Ctrl+1)`}><span>{t('studio.sync_page')}</span></button>
      </div>
      <button className="studio-panel-toggle" aria-expanded={panelOpen} title={t('studio.panel')} aria-label={t('studio.panel')} onClick={() => setPanelOpen(value => !value)}><Icon name="panel" /></button>
    </header></>}
    <div className="studio-workspace">
      <main className="studio-canvas">
        <div className={`studio-page ${page === 'viewer' ? '' : 'hidden'}`}><Viewer active={page === 'viewer'} target={viewerTarget} /></div>
        <div className={`studio-page ${page === 'dashboard' ? '' : 'hidden'}`}><Dashboard active={page === 'dashboard'} /></div>
        <div className={`studio-page ${page === 'accounts' ? '' : 'hidden'}`}><Accounts active={page === 'accounts'} /></div>
        <div className={`studio-page ${page === 'settings' ? '' : 'hidden'}`}><Settings active={page === 'settings'} /></div>
      </main>
      {!fullscreen && panelOpen && <aside className="studio-rail" aria-label={t('studio.panel')}>
        <DailyList active={!fullscreen && panelOpen} running={running} compact />
      </aside>}
    </div>
    {syncError && <div role="alert" className="fixed right-4 top-28 z-50 max-w-sm rounded border border-red-400/40 bg-panel p-3 text-sm text-red-400">{syncError}<button className="ml-3 underline" onClick={() => setSyncError('')}>{t('close')}</button></div>}
    {showQuickSync && <StartSyncModal mode="update" fromDays={0} onClose={() => setShowQuickSync(false)} onStart={quickSync} />}
  </div>;
}
export default function App() { return <LangProvider><AppShell /></LangProvider>; }
