# Archiver

### Navigation and background tasks

Browse has a shared Back history for account pages, collections and daily feeds,
including the previous filter, post, media and playback position. Alt+Left goes
back; the desktop shell also offers a return button for pages opened from
Tracking or Sync. Browse's **Archive accounts** lists local content; **Tracking**
manages future synchronization.

**Preserved posts** opens the shared `未分类` collection, with platform and original
account search and a button to open its folder. Untrack and archive cleanup show
estimated keep/delete counts before confirmation. **Delete post** removes local
files after 30 seconds; clicking Delete again within that window cancels deletion.
Deletion does not display a toast. Background tasks retain cleanup
results and failures, show account names and kept/deleted counts, and offer Retry.
The compact task control remains available in fullscreen.

Settings show load failures, unsaved changes and save progress. Theme, language,
download folder, mobile access and mirror controls apply immediately; other
options require Save, and configuration-folder changes require a restart.
**Low resource sync** uses one account and one media task at a time, longer request
intervals, and a default 2048 KiB/s media limit. The per-account limit is configurable
(0 means unlimited outside low resource mode); concurrent accounts in normal mode
can use more aggregate bandwidth. Hidden sync pages stop polling logs and refresh
status less often. Press **?** in Browse for player controls. Calendar dates open
with a double-click or Enter.

The **Home** button inside Browse also preserves its previous list and post/media
position when returning from accounts or collections. Clicking Home while already
there does not reload or reshuffle it.

**Deleted → Clear deleted history** clears completed entries from the list only.
It preserves pending deletions, errors, and the records that prevent deleted
posts from being downloaded again. It does not delete any additional media.

Account-list and Browse account pages share one **Untrack** confirmation, which
explains that liked or saved posts are preserved in 未分类 and remaining posts are deleted in the background.
Sync progress uses the current run's queued posts instead of lifetime archive
totals. Streaming downloaders show `?` until a run total is known.

Switching away from **Browse** and back preserves the current list, post, media,
and position for the running session. Playback pauses while Browse is inactive
and does not automatically resume when returning. Opening a specific account,
daily list, or sync playlist still navigates to that requested destination.

### Background account deletion

Account-wide deletion runs in a persistent background queue with progress and
failure notices. You can keep browsing while it scans and removes files; there
is no 30-second delay. Interrupted account jobs resume after restart. Normal
sync waits until account deletion finishes to avoid downloading the same account
while it is being removed.

Accounts under **Archived only** also have a **Delete** button and right-click
Delete action. After confirmation, unprotected posts for that account are removed in
the background, and the account list refreshes when the job completes.

### Portrait mirror (desktop)

In **Settings → Portrait mirror**, select a second display and enable mirroring.
Portrait images and videos appear on both screens; the second screen fits the media
without cropping and stays silent. Playback, seeking, speed, looping, and media
changes follow the main player, with periodic drift correction (not frame-locked).
Landscape media, grid pages, minimizing, and tray mode hide the mirror. Keep the
main window on a different display. Hover the mirror for controls; Escape closes
it for the current media. A disconnected monitor does not interrupt main playback.
The preference is saved in the existing configuration folder; no database or media
paths are changed. Mirroring adds a second video decoder, so very demanding videos
may require disabling it on slower hardware.

Archiver is a Windows desktop application for continuously backing up creator media from **X**, **Douyin**, **Bilibili**, and **Xiaohongshu**. It combines account tracking, incremental and complete synchronization, archive maintenance, remote-availability checks, Telegram control, and a local media viewer in one application.

