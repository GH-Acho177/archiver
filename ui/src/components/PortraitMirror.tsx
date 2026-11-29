import { useEffect, useState } from 'react';

export type MirrorSettings = {
  enabled: boolean; monitor: string; error: string;
  monitors: { id: string; width: number; height: number; primary: boolean }[];
};
export function PortraitMirror({ active }: { active: boolean }) {
  const [settings, setSettings] = useState<MirrorSettings | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const refresh = () => window.pywebview?.api.mirror_settings?.().then(value => {
      if (!cancelled) setSettings(value);
    }).catch(e => { if (!cancelled) setError(String(e)); });
    refresh(); const timer = setInterval(refresh, 3000);
    window.addEventListener('pywebviewready', refresh);
    return () => { cancelled = true; clearInterval(timer); window.removeEventListener('pywebviewready', refresh); };
  }, [active]);
  async function save(enabled: boolean, monitor: string) {
    setBusy(true); setError('');
    try {
      const result = await window.pywebview?.api.configure_mirror(enabled, monitor);
      if (result) setSettings(result);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  return <section>
    <h2 className="text-sm font-semibold text-text mb-3">Portrait mirror</h2>
    <div className="rounded-md border border-border bg-panel p-4 space-y-3">
      {!settings ? <p className="text-xs text-dim">Available in the desktop app.</p> : <>
        <div className="flex items-center gap-4">
          <select aria-label="Mirror monitor" disabled={busy} value={settings.monitor}
            onChange={e => void save(settings.enabled, e.target.value)}
            className="min-w-0 flex-1 rounded border border-border bg-bg p-2 text-sm text-text">
            <option value="">Select a monitor</option>
            {settings.monitor && !settings.monitors.some(m => m.id === settings.monitor) && <option value={settings.monitor}>Selected monitor disconnected</option>}
            {settings.monitors.map((m, i) => <option key={m.id} value={m.id}>Display {i+1} — {m.width} × {m.height}{m.primary ? ' (primary)' : ''}{m.height > m.width ? ' · Portrait' : ''}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm text-text"><input type="checkbox"
            disabled={busy || (!settings.enabled && (!settings.monitor || settings.monitors.length < 2))}
            checked={settings.enabled} onChange={e => void save(e.target.checked, settings.monitor)} />Enable</label>
        </div>
      </>}
      {(error || settings?.error) && <p className="text-xs text-red-400">{error || settings?.error}</p>}
    </div>
  </section>;
}
