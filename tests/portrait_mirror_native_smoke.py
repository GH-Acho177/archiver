"""Isolated, transparent WebView2 smoke test; no app server/profile/database."""
import ctypes
from ctypes import wintypes
import sys
import threading
import time
import json
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import webview
from viewer.portrait_mirror import show_mirror

errors = []
root = Path(__file__).resolve().parents[1]
class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(root / 'viewer' / 'static'), **kwargs)
    def log_message(self, *_):
        pass
server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
main_window = webview.create_window('Mirror test host', html='<html></html>', hidden=True)

def check():
    window = None
    try:
        from System import Action
        window = webview.create_window('Mirror visibility test',
            f'http://127.0.0.1:{server.server_port}/mirror.html', hidden=True, frameless=True)
        assert window.events.loaded.wait(15), 'WebView2 did not load'
        form = window.native
        form.Invoke(Action(lambda: setattr(form, 'Opacity', 0)))
        handle = wintypes.HWND(form.Handle.ToInt64())
        ctypes.windll.user32.ShowWindow(handle, 4)
        old_visible = bool(form.Visible)
        print('Raw HWND show: managed Visible =', old_visible, flush=True)
        print('WebView control Visible =', form.webview.Visible, flush=True)
        window.hide()
        show_mirror(window, (50, 50, 320, 480))
        assert form.Visible, 'Managed form still hidden'
        assert window.evaluate_js('document.visibilityState') == 'visible'
        state = dict(visible=True, src='data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="180" height="320"%3E%3Crect width="180" height="320" fill="red"/%3E%3C/svg%3E', kind='image', paused=True, sent=0)
        window.evaluate_js('window.receiveMirror('+json.dumps(state)+')')
        deadline = time.monotonic()+5
        while time.monotonic()<deadline:
            if window.evaluate_js("document.querySelector('#stage img')?.naturalWidth === 180"):
                break
            time.sleep(.1)
        else:
            raise AssertionError('Mirror image failed to load')
        print('Mirror image loaded; child bounds:', form.webview.Bounds, flush=True)
        if '--visual' in sys.argv:
            from PIL import ImageGrab
            form.Invoke(Action(lambda: setattr(form, 'Opacity', 1)))
            time.sleep(.25)
            box = wintypes.RECT()
            ctypes.windll.user32.GetWindowRect(handle, ctypes.byref(box))
            pixels = ImageGrab.grab(bbox=(box.left+100, box.top+100, box.left+200, box.top+200), all_screens=True).convert('RGB')
            red = sum(r>180 and g<70 and b<70 for r,g,b in pixels.getdata())
            print('Composited red pixels:', red, '/ 10000', flush=True)
            assert red > 9000, 'Native mirror surface is not rendering the test image'
        window.hide()
        assert not form.Visible
        show_mirror(window, (50, 50, 320, 480))
        assert form.Visible, 'Hide/re-show failed'
        print('Managed show and hide/re-show passed', flush=True)
    except Exception as exc:
        errors.append(exc)
    finally:
        if window:
            window.destroy()
        main_window.destroy()

webview.start(check, private_mode=True)
server.shutdown()
if errors:
    raise errors[0]