[![Release](https://img.shields.io/github/v/release/GH-Acho177/archiver?display_name=tag)](https://github.com/GH-Acho177/archiver/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows-0078d4)](https://github.com/GH-Acho177/archiver/releases)
[![Python](https://img.shields.io/badge/python-3.12-3776ab)](https://www.python.org/)

## What Archiver does

- Tracks accounts across four platforms and organizes them into creator groups.
- Runs fast recent-post **Update** syncs or completeness-focused **Full** syncs.
- Uses account- and post-level concurrency while applying platform-specific throttling.
- Scans local files instead of relying only on downloader archive records.
- Reports local posts, posts available remotely, matched posts, and downloads per account.
- Detects missing, remotely unavailable, and corrupt local media.
- Groups multi-image and mixed-media posts as a single post.
- Finds duplicate files within creator groups and isolates cross-account duplicates.
- Downloads individual post URLs and missing posts discovered during verification.
- Provides per-account progress cards, scoped logs, summaries, retry controls, and history.
- Supports remote status, sync control, account management, and URL submission through Telegram.
- Includes a local TikTok-style Viewer with Home, Liked, Saved, Deleted, and account grids.
- Provides a publication-date calendar with daily post totals, unseen counts, and playback.

## Main workflow

The desktop application has four destinations:

| Page | Purpose |
|---|---|
| **Sync** | Start or stop synchronization, choose Update or Full mode, run maintenance, download a URL, inspect progress, retry failed accounts, review logs/history, and open the Daily list calendar. |
| **Browse** | Review the local archive, react to posts, browse collections, and open account grids. |
| **Account** | Add, search, group, move, inspect, verify, rename, or remove tracked accounts. |
| **Setting** | Configure download location, workers, pacing, scheduling, cookies, Viewer playback, language, theme, Telegram, and databases. |

Archiver opens on **Browse**, with the archive occupying the main canvas. Browse, Account, and Setting are available in the top navigation. **Sync now** and **Sync page** are grouped in the upper-right: the former starts an Update sync after choosing account groups, while the latter opens the full controls and history. The right-hand workspace contains the Daily list calendar and can be collapsed for more viewing space. Fullscreen removes all surrounding navigation. Keyboard navigation retains `Ctrl+1` for Sync, `Ctrl+2` for Browse, `Ctrl+3` for Account, and `Ctrl+4` for Setting; `Ctrl+F` focuses the active search field and `Ctrl+S` saves Settings.

## Synchronization modes

### Update

Update is optimized for frequent runs. It begins with the newest posts and stops after reaching content already present locally. This makes it suitable for catching recent posts before they are removed without enumerating an account's entire history every time.

### Full

Full mode works toward archive completeness. It enumerates the remote history available to the platform client, compares it with local post IDs, downloads missing posts, and verifies whether local posts are still available remotely. Optional day limits can restrict the remote range.

Platform APIs can rate-limit, hide, paginate inconsistently, or return incomplete lists. Archiver reports incomplete verification instead of treating an uncertain result as a deletion.

### Maintenance

Maintenance is group-selectable and local-first. It scans files across account folders in each selected creator group:

- Same-content duplicates in one account folder are reduced to the best-titled copy.
- Same-content files found across different account folders are moved out of the originals and placed in the group's `duplicated` folder.
- Sync is blocked while a `duplicated` folder still contains unresolved files, preventing automatic redownload loops.

## Archive Viewer

Browse presents posts in a randomized feed. Accounts are sampled evenly, unseen and less-recently viewed posts receive more weight, and newer releases receive an additional boost. Reopening Browse creates a fresh sequence.

Viewer features include:

- Multi-file posts with horizontal media navigation.
- Full-monitor playback and responsive portrait/landscape sizing.
- Per-account, Liked, Saved, and Deleted grids.
- Newest-first and random account playback.
- Likes, saves, view history, last-seen weighting, and keyboard controls.
- Shared theme, default volume, and loop settings.
- Browse navigation is arranged vertically above the account avatar, with no visible feed scrollbar and minimal playback margins. Wheel, touch, and keyboard navigation remain available.
- Entering Browse leaves videos paused. Opening a post or playlist, or navigating through posts and media, enables autoplay; background and hidden playback remain paused.
- From a daily playlist, the account avatar opens that account's posts. A separate **Daily list** button opens the selected day's grid.
- Controls remain visible in normal and maximized windows. In fullscreen they auto-hide; only the first media in a post briefly shows controls automatically.
- Hover over the top-left corner of fullscreen account view to reveal **Back**. From playback it returns to the account grid; from the grid it returns to the previous page.
- Startup restores a saved metadata index and scans the archive in the background instead of waiting for the media disk. The first launch builds the cache while the viewer shows an indexing message.

### Daily list and sync playlists

Use the calendar in the right-hand workspace, or open **Sync → Daily list** for the expanded calendar. Large numbers are calendar dates; smaller badges show only the unseen posts remaining. Days with nothing unseen have no badge, and the month summary shows the remaining unseen count. Select a day, then choose **Play all** or **Play unseen**. Today and month navigation are available; selected-date details are not repeated below the calendar.

Daily lists use the publication date recorded in archive filenames, **not the download date**. Posts without a known publication date remain available in Browse but are not assigned to a calendar day. Multi-file posts count once, and posts marked for deletion are excluded.

Calendar requests use the cached index. Changes to archive metadata trigger a background refresh. For files changed outside Archiver, use **Setting → Viewer → Refresh local archive** to request a manual background scan; this does not download posts. Existing counts remain visible while it runs. Unseen playback keeps a stable session sequence so marking a post viewed does not skip later posts.

For a download-based playlist instead, select one or more runs in **Sync → History** and play their downloaded posts.

Useful shortcuts:

| Key | Action |
|---|---|
| `↑` / `↓` | Previous or next post |
| `←` / `→` | Previous/next image, or seek video timeline |
| Hold `→` | Temporarily speed up video playback |
| `Space` | Pause or resume video |
| `L` | Like |
| `S` | Save |
| `D` | Mark for deletion |
| `F` or double-click | Enter or leave fullscreen |
| `Esc` | Leave fullscreen |

### Delayed deletion

Marking a post for deletion schedules every media file belonging to that post for deletion after 30 seconds. Removing the mark during that window cancels the job. The queue is durable across restarts, and choosing **Quit** from the tray completes all pending jobs immediately. Closing the window with `X` only sends Archiver to the tray.

Deleted posts remain as non-playable records in the **Deleted** collection and are excluded from future account sync downloads. The Viewer database is stored in the active profile's `viewer.db` (by default `config/viewer.db`).

## Mobile viewing (same Wi-Fi)

Open **Setting → Mobile access** on the desktop. Select your private LAN IPv4 address and enable sharing. Scan the QR code with your phone, then enter the six-digit pairing code shown on the desktop. If Windows Firewall prompts, allow Archiver on **private networks only**. Both devices must be able to reach each other; guest Wi-Fi/client isolation can prevent this.

- Home, Liked, Saved, account grids, and a publication-date calendar are available in the phone browser.
- Tap a post to play, swipe left/right between media, and up/down between posts. Likes, saves, and viewed status are shared with the desktop.
- Browsers may require a tap to start video with sound. Media is streamed in its original format with range-request support for seeking; formats unsupported by the phone are not transcoded yet.
- Pairing codes expire after five minutes and rotate after successful pairing. Device sessions last 12 hours. **Revoke all devices** removes paired access; disabling sharing also revokes sessions.
- Sharing is off by default and must be enabled again after restarting Archiver. The PC must remain on and Archiver must remain running (it can stay in the tray).
- This is a separate viewer-only service: it does not expose desktop settings, credentials, sync administration, or file-deletion controls. Pairing codes and session tokens are held in memory, not saved to your profile.

**Use only a trusted private network.** This initial version uses unencrypted HTTP, not HTTPS. Do not use public Wi-Fi, configure router port forwarding, or expose the service to the internet. Already downloaded media cannot be withdrawn by revoking access. There is no remote-access or offline mode yet.

## Installation

Download the latest Windows installer from [GitHub Releases](https://github.com/GH-Acho177/archiver/releases/latest).

On first launch:

1. Open **Setting** and choose a writable download directory.
2. Import cookies for the platforms you use.
3. Open **Account**, add a profile link, and assign or create its creator group.
4. Return to **Sync** and run Update.

## Authentication

Export Netscape-format `cookies.txt` files from a browser session already logged into each platform. One option is [Get cookies.txt LOCALLY](https://chromewebstore.google.com/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc).

Import each file from **Setting → Cookies**. Cookies and browser profiles are local runtime data and are excluded from Git.

Douyin account enumeration uses one dedicated **headless Edge** process per sync when required by the platform. It reuses that process for all Douyin accounts, so synchronization does not create visible Edge windows or compete with GPU-heavy desktop applications. Do not use the dedicated profile for ordinary browsing; Archiver manages it during scans.

If manual browser verification is required, set `ARCHIVER_DOUYIN_HEADLESS=0` before launching Archiver to opt into one minimized visible Edge window. If Archiver cannot establish browser control, it stops further browser launches for that sync instead of repeatedly opening blank windows.

## Adding accounts

Paste a profile URL into **Account → Add account**. Archiver resolves the platform, stable account identifier, display name, avatar, and local account folder. Duplicate accounts are rejected whether they are submitted from the desktop app or Telegram.

Supported inputs include:

| Platform | Examples |
|---|---|
| X | `https://x.com/username` or a username |
| Douyin | A profile/share link or `sec_uid` |
| Bilibili | `https://space.bilibili.com/UID` or a UID |
| Xiaohongshu | A profile link, share message, or `xhslink.cn` short link |

Renaming a creator group also renames its archive folder and rewrites stored path references. Each account page has a **Delete account** button. After confirmation, untracking preserves liked or saved posts in the shared 未分类 folder and permanently deletes the remaining posts in the background, without a keep-posts option, 30-second delay, or undo. Other accounts in the same creator group are unaffected. Untracking is blocked during an active download. Downloader records are removed after media deletion, and empty creator groups are cleaned automatically. In Telegram, reply `DELETE` to confirm untracking and deletion of unprotected posts. Individual post deletion still retains its 30-second undo window.

## Telegram bot

Create a bot with [@BotFather](https://t.me/BotFather), then paste its token into **Setting → Telegram bot** and select **Save & Start**. The first user to contact a new bot becomes the allowed user.

Commands:

| Command | Description |
|---|---|
| `/status` | Show whether a sync is running and list active account progress. |
| `/sync` | Start an Update sync for all accounts. |
| `/sync full` | Start a Full sync for all accounts. |
| `/stop` | Request cancellation of the current sync. |
| `/accounts` | List tracked accounts with stable numbers. |
| `/deleteaccount NUMBER` | Start a confirmed account-removal flow. |
| `/cancel` | Cancel the current guided action. |

Sending a supported post URL queues a one-off download. Sending a profile link starts the guided account-add flow. Accounts may be added while a sync is running, but operations that would conflict with active archive mutation remain guarded.

## Download layout

```text
<download path>/
├── Creator name/
│   ├── Account A [platform]/
│   │   └── post media
│   ├── Account B [platform]/
│   │   └── post media
│   └── duplicated/
└── Unassigned/
```

File names include the post title when available and retain the stable post ID so local scanning, grouping, verification, and redownload operations remain possible when titles change.

## Run from source

Requirements:

- Windows 10 or newer
- Python 3.12
- Node.js and npm
- Microsoft Edge/WebView2 Runtime
- `gallery-dl`, `yt-dlp`, `ffmpeg`, and `ffprobe` on `PATH` or in `packaging/`

Using [uv](https://docs.astral.sh/uv/):

```powershell
uv sync --dev
cd ui
npm install
npm run build
cd ..
uv run python run_api.py
```

Using an existing Python 3.12 environment:

```powershell
python -m pip install -e .
cd ui
npm install
npm run build
cd ..
python run_api.py
```

The standalone Viewer entry point remains available for development:

```powershell
python run_viewer.py
```

## Build a Windows release

Place these external tools in `packaging/`:

| File | Project |
|---|---|
| `gallery-dl.exe` | [mikf/gallery-dl](https://github.com/mikf/gallery-dl/releases) |
| `yt-dlp.exe` | [yt-dlp/yt-dlp](https://github.com/yt-dlp/yt-dlp/releases) |
| `ffmpeg.exe`, `ffprobe.exe` | [yt-dlp/FFmpeg-Builds](https://github.com/yt-dlp/FFmpeg-Builds/releases) |

Then build the frontend and application:

```powershell
cd ui
npm install
npm run build
cd ..
uv run pyinstaller packaging/Archiver.spec
```

The onedir build is written to `dist/Archiver/`. Compile `packaging/installer.iss` with [Inno Setup](https://jrsoftware.org/isinfo.php) to create the installer.

The downloader binaries, runtime databases, cookies, browser profiles, downloads, and the separate DigiViewer project are intentionally excluded from this repository.

## Project layout

```text
run_api.py                 Desktop entry point, tray integration, and API host
run_viewer.py              Standalone Viewer development entry point
src/
  api.py                   Sync engine, REST API, verification, bot orchestration
  config.py                Platform configuration and runtime paths
  creator_store.py         Creator groups and tracked-account persistence
helpers/
  douyin_browser.py        Edge-based Douyin account enumeration
  f2_user.py               Douyin account downloader
  f2_one.py                Douyin single-post downloader
  tg_bot.py                Lightweight Telegram long-polling client
  xiaohongshu_user.py      Xiaohongshu account support
ui/
  src/                     React and TypeScript Archiver interface
  dist/                    Production frontend bundled by PyInstaller
viewer/
  app.py                   Viewer API, index, state, and deletion queue
  static/                  Viewer interface
packaging/
  Archiver.spec            PyInstaller configuration
  installer.iss            Inno Setup configuration
```

## Local data and safety

Archiver writes user state beneath `config/`, downloads beneath the configured archive path, and logs beneath `logs/`. These locations are ignored by Git.

If you selected a different profile directory, Archiver continues using that directory. The disposable `viewer_index_cache.json` is stored alongside the profile's database; it accelerates startup and does not replace the database. Updates should preserve the existing profile and download paths. Runtime caches, databases, and credentials must not be committed.

- File deletion is restricted to resolved paths inside the configured archive root.
- Destructive account and database actions require explicit confirmation.
- Remote-list uncertainty remains **Unchecked** instead of being misreported as deleted.
- Maintenance never treats unresolved remote metadata as proof that a local file should be removed.

## License

No license file is currently included. Unless the repository owner states otherwise, all rights are reserved.
