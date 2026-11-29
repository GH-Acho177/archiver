"""Local-only control routes for the isolated mobile listener."""
import ipaddress
import secrets
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from viewer.mobile import service

# The desktop UI is served by pywebview on a different loopback port.
# A per-process capability authenticates that specific UI without trusting
# every local origin. Never expose this value in the mobile service.
DESKTOP_TOKEN = secrets.token_urlsafe(32)


def local_only(request: Request):
    def loopback(value):
        try:
            return ipaddress.ip_address(value).is_loopback
        except ValueError:
            return value == 'localhost'
    if not request.client or not loopback(request.client.host):
        raise HTTPException(403, 'Desktop access only')
    host = urlsplit('http://' + request.headers.get('host', '')).hostname or ''
    if not loopback(host):
        raise HTTPException(403, 'Invalid local host')
    origin = request.headers.get('origin')
    capability = request.headers.get('x-archiver-desktop', '')
    if capability and secrets.compare_digest(capability, DESKTOP_TOKEN):
        if origin:
            parsed = urlsplit(origin)
            if parsed.scheme != 'http' or not loopback(parsed.hostname or ''):
                raise HTTPException(403, 'Desktop origin required')
        return
    if origin and origin != f'http://{request.headers.get("host")}':
        raise HTTPException(403, 'Desktop origin required')
    # Browser-generated requests from remote pages must never control sharing.
    if request.headers.get('sec-fetch-site') == 'cross-site':
        raise HTTPException(403, 'Cross-site control denied')


router = APIRouter(prefix='/api/mobile', dependencies=[Depends(local_only)])


class EnableRequest(BaseModel):
    address: str


@router.get('/status')
def status():
    return service.status()


@router.post('/enable')
def enable(body: EnableRequest):
    return service.start(body.address)


@router.post('/disable')
def disable():
    service.stop()
    return service.status()


@router.post('/pairing-code')
def pairing_code():
    if not service.enabled:
        raise HTTPException(409, 'Enable mobile access first')
    service.rotate_pin()
    return service.status()


@router.post('/revoke')
def revoke():
    with service.lock:
        service.sessions.clear()
        service.rotate_pin()
    return service.status()
