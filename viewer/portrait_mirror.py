"""Optional Windows portrait display. Never changes the viewer database."""
import ctypes
from ctypes import wintypes
import json
import threading
import time
from urllib.parse import urlsplit

import webview


def monitors():
    class Info(ctypes.Structure):
        _fields_ = [('size', wintypes.DWORD), ('bounds', wintypes.RECT),
                    ('work', wintypes.RECT), ('flags', wintypes.DWORD),
                    ('device', wintypes.WCHAR * 32)]
    result = []
    user = ctypes.windll.user32
    user.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.c_void_p]
    callback_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HANDLE,
                                      wintypes.HDC, ctypes.c_void_p, wintypes.LPARAM)
    @callback_type
    def collect(handle, *_):
        info = Info()
        info.size = ctypes.sizeof(info)
        if user.GetMonitorInfoW(handle, ctypes.byref(info)):
            r = info.bounds
            result.append(dict(id=info.device, x=r.left, y=r.top,
                               width=r.right-r.left, height=r.bottom-r.top,
                               primary=bool(info.flags & 1)))
        return True
    user.EnumDisplayMonitors(None, None, collect, 0)
    return result


def valid_state(state, origin):
    """Only accept local indexed media, never arbitrary URLs in the native player."""
    if not isinstance(state, dict) or not state.get('visible'):
        return {'visible': False}
    url = urlsplit(str(state.get('src', '')))
    base = urlsplit(origin)
    if (url.scheme, url.netloc) != (base.scheme, base.netloc) or not url.path.startswith('/viewer/api/media/'):
        return {'visible': False}
    return state


def show_mirror(window, bounds):
    """Show the WinForms control tree, not only its outer HWND.

    Use the managed show lifecycle so WebView2 visibility and layout are
    refreshed together, including after a hide or display change.
    """
    from System import Action

    form = window.native
    def reveal():
        user = ctypes.windll.user32
        handle = wintypes.HWND(form.Handle.ToInt64())
        style = user.GetWindowLongW(handle, -20)
        # Do not steal focus from the primary player (which pauses on blur).
        user.SetWindowLongW(handle, -20, style | 0x08000000)  # WS_EX_NOACTIVATE
        try:
            user.SetWindowPos(handle, wintypes.HWND(-1), *bounds, 0x0010)
            form.Show()  # propagates Visible to WebView2 and its controller
            user.SetWindowPos(handle, wintypes.HWND(-1), *bounds, 0x0010)
        finally:
            user.SetWindowLongW(handle, -20, style)
    form.Invoke(Action(reveal))


class PortraitMirror:
    def __init__(self, main_window, origin, config_dir):
        self.main_window = main_window
        self.origin = origin
        self.path = config_dir / 'portrait_mirror.json'
        self.enabled, self.monitor = False, ''
        try:
            config = json.loads(self.path.read_text('utf-8'))
            self.enabled = config.get('enabled') is True
            self.monitor = str(config.get('monitor', ''))
        except (OSError, ValueError, TypeError):
            pass
        self.window = None
        self.ready = threading.Event()
        self.stop = threading.Event()
        self.state = {'visible': False}
        self.updated = 0
        self.dismissed = None
        self.error = ''
        threading.Thread(target=self._run, daemon=True).start()

    def settings(self):
        return dict(enabled=self.enabled, monitor=self.monitor, monitors=monitors(), error=self.error)

    def configure(self, enabled, monitor):
        available = monitors()
        if enabled and (len(available) < 2 or not any(m['id'] == monitor for m in available)):
            raise ValueError('Select a connected second monitor.')
        config = dict(enabled=bool(enabled), monitor=str(monitor))
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.path.with_suffix('.tmp')
        temporary.write_text(json.dumps(config), 'utf-8')
        temporary.replace(self.path)
        self.enabled, self.monitor = config['enabled'], config['monitor']
        self.dismissed = None
        return self.settings()

    def update(self, state):
        state = valid_state(state, self.origin)
        if state.get('src') != self.state.get('src'):
            self.dismissed = None
        self.state = state
        self.updated = time.monotonic()

    def command(self, action, value=0):
        if action == 'close':
            self.dismissed = self.state.get('src')
            return
        if action not in ('toggle', 'seek', 'previous', 'next', 'pause'):
            return
        payload = json.dumps(dict(type='archiver:mirror-command', action=action, value=value))
        self.main_window().evaluate_js(
            "document.querySelector('iframe[title=\"Archive Viewer\"]')?.contentWindow"
            f"?.postMessage({payload}, '*')")

    def has_focus(self):
        ctypes.windll.user32.GetForegroundWindow.restype = wintypes.HWND
        return bool(self.window and self.window.native and
                    ctypes.windll.user32.GetForegroundWindow() == self.window.native.Handle.ToInt64())

    def close(self):
        if self.stop.is_set():
            return
        self.stop.set()
        if self.window:
            self.window.destroy()

    def _run(self):
        last_bounds = None
        shown = False
        while not self.stop.wait(.2):
            try:
                main = self.main_window()
                state = self.state.copy()
                available = monitors() if self.enabled else []
                screen = next((m for m in available if m['id'] == self.monitor), None)
                visible = bool(self.enabled and screen and len(available) > 1
                               and state.get('visible') and time.monotonic()-self.updated < 1.5
                               and state.get('src') != self.dismissed and main and main.native)
                if visible:
                    handle = wintypes.HWND(main.native.Handle.ToInt64())
                    user = ctypes.windll.user32
                    visible = bool(user.IsWindowVisible(handle) and not user.IsIconic(handle))
                    user.GetForegroundWindow.restype = wintypes.HWND
                    if not state.get('paused', True) and user.GetForegroundWindow() != handle.value and not self.has_focus():
                        self.command('pause')
                        state['paused'] = True
                    # Never cover the main browser if it was moved to the selected display.
                    user.MonitorFromWindow.restype = wintypes.HANDLE
                    rect = wintypes.RECT()
                    user.GetWindowRect(handle, ctypes.byref(rect))
                    cx, cy = (rect.left+rect.right)//2, (rect.top+rect.bottom)//2
                    if screen['x'] <= cx < screen['x']+screen['width'] and screen['y'] <= cy < screen['y']+screen['height']:
                        visible = False
                if visible and not self.window:
                    owner = self
                    class MirrorApi:
                        def command(self, action, value=0):
                            owner.command(action, value)
                    self.window = webview.create_window(
                        'Archiver Portrait Mirror', self.origin+'/viewer/mirror.html',
                        hidden=True, frameless=True, easy_drag=False,
                        background_color='#000000', js_api=MirrorApi())
                    self.window.events.loaded += self.ready.set
                    def closing():
                        self.command('close')
                        return self.stop.is_set()
                    self.window.events.closing += closing
                if not self.window or not self.ready.is_set():
                    continue
                self.window.evaluate_js('window.receiveMirror('+json.dumps(state if visible else {'visible': False})+')')
                if visible:
                    bounds = tuple(screen[k] for k in ('x', 'y', 'width', 'height'))
                    if not shown or last_bounds != bounds:
                        # Physical monitor bounds, including taskbar; preserve input focus.
                        show_mirror(self.window, bounds)
                        last_bounds = bounds
                elif shown:
                    self.window.hide()
                shown = visible
                self.error = ''
            except Exception as exc:
                self.error = str(exc)
                if self.window:
                    try:
                        self.window.hide()
                    except Exception:
                        pass
                shown = False
