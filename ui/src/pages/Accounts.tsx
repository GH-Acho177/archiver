import { useCallback, useEffect, useRef, useState } from "react";
import {
  addCreator, addEntryFromLink, assignEntry, getAccounts,
  getViewerAccounts, deleteArchivedAccount,
  removeCreator, removeEntry, renameCreator, clearEntryArchive,
  avatarUrl,

  PLATFORM_META, type AccountsData, type Creator, type Entry,
  type ViewerAccount,
} from "../api";
import { PlatformChip } from "../components/PlatformChip";
import { ContextMenu, type MenuItem } from "../components/ContextMenu";
import { useLang } from "../i18n";
import { UntrackDialog } from '../components/UntrackDialog';
import { ArchiveMaintenance } from '../components/ArchiveMaintenance';
import { IconButton } from '../components/IconButton';

// ── Helpers ───────────────────────────────────────────────────────────────────

function accountId(entry: Entry): string {
  return entry.handle.includes("|") ? entry.handle.split("|").pop()! : entry.handle;
}

function displayName(entry: Entry): string {
  return entry.handle.includes("|") ? entry.handle.split("|")[0] : entry.handle;
}

// ── Avatar image ──────────────────────────────────────────────────────────────

function AvatarImg({ platform, accId }: { platform: string; accId: string }) {
  const [ok, setOk] = useState(true);

  useEffect(() => {
    setOk(true);
  }, [platform, accId]);

  if (!ok) {
    return <PlatformChip platform={platform} className="w-20 h-20 p-4" />;
  }
  return (
    <img
      src={avatarUrl(platform, accId)}
      loading="lazy"
      alt=""
      onError={() => setOk(false)}
      className="w-20 h-20 rounded-full shrink-0 object-cover bg-panel"
    />
  );
}

// ── Posts modal ───────────────────────────────────────────────────────────────

