"""Opt-in, paired, viewer-only LAN service. Never mount the desktop API here."""
from __future__ import annotations

import base64
import io
import ipaddress
import secrets
import socket
import threading
import time
from pathlib import Path
from typing import Literal

import qrcode
import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from viewer import app as viewer

STATIC = Path(__file__).with_name('mobile_static')
LAN_NETWORKS = tuple(ipaddress.ip_network(value) for value in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'))


def lan_addresses():
    try:
        addresses = socket.gethostbyname_ex(socket.gethostname())[2]
    except OSError:
        addresses = []
    return sorted({value for value in addresses if is_lan(value)})


def is_lan(value):
    try:
        address = ipaddress.ip_address(value)
        return any(address in network for network in LAN_NETWORKS)
    except ValueError:
        return False


class MobileService:
    def __init__(self):
        self.lock = threading.RLock()
        self.enabled = False
        self.host = ''
        self.port = 0
        self.server = None
        self.thread = None
        self.sessions = {}
        self.attempts = {}
        self.pin = ''
        self.pin_until = 0

    def rotate_pin(self):
        with self.lock:
            previous = self.pin
            while self.pin == previous:
                self.pin = f'{secrets.randbelow(1_000_000):06d}'
            self.pin_until = time.time() + 300

    def status(self):
        with self.lock:
            now = time.time()
            self.sessions = {key: value for key, value in self.sessions.items() if value > now}
            enabled = self.enabled and self.thread is not None and self.thread.is_alive()
            url = f'http://{self.host}:{self.port}/' if enabled else ''
            qr = ''
            if url:
                output = io.BytesIO()
                qrcode.make(url).save(output, format='PNG')
                qr = 'data:image/png;base64,' + base64.b64encode(output.getvalue()).decode('ascii')
            return {'enabled': enabled, 'url': url, 'qr': qr,
                    'pin': self.pin if enabled and self.pin_until > now else '',
                    'expires_in': max(0, int(self.pin_until - now)) if enabled else 0,
                    'devices': len(self.sessions), 'addresses': lan_addresses()}

    def start(self, address):
        with self.lock:
            if self.enabled:
                return self.status()
            if self.thread and self.thread.is_alive():
                raise HTTPException(409, 'Mobile access is still stopping. Try again shortly.')
            if address not in lan_addresses():
                raise HTTPException(400, 'Choose an available private IPv4 address.')
            sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            try:
                sock.bind((address, 0))
                sock.listen(128)
                self.host, self.port = address, sock.getsockname()[1]
                self.sessions.clear()
                self.attempts.clear()
                self.rotate_pin()
                self.server = uvicorn.Server(uvicorn.Config(
                    create_app(self), log_level='warning', access_log=False,
                    proxy_headers=False, lifespan='off', timeout_graceful_shutdown=1))
                self.enabled = True
                server = self.server
                def run():
                    try:
                        server.run(sockets=[sock])
                    finally:
                        sock.close()
                        with self.lock:
                            self.enabled = False
                            self.sessions.clear()
                self.thread = threading.Thread(target=run, name='mobile-viewer', daemon=True)
                self.thread.start()
            except Exception:
                sock.close()
                self.enabled = False
                raise
        for _ in range(60):
            if self.server.started:
                return self.status()
            if not self.thread.is_alive():
                break
            time.sleep(.05)
        self.stop()
        raise HTTPException(503, 'Mobile listener could not start.')

    def stop(self):
        with self.lock:
            self.enabled = False
            self.sessions.clear()
            self.pin = ''
            self.pin_until = 0
            if self.server:
                self.server.should_exit = True


class PairRequest(BaseModel):
    pin: str = Field(min_length=6, max_length=6, pattern=r'^\d{6}$')


class MobileState(BaseModel):
    model_config = ConfigDict(extra='forbid')
    key: str = Field(max_length=512)
    reaction: Literal['like'] | None = None
    saved: bool | None = None
    viewed: bool | None = None


def create_app(service):
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    public = {'/', '/mobile.js', '/mobile.css', '/api/pair'}

    @app.middleware('http')
    async def guard(request: Request, call_next):
        authority = f'{service.host}:{service.port}'
        if not service.enabled or not request.client or not is_lan(request.client.host):
            return JSONResponse({'detail': 'Mobile access disabled or not on a private LAN.'}, 403)
        if request.headers.get('host') != authority:
            return JSONResponse({'detail': 'Invalid host'}, 403)
        origin = request.headers.get('origin')
        if origin and origin != f'http://{authority}':
            return JSONResponse({'detail': 'Invalid origin'}, 403)
        if request.method not in ('GET', 'HEAD') and origin != f'http://{authority}':
            return JSONResponse({'detail': 'Same-origin request required'}, 403)
        if request.method not in ('GET', 'HEAD'):
            try:
                size = int(request.headers.get('content-length', '0'))
            except ValueError:
                return JSONResponse({'detail': 'Invalid content length'}, 400)
            if size > 4096:
                return JSONResponse({'detail': 'Request too large'}, 413)
        if request.url.path not in public:
            with service.lock:
                expiry = service.sessions.get(request.cookies.get('archiver_mobile', ''), 0)
            if expiry <= time.time():
                return JSONResponse({'detail': 'Pair this device from desktop Settings.'}, 401)
        response = await call_next(request)
        response.headers['Cache-Control'] = 'no-store'
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['Referrer-Policy'] = 'no-referrer'
        response.headers['Content-Security-Policy'] = "default-src 'self'; img-src 'self' data:; media-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
        return response

    @app.get('/')
    def page():
        return FileResponse(STATIC / 'index.html')

    @app.get('/mobile.js')
    def script():
        return FileResponse(STATIC / 'mobile.js', media_type='text/javascript')

    @app.get('/mobile.css')
    def style():
        return FileResponse(STATIC / 'mobile.css', media_type='text/css')

    @app.post('/api/pair')
    def pair(body: PairRequest, request: Request):
        now = time.time()
        with service.lock:
            # Global limit also prevents bypassing the limit by changing client IP.
            service.attempts = {key: values for key, values in service.attempts.items() if any(stamp > now - 60 for stamp in values)}
            attempts = [stamp for stamp in service.attempts.get('all', []) if stamp > now - 60]
            if len(attempts) >= 10:
                raise HTTPException(429, 'Too many attempts. Wait one minute.')
            service.attempts['all'] = attempts + [now]
            if service.pin_until <= now or not secrets.compare_digest(body.pin, service.pin):
                raise HTTPException(403, 'Pairing code is incorrect or expired.')
            if len(service.sessions) >= 16:
                raise HTTPException(409, 'Device limit reached. Revoke devices in Settings.')
            token = secrets.token_urlsafe(32)
            service.sessions[token] = now + 12 * 3600
            service.rotate_pin()
        response = JSONResponse({'ok': True})
        response.set_cookie('archiver_mobile', token, httponly=True, samesite='strict', max_age=12 * 3600, path='/')
        return response

    @app.get('/api/session')
    def session():
        return {'ok': True}

    @app.post('/api/logout')
    def logout(request: Request):
        with service.lock:
            service.sessions.pop(request.cookies.get('archiver_mobile', ''), None)
        response = JSONResponse({'ok': True})
        response.delete_cookie('archiver_mobile', path='/')
        return response

    @app.get('/api/feed')
    def feed(filter: Literal['all', 'liked', 'saved', 'unseen'] = 'all',
             platform: str = 'all', account_id: str = '', day: str = '',
             seed: str = 'mobile', offset: int = 0, limit: int = 12):
        result = viewer.feed(filter=filter, platform=platform, account_id=account_id,
                             day=day if not account_id else '', seed=seed[:100], offset=offset,
                             limit=min(limit, 24), order='newest' if day or account_id else 'random')
        result['items'] = [post for post in result['items'] if post.get('state', {}).get('reaction') != 'dislike']
        result.setdefault('next_offset', offset + min(max(limit, 1), 24))
        return result

    @app.get('/api/accounts')
    def accounts():
        return viewer.accounts_list()

    @app.get('/api/calendar')
    def calendar(month: str):
        return viewer.daily_calendar(month)

    @app.get('/api/media/{token}')
    def media(token: str):
        with viewer.index.lock:
            post = next((post for post in viewer.index.posts if any(item['token'] == token for item in post['media'])), None)
        if post is None or viewer._states().get(post['key'], {}).get('reaction') == 'dislike':
            raise HTTPException(404, 'Media unavailable')
        return viewer.media(token)

    @app.get('/api/avatar/{platform}/{account_id}')
    def avatar(platform: str, account_id: str):
        return viewer.avatar(platform, account_id)

    @app.post('/api/state')
    def state(body: MobileState):
        if viewer._states().get(body.key, {}).get('reaction') == 'dislike':
            raise HTTPException(409, 'This post is queued for deletion.')
        return viewer.update_state(viewer.StateUpdate(**body.model_dump(exclude_unset=True)))

    return app


service = MobileService()
