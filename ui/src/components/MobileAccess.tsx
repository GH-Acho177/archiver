import { useEffect, useState } from 'react';
import { getMobileAccess, mobileAccessAction, type MobileAccessStatus } from '../api';
import { useLang } from '../i18n';

export function MobileAccess({ active }: { active: boolean }) {
  const { lang } = useLang();
  const zh = lang === 'zh';
  const [status, setStatus] = useState<MobileAccessStatus | null>(null);
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!active || busy) return;
    let cancelled = false;
    const poll = () => getMobileAccess().then(value => {
      if (!cancelled) { setStatus(value); setError(''); setAddress(current => value.addresses.includes(current) ? current : value.addresses[0] || ''); }
    }).catch(reason => { if (!cancelled) setError(String(reason)); });
    void poll(); const timer = setInterval(poll, 5000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [active, busy]);
  const action = async (name: 'enable' | 'disable' | 'revoke' | 'pairing-code') => {
    setBusy(true); setError('');
    try { setStatus(await mobileAccessAction(name, address)); }
    catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  };
  const button = 'rounded border border-border px-3 py-2 text-xs hover:bg-hover disabled:opacity-40';
  return <section>
    <h2 className="mb-2 text-sm font-semibold">{zh ? '手机访问' : 'Mobile access'}</h2>
    <p className="mb-3 text-xs text-dim">{zh ? '仅限可信局域网 · HTTP' : 'Trusted LAN only · HTTP'}</p>
    {!status ? (!error && <p className="text-xs text-dim">{zh ? '加载中…' : 'Loading…'}</p>) : <>
      <div className="flex flex-wrap items-center gap-3">
        {!status.enabled && <select aria-label={zh ? '本地网络地址' : 'Local network address'} className="rounded border border-border bg-panel px-3 py-2 text-xs" disabled={busy} value={address} onChange={event => setAddress(event.target.value)}>{status.addresses.map(value => <option key={value}>{value}</option>)}</select>}
        <button className={button} disabled={busy || (!status.enabled && !address)} onClick={() => action(status.enabled ? 'disable' : 'enable')}>{status.enabled ? (zh ? '关闭手机访问' : 'Disable mobile access') : (zh ? '启用手机访问' : 'Enable mobile access')}</button>
        {status.enabled && <><button className={button} disabled={busy} onClick={() => action('pairing-code')}>{zh ? '生成新配对码' : 'New pairing code'}</button><button className={button} disabled={busy} onClick={() => action('revoke')}>{zh ? '撤销全部设备' : 'Revoke all devices'}</button></>}
      </div>
      {!status.enabled && !address && <p className="mt-3 text-xs text-dim">{zh ? '未找到私有 IPv4 地址，请先连接 Wi-Fi 或局域网。' : 'No private IPv4 address found. Connect to Wi-Fi or your LAN first.'}</p>}
      {status.enabled && <div className="mt-5 flex flex-wrap items-start gap-5">
        <img src={status.qr} alt={zh ? '手机访问二维码' : 'Mobile access QR code'} className="h-36 w-36 rounded bg-white p-2" />
        <div className="min-w-0"><p className="text-xs text-dim">{zh ? '扫描二维码，然后输入配对码' : 'Scan the QR code, then enter this pairing code'}</p><p className="my-2 font-mono text-3xl tracking-widest text-accent">{status.pin || (zh ? '已过期' : 'Expired')}</p>
          <p className="text-xs text-dim">{zh ? `剩余 ${status.expires_in} 秒 · ${status.devices} 台已配对设备` : `${status.expires_in}s remaining · ${status.devices} paired devices`}</p>
          <p className="mt-3 select-text break-all font-mono text-xs">{status.url}</p>
          <p className="mt-2 max-w-md text-xs text-dim">{zh ? '若无法连接：选择正确的网络地址，并仅允许 Windows 防火墙的专用网络访问。配对有效期为 12 小时，关闭共享将立即撤销访问。' : 'If unreachable, choose the correct network address and allow Archiver through Windows Firewall on private networks only. Sessions last 12 hours; disabling sharing revokes access.'}</p>
        </div>
      </div>}
    </>}
    {error && <p role="alert" className="mt-3 text-xs text-red-400">{error}</p>}
  </section>;
}