function EntryRow({
  entry, creators, archive, onRefresh,
}: { entry: Entry; creators: Creator[]; archive?: ViewerAccount; onRefresh: () => void }) {
  const { t } = useLang();
  const [menu, setMenu]           = useState(false);
  const [menuPos, setMenuPos]     = useState({ x: 0, y: 0 });
  const [showPosts, setShowPosts] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveNotice, setArchiveNotice] = useState("");
  const aid   = accountId(entry);
  const dname = displayName(entry);
  const openAccount = () => window.dispatchEvent(
    new CustomEvent("archiver:open-viewer", { detail: `${entry.platform}:${aid}` })
  );




  const moveTargets = creators.filter(c => c.id !== entry.creator_id);
  const moveSubmenu: MenuItem[] = [
    ...moveTargets.map(c => ({
      label: c.name,
      onClick: () => assignEntry(entry.id, c.id).then(onRefresh),
    })),
    ...(entry.creator_id ? [
      ...(moveTargets.length > 0 ? [{ label: "", divider: true, onClick: () => {} }] : []),
      { label: t("ctx.unassign"), onClick: () => assignEntry(entry.id, null).then(onRefresh) },
    ] : []),
    ...(moveTargets.length > 0 || entry.creator_id ? [{ label: "", divider: true, onClick: () => {} }] : []),
    { label: `${t("acc.create")} "${dname}"`, onClick: () => addCreator(dname).then(c => assignEntry(entry.id, c.id)).then(onRefresh) },
  ];

  const menuItems: MenuItem[] = [
    { label: t("ctx.posts"),       onClick: () => setShowPosts(true) },
    { label: t("acc.open_account"), onClick: openAccount },
    {
      label: t("ctx.clear_archive"),
      onClick: () => setConfirmArchive(true),
    },
    { label: "", divider: true,    onClick: () => {} },
    { label: t("ctx.move_to"),     submenu: moveSubmenu, onClick: () => {} },
    { label: "", divider: true,    onClick: () => {} },
    { label: t("ctx.remove_acc"), danger: true, onClick: () => setConfirmRemove(true) },
  ];

  const openAt = (x: number, y: number) => {
    setMenuPos({ x, y });
    setMenu(true);
  };

  return (
    <>
      <div
        className="flex items-center gap-3 px-3 py-3 hover:bg-hover group transition-colors relative"
        onContextMenu={e => { e.preventDefault(); openAt(e.clientX, e.clientY); }}
        onDoubleClick={event => { if (!(event.target as HTMLElement).closest('button,input,a')) openAccount(); }}
      >
        <AvatarImg platform={entry.platform} accId={aid} />
        <div className="flex-1 min-w-0">
          <div className="text-sm text-text truncate font-medium">{dname}</div>
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-dim mt-0.5">
            <span>{entry.platform}</span>
            {archive ? (
              <span>{archive.posts.toLocaleString()} archived posts</span>
            ) : (
              null
            )}
          </div>
        </div>

        <button
          onClick={event => { event.stopPropagation(); setConfirmRemove(true); }}
          className="rounded border border-red-500/30 px-2.5 py-1 text-xs text-red-400 hover:bg-red-500/10"
        >{t('ctx.remove_acc')}</button>

        <button
          onClick={e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); openAt(r.left, r.bottom + 4); }}
          aria-label={t("acc.actions")} className="text-dim hover:text-text text-sm px-2"
        >
          ⋯
        </button>
        {menu && <ContextMenu items={menuItems} onClose={() => setMenu(false)} x={menuPos.x} y={menuPos.y} />}
      </div>
      {showPosts && <ArchiveMaintenance platform={entry.platform} accountId={aid} name={dname} onClose={() => setShowPosts(false)} />}
      {archiveNotice && (
        <div className="fixed right-5 bottom-5 z-[250] max-w-sm rounded-md border border-border bg-panel px-4 py-3 text-xs text-text shadow-xl">
          {archiveNotice}
        </div>
      )}
      {confirmRemove && <UntrackDialog name={dname} platform={entry.platform} accountId={accountId(entry)} onClose={() => setConfirmRemove(false)}
        onConfirm={async () => { await removeEntry(entry.id); window.dispatchEvent(new Event('archiver:task-started')); onRefresh(); }} />}
      {confirmArchive && (
        <div className="fixed inset-0 z-[240] flex items-center justify-center bg-black/50">
          <div className="w-96 rounded-lg border border-border bg-panel p-5 shadow-xl">
            <h2 className="mb-2 font-semibold text-text">{t("ctx.clear_archive_title")}</h2>
            <p className="mb-1 text-sm text-text">{dname}</p>
            <p className="mb-5 text-xs text-dim">{t("ctx.clear_archive_confirm")}</p>
            <div className="flex justify-end gap-2">
              <button
                disabled={archiveBusy}
                onClick={() => setConfirmArchive(false)}
                className="rounded px-4 py-1.5 text-sm text-dim hover:bg-hover hover:text-text disabled:opacity-50">
                {t("cancel")}
              </button>
              <button
                disabled={archiveBusy}
                onClick={async () => {
                  setArchiveBusy(true);
                  try {
                    const result = await clearEntryArchive(entry.id);
                    setConfirmArchive(false);
                    setArchiveNotice(t(
                      result.cleared ? "ctx.clear_archive_done" : "ctx.clear_archive_empty"
                    ));
                    setTimeout(() => setArchiveNotice(""), 3000);
                  } catch (error: unknown) {
                    setArchiveNotice(error instanceof Error ? error.message : String(error));
                    setTimeout(() => setArchiveNotice(""), 4000);
                  } finally {
                    setArchiveBusy(false);
                  }
                }}
                className="rounded bg-red-600 px-4 py-1.5 text-sm text-white hover:opacity-90 disabled:opacity-50">
                {archiveBusy ? "…" : t("ctx.clear_archive_action")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ── Creator group ─────────────────────────────────────────────────────────────
function CreatorGroup({
  creator, entries, allCreators, archiveByKey, onRefresh,
}: { creator: Creator; entries: Entry[]; allCreators: Creator[]; archiveByKey: Map<string, ViewerAccount>; onRefresh: () => void }) {
  const { t } = useLang();
  const [menu, setMenu]         = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [nameVal, setNameVal]   = useState(creator.name);

  const commitRename = async () => {
    setRenaming(false);
    if (nameVal.trim() && nameVal.trim() !== creator.name) {
      await renameCreator(creator.id, nameVal.trim());
      onRefresh();
    } else {
      setNameVal(creator.name);
    }
  };

  const menuItems: MenuItem[] = [
    { label: t("ctx.rename"),       onClick: () => setRenaming(true) },
    { label: t("ctx.delete_group"), danger: true, onClick: () => removeCreator(creator.id).then(onRefresh) },
  ];

  return (
    <div className="border border-border rounded-md overflow-hidden mb-3">
      <div className="flex items-center gap-2 px-3 py-2 bg-panel group relative">
        <div className="w-1 h-4 rounded-full bg-accent shrink-0" />
        {renaming ? (
          <input
            autoFocus
            value={nameVal}
            onChange={e => setNameVal(e.target.value)}
            onBlur={commitRename}
            onKeyDown={e => {
              if (e.key === "Enter") commitRename();
              if (e.key === "Escape") { setRenaming(false); setNameVal(creator.name); }
            }}
            className="flex-1 bg-bg border border-accent rounded px-2 py-0.5 text-sm text-text focus:outline-none"
          />
        ) : (
          <span className="flex-1 font-semibold text-sm text-text">{creator.name}</span>
        )}
        <span className="text-xs text-dim">{entries.length}</span>
        <button
          onClick={() => setMenu(v => !v)}
          className="opacity-0 group-hover:opacity-100 text-dim hover:text-text transition-opacity px-1"
        >
          ⋯
        </button>
        {menu && <ContextMenu items={menuItems} onClose={() => setMenu(false)} />}
      </div>

      <div className="bg-bg divide-y divide-border/50">
        {entries.length === 0 ? (
          <p className="px-3 py-3 text-xs text-dim italic">{t("acc.no_entries")}</p>
        ) : (
          entries.map(e => (
            <EntryRow key={e.id} entry={e} creators={allCreators}
              archive={archiveByKey.get(`${e.platform}:${accountId(e)}`)} onRefresh={onRefresh} />
          ))
        )}
      </div>
    </div>
  );
}

// ── Add Entry modal ───────────────────────────────────────────────────────────

function AddEntryModal({
  onAdd, onClose,
}: { onAdd: () => void; onClose: () => void }) {
  const { t } = useLang();
  const [url, setUrl]     = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy]   = useState(false);
  const [groups, setGroups] = useState<Creator[]>([]);
  const [choosingGroup, setChoosingGroup] = useState(false);
  const [added, setAdded] = useState<{
    id: string; platform: string; handle: string; display: string;
  } | null>(null);

  const finish = () => {
    onAdd();
    onClose();
  };

  const submit = async () => {
    const u = url.trim();
    if (!u) { setError(t("entry.required")); return; }
    setBusy(true);
    setError("");
    try {
      const entry = await addEntryFromLink(u);
      setAdded(entry);
      const accounts = await getAccounts();
      setGroups(accounts.creators);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-panel border border-border rounded-lg w-96 p-5 shadow-xl">
        <h2 className="font-semibold text-text mb-4">{t("entry.title")}</h2>

        {added && choosingGroup ? (
          <div className="mb-4">
            <p className="text-sm text-text mb-2">
              {t("entry.choose_group")}
            </p>
            <div className="max-h-60 overflow-y-auto border border-border rounded-md">
              {groups.length === 0 ? (
                <p className="px-3 py-2 text-xs text-dim">
                  {t("entry.no_groups")}
                </p>
              ) : groups.map(group => (
                <button
                  key={group.id}
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError("");
                    try {
                      await assignEntry(added.id, group.id);
                      finish();
                    } catch (e: unknown) {
                      setError(e instanceof Error ? e.message : String(e));
                      setBusy(false);
                    }
                  }}
                  className="w-full px-3 py-2 text-left text-sm text-text hover:bg-hover border-b border-border/40 last:border-b-0 disabled:opacity-50"
                >
                  {group.name}
                </button>
              ))}
            </div>
          </div>
        ) : added ? (
          <div className="mb-4">
            <p className="text-sm text-text mb-2">
              {t("entry.group_prompt").replace("{name}", added.display)}
            </p>
          </div>
        ) : (
          <>
            <label className="block text-xs text-dim mb-1">{t("entry.handle")}</label>
            <input
              autoFocus
              value={url}
              onChange={e => setUrl(e.target.value)}
              onKeyDown={e => e.key === "Enter" && !busy && submit()}
              placeholder={t("entry.link_hint")}
              className="w-full px-3 py-1.5 rounded bg-bg border border-border text-text text-sm
                         placeholder:text-dim focus:outline-none focus:border-accent mb-4"
            />
          </>
        )}

        {error && <p className="text-red-400 text-xs mb-3">{error}</p>}

        <div className="flex justify-end gap-2">
          {added && choosingGroup ? (
            <button
              onClick={() => setChoosingGroup(false)}
              disabled={busy}
              className="px-4 py-1.5 rounded text-sm text-dim hover:text-text hover:bg-hover transition-colors disabled:opacity-50"
            >
              {t("back")}
            </button>
          ) : added ? (
            <>
              <button onClick={() => setChoosingGroup(true)} disabled={busy}
                className="px-4 py-1.5 rounded text-sm text-dim hover:text-text hover:bg-hover transition-colors disabled:opacity-50">
                {t("entry.choose_existing")}
              </button>
              <button
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError("");
                  try {
                    const creator = await addCreator(added.display);
                    await assignEntry(added.id, creator.id);
                    finish();
                  } catch (e: unknown) {
                    setError(e instanceof Error ? e.message : String(e));
                    setBusy(false);
                  }
                }}
                className="px-4 py-1.5 rounded text-sm bg-accent text-white hover:opacity-90 transition-opacity disabled:opacity-50">
                {busy ? "…" : t("entry.create_group")}
              </button>
            </>
          ) : (
            <>
              <button onClick={onClose}
                className="px-4 py-1.5 rounded text-sm text-dim hover:text-text hover:bg-hover transition-colors">
                {t("cancel")}
              </button>
              <button onClick={submit} disabled={busy}
                className="px-4 py-1.5 rounded text-sm bg-accent text-white hover:opacity-90 transition-opacity disabled:opacity-50">
                {busy ? "…" : t("entry.add")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Accounts page ─────────────────────────────────────────────────────────────
function ArchivedAccountRow({ account }: { account: ViewerAccount }) {
  const { t } = useLang();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [menu, setMenu] = useState<{x: number; y: number} | null>(null);
  const base = ((window as unknown as Record<string, unknown>).__apiBase as string) || '';
  const ask = () => { setError(''); setConfirm(true); };
  return <>
    <div className="flex w-full items-center gap-3 px-3 py-3 hover:bg-hover transition-colors"
      onContextMenu={event => { event.preventDefault(); setMenu({x: event.clientX, y: event.clientY}); }}>
      <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => window.dispatchEvent(
        new CustomEvent('archiver:open-viewer', {detail: `${account.platform}:${account.account_id}`}))}>
        <img src={`${base}/viewer/${account.avatar}`} alt="" className="h-9 w-9 rounded-full object-cover" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-text">{account.account}</span>
          <span className="block text-xs text-dim">{account.platform} · {account.posts} posts{account.group ? ` · ${account.group}` : ''}</span>
        </span>
        <span className="text-xs text-accent">{t("acc.open_account")}</span>
      </button>
      <button className="rounded border border-red-500/30 px-2.5 py-1 text-xs text-red-400 hover:bg-red-500/10" onClick={ask}>{t('acc.delete_archive')}</button>
      {menu && <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} items={[
        {label: t('acc.delete_archive'), danger: true, onClick: ask},
      ]} />}
    </div>
    {confirm && <UntrackDialog archived name={account.account} platform={account.platform} accountId={account.account_id}
      onClose={() => setConfirm(false)} onConfirm={async () => {
        await deleteArchivedAccount(account.platform, account.account_id);
        window.dispatchEvent(new Event('archiver:task-started'));
      }} />}
  </>;
}

export default function Accounts({ active }: { active: boolean }) {
  const { t, lang } = useLang();
  const [loadError, setLoadError] = useState('');
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [data, setData]               = useState<AccountsData>({ creators: [], entries: [] });
  const [showAdd, setShowAdd]         = useState(false);
  const [newGroup, setNewGroup]       = useState("");
  const [addingGroup, setAddingGroup] = useState(false);
  const [search, setSearch]           = useState("");
  const [archiveAccounts, setArchiveAccounts] = useState<ViewerAccount[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    setLoadingAccounts(true);
    try {
      await Promise.all([
        getAccounts().then(setData),
        getViewerAccounts().then(archived => setArchiveAccounts(archived.accounts)),
      ]);
      setLoadError('');
    } catch (reason) { setLoadError(String(reason)); }
    finally { setLoadingAccounts(false); }
  }, []);

  useEffect(() => { if (active) refresh(); }, [active, refresh]);
  useEffect(() => {
    const deleted = () => { if (active) void refresh(); };
    window.addEventListener('archiver:account-deletion-finished', deleted);
    return () => window.removeEventListener('archiver:account-deletion-finished', deleted);
  }, [active, refresh]);

  useEffect(() => {
    if (!active) return;
    const focusSearch = () => searchRef.current?.focus();
    window.addEventListener("archiver:focus-search", focusSearch);
    return () => window.removeEventListener("archiver:focus-search", focusSearch);
  }, [active]);

  const grouped = new Map<string | null, Entry[]>();
  grouped.set(null, []);
  data.creators.forEach(c => grouped.set(c.id, []));
  data.entries.forEach(e => {
    const key = e.creator_id ?? null;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(e);
  });

  const unassigned = grouped.get(null) ?? [];
  const query = search.trim().toLocaleLowerCase();
  const entryMatches = (entry: Entry) => !query || [
    displayName(entry), accountId(entry), entry.handle, entry.platform,
  ].some(value => value.toLocaleLowerCase().includes(query));
  const visibleUnassigned = unassigned.filter(entryMatches);
  const visibleGroups = data.creators.map(creator => {
    const entries = grouped.get(creator.id) ?? [];
    const groupMatches = query && creator.name.toLocaleLowerCase().includes(query);
    return {
      creator,
      entries: groupMatches ? entries : entries.filter(entryMatches),
    };
  }).filter(group => !query || group.entries.length > 0);
  const visibleAccountCount = visibleUnassigned.length
    + visibleGroups.reduce((total, group) => total + group.entries.length, 0);
  const trackedKeys = new Set(data.entries.map(entry => `${entry.platform}:${accountId(entry)}`));
  const archiveByKey = new Map(
    archiveAccounts.map(account => [`${account.platform}:${account.account_id}`, account] as const)
  );
  const archivedOnly = archiveAccounts.filter(account => {
    if (trackedKeys.has(`${account.platform}:${account.account_id}`)) return false;
    if (!query) return true;
    return [account.account, account.account_id, account.platform, account.group]
      .some(value => value.toLocaleLowerCase().includes(query));
  });

  const createGroup = async () => {
    const n = newGroup.trim();
    if (!n) return;
    await addCreator(n);
    setNewGroup("");
    setAddingGroup(false);
    refresh();
  };

  return (
    <div className="flex flex-col h-full bg-bg">
      {loadError && <div className="flex items-center gap-3 px-5 py-2 text-xs text-red-400" role="alert">{loadError}<button disabled={loadingAccounts} onClick={refresh}>{lang === 'zh' ? '重试' : 'Retry'}</button></div>}
      {/* Header */}
      <div className="page-toolbar shrink-0">
        <div className="flex items-center gap-2">
          <h1 className="mr-3">{lang === 'zh' ? '账号' : 'Accounts'}</h1>
          {addingGroup ? (
            <>
              <input autoFocus value={newGroup} onChange={e => setNewGroup(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") createGroup(); if (e.key === "Escape") { setAddingGroup(false); setNewGroup(""); } }}
                placeholder={t("acc.group_ph")}
                className="px-2 py-1 rounded bg-panel border border-accent text-text text-xs focus:outline-none w-36"
              />
              <button onClick={createGroup}
                className="px-2 py-1 rounded text-xs bg-accent text-white hover:opacity-90">{t("acc.create")}</button>
              <button onClick={() => { setAddingGroup(false); setNewGroup(""); }}
                className="text-xs text-dim hover:text-text">{t("cancel")}</button>
            </>
          ) : (
            <button onClick={() => setAddingGroup(true)}
              className="text-xs text-dim hover:text-text transition-colors">{t("acc.add_group")}</button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <IconButton label={lang === 'zh' ? '刷新' : 'Refresh'} disabled={loadingAccounts} onClick={refresh}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1" /></svg></IconButton>
          <input
            ref={searchRef}
            type="search"
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder={t("acc.search")}
            className="w-48 rounded border border-border bg-panel px-2.5 py-1.5 text-xs text-text placeholder:text-dim focus:border-accent focus:outline-none"
          />
          <button onClick={() => setShowAdd(true)}
            className="px-3 py-1.5 rounded text-xs bg-accent text-white hover:opacity-90 transition-opacity">
            {t("acc.add_account")}
          </button>
        </div>
      </div>

      {/* Scrollable list */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4">
        {data.entries.length === 0 && archiveAccounts.length === 0 ? (
          <p className="text-dim text-sm text-center mt-12">{t("acc.empty")}</p>
        ) : query && visibleAccountCount === 0 && archivedOnly.length === 0 ? (
          <p className="text-dim text-sm text-center mt-12">{t("acc.no_match")}</p>
        ) : (
          <>
            {visibleUnassigned.length > 0 && (
              <div className="border border-border rounded-md overflow-hidden mb-3">
                <div className="px-3 py-2 bg-panel text-xs text-dim font-semibold">{t("acc.unassigned")}</div>
                <div className="bg-bg divide-y divide-border/50">
                  {visibleUnassigned.map(e => (
                    <EntryRow key={e.id} entry={e} creators={data.creators}
                      archive={archiveByKey.get(`${e.platform}:${accountId(e)}`)} onRefresh={refresh} />
                  ))}
                </div>
              </div>
            )}
            {visibleGroups.map(({ creator, entries }) => (
              <CreatorGroup key={creator.id} creator={creator}
                entries={entries} allCreators={data.creators} archiveByKey={archiveByKey} onRefresh={refresh} />
            ))}
            {archivedOnly.length > 0 && (
              <div className="border border-border rounded-md overflow-hidden mb-3">
                <div className="px-3 py-2 bg-panel text-xs text-dim font-semibold">
                  Archived only · {archivedOnly.length}
                </div>
                <div className="bg-bg divide-y divide-border/50">
                  {archivedOnly.map(account => <ArchivedAccountRow key={`${account.platform}:${account.account_id}`} account={account} />)}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {showAdd && (
        <AddEntryModal onAdd={refresh} onClose={() => setShowAdd(false)} />
      )}
    </div>
  );
}
