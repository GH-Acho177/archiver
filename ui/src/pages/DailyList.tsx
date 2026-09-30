import { useEffect, useState } from 'react';
import { getDailyCalendar } from '../api';
import { useLang } from '../i18n';

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function relativeDay(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return dateKey(date);
}

export default function DailyList({ active, running, compact = false }: { active: boolean; running: boolean; compact?: boolean }) {
  const { t, lang } = useLang();
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US';
  const [day, setDay] = useState(() => relativeDay());
  const month = day.slice(0, 7);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const updated = () => setRefresh(value => value + 1);
    window.addEventListener('archiver:archive-refreshed', updated);
    return () => window.removeEventListener('archiver:archive-refreshed', updated);
  }, []);
  const [data, setData] = useState<Awaited<ReturnType<typeof getDailyCalendar>> | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setError('');
    const load = (force = false) => {
      getDailyCalendar(month, force).then(value => {
        if (cancelled) return;
        setData(value);
        if (value.refreshing) timer = setTimeout(() => load(), 1500);
      }).catch(reason => { if (!cancelled) setError(String(reason)); });
    };
    load();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [active, month, refresh, running]);
  const days = data?.month === month ? data.days : null;
  const counts = days?.[day] ?? { total: 0, unseen: 0 };
  const [year, monthNumber] = month.split('-').map(Number);
  const first = new Date(year, monthNumber - 1, 1);
  const padding = (first.getDay() + 6) % 7;
  const length = new Date(year, monthNumber, 0).getDate();
  const moveMonth = (offset: number) => setDay(dateKey(new Date(year, monthNumber - 1 + offset, 1)));
  const play = (unseen: boolean) => window.dispatchEvent(new CustomEvent('archiver:open-viewer', {
    detail: `daily:${day}:${unseen ? 'unseen' : 'all'}`,
  }));
  const smallButton = 'rounded-lg border border-border px-3 py-2 text-sm text-text hover:bg-hover';
  return <section className={`${compact ? 'daily-compact' : 'flex-1 overflow-auto p-6'}`}>
    <div className="flex items-center justify-between gap-4">
      <h2 className="text-lg font-semibold text-text" title={`${t('daily.hint')} ${t('daily.unknown_hint')}`}>{t('daily.title')}</h2>
    </div>
    <div className="daily-layout mt-6 grid lg:grid-cols-[minmax(0,1fr)_260px]">
      <div className="daily-calendar p-4 sm:p-5">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div><h3 className="text-lg font-semibold text-text">{first.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</h3>
            <p className="mt-1 text-xs text-dim" aria-live="polite">{days ? t('daily.month_count').replace('{count}', String(Object.values(days).reduce((sum, item) => sum + item.unseen, 0))) : t('loading')}</p></div>
          <div className="flex gap-2">
            <button className={smallButton} onClick={() => setDay(relativeDay())}>{t('daily.today')}</button>
            <button className={smallButton} aria-label={t('daily.prev_month')} onClick={() => moveMonth(-1)}>‹</button>
            <button className={smallButton} aria-label={t('daily.next_month')} onClick={() => moveMonth(1)}>›</button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1 sm:gap-2">
          {Array.from({ length: 7 }, (_, i) => <div key={`weekday-${i}`} className="pb-2 text-center text-xs font-medium text-dim">{new Date(2026, 0, 5 + i).toLocaleDateString(locale, { weekday: 'short' })}</div>)}
          {Array.from({ length: Math.ceil((padding + length) / 7) * 7 }, (_, cell) => {
            const number = cell - padding + 1;
            if (number < 1 || number > length) return <div key={cell} />;
            const key = `${month}-${String(number).padStart(2, '0')}`;
            const count = days?.[key];
            const chosen = key === day;
            const today = key === relativeDay();
            return <button key={cell} aria-pressed={chosen} aria-current={today ? 'date' : undefined}
              aria-label={`${key}: ${t('daily.unseen_badge').replace('{count}', String(count?.unseen ?? 0))}`}
              onClick={() => setDay(key)} className={`relative flex min-h-20 flex-col items-center justify-center gap-2 rounded-xl border transition-colors ${chosen ? 'border-accent bg-accent/15 text-text' : 'border-transparent text-text hover:bg-hover'}`}>
              <span className={`text-xl font-semibold leading-none tabular-nums ${today ? 'text-accent' : ''}`}>{number}</span>
              <span className="flex min-h-5 items-center justify-center">
                {!!count?.unseen && <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-medium leading-4 text-accent">
                  {t('daily.unseen_badge').replace('{count}', String(count.unseen))}
                </span>}
              </span>
            </button>;
          })}
        </div>
      </div>
      <aside className="daily-selection flex flex-col p-5">
        {error && <p role="alert" className="mb-3 text-sm text-red-400">{error}</p>}
        <button disabled={!days || !!error || !counts.total} onClick={() => play(false)} className="rounded-lg bg-accent px-4 py-3 text-sm text-white disabled:opacity-40">{t('daily.play_all')}</button>
        <button disabled={!days || !!error || !counts.unseen} onClick={() => play(true)} className="mt-2 rounded-lg border border-border px-4 py-3 text-sm text-text hover:bg-hover disabled:opacity-40">{t('daily.play_unseen')}</button>
      </aside>
    </div>
  </section>;
}
