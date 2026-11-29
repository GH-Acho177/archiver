import time
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from viewer import mobile, mobile_admin


class MobileAccessTests(unittest.TestCase):
    def setUp(self):
        self.service = mobile.MobileService()
        self.service.enabled = True
        self.service.host = '192.168.1.10'
        self.service.port = 9876
        self.service.rotate_pin()
        self.origin = 'http://192.168.1.10:9876'
        self.client = TestClient(mobile.create_app(self.service), base_url=self.origin,
                                 client=('192.168.1.20', 1234))
        self.addCleanup(self.client.close)

    def pair(self):
        return self.client.post('/api/pair', json={'pin': self.service.pin}, headers={'Origin': self.origin})

    def test_public_shell_does_not_expose_archive(self):
        self.assertEqual(self.client.get('/').status_code, 200)
        for path in ('/api/feed', '/api/accounts', '/api/media/token', '/api/calendar?month=2026-09'):
            self.assertEqual(self.client.get(path).status_code, 401)

    def test_pairing_cookie_and_expiration(self):
        result = self.pair()
        self.assertEqual(result.status_code, 200)
        self.assertIn('HttpOnly', result.headers['set-cookie'])
        self.assertIn('SameSite=strict', result.headers['set-cookie'])
        self.assertEqual(self.client.get('/api/session').status_code, 200)
        with self.service.lock:
            self.service.sessions = {key: time.time() - 1 for key in self.service.sessions}
        self.assertEqual(self.client.get('/api/session').status_code, 401)

    def test_pairing_code_single_use_and_expiry(self):
        pin = self.service.pin
        self.assertEqual(self.pair().status_code, 200)
        self.assertNotEqual(pin, self.service.pin)
        self.assertEqual(self.client.post('/api/pair', json={'pin': pin}, headers={'Origin': self.origin}).status_code, 403)
        self.service.pin_until = 0
        self.assertEqual(self.pair().status_code, 403)

    def test_bruteforce_is_limited(self):
        self.service.pin = '123456'
        for _ in range(10):
            self.assertEqual(self.client.post('/api/pair', json={'pin': '000000'}, headers={'Origin': self.origin}).status_code, 403)
        self.assertEqual(self.pair().status_code, 429)

    def test_host_origin_and_public_clients_rejected(self):
        self.assertEqual(self.client.get('/', headers={'Host': 'evil.example'}).status_code, 403)
        self.assertEqual(self.client.post('/api/pair', json={'pin': self.service.pin}, headers={'Origin': 'https://evil.example'}).status_code, 403)
        self.assertEqual(self.client.post('/api/pair', json={'pin': self.service.pin}).status_code, 403)
        with TestClient(mobile.create_app(self.service), base_url=self.origin, client=('8.8.8.8', 1234)) as client:
            self.assertEqual(client.get('/').status_code, 403)

    def test_no_desktop_or_destructive_routes(self):
        self.pair()
        for path in ('/api/settings', '/api/cookies', '/api/mobile/status', '/api/database', '/api/deletion-queue', '/openapi.json'):
            self.assertEqual(self.client.get(path).status_code, 404)
        for path in ('/api/start', '/api/rescan', '/api/database/reset'):
            self.assertEqual(self.client.post(path, json={}, headers={'Origin': self.origin}).status_code, 404)
        for body in ({'key': 'post', 'reaction': 'dislike'}, {'key': 'post', 'delete': True}):
            self.assertEqual(self.client.post('/api/state', json=body, headers={'Origin': self.origin}).status_code, 422)

    def test_shared_view_state_and_pending_delete_protection(self):
        self.pair()
        with patch.object(mobile.viewer, '_states', return_value={}), patch.object(mobile.viewer, 'update_state', return_value={'ok': True}) as save:
            response = self.client.post('/api/state', json={'key': 'post', 'viewed': True}, headers={'Origin': self.origin})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(save.call_args.args[0].model_dump(exclude_unset=True), {'key': 'post', 'viewed': True})
        with patch.object(mobile.viewer, '_states', return_value={'post': {'reaction': 'dislike'}}):
            self.assertEqual(self.client.post('/api/state', json={'key': 'post', 'reaction': None}, headers={'Origin': self.origin}).status_code, 409)

    def test_account_feed_is_not_limited_to_daily_list(self):
        self.pair()
        with patch.object(mobile.viewer, 'feed', return_value={'items': [], 'total': 0}) as feed:
            self.client.get('/api/feed?account_id=test&day=2026-09-29')
            self.assertEqual(feed.call_args.kwargs['day'], '')

    def test_stop_revokes_sessions(self):
        self.pair()
        self.service.stop()
        self.assertEqual(self.service.sessions, {})
        self.assertEqual(self.client.get('/api/session').status_code, 403)

    def test_media_range_requests_support_seeking(self):
        self.pair()
        index = SimpleNamespace(lock=__import__('threading').RLock(),
                                posts=[{'key': 'post', 'media': [{'token': 'media'}]}],
                                media={'media': mobile.STATIC / 'mobile.css'})
        with patch.object(mobile.viewer, 'index', index), patch.object(mobile.viewer, '_states', return_value={}):
            response = self.client.get('/api/media/media', headers={'Range': 'bytes=0-9'})
            self.assertEqual(response.status_code, 206)
            self.assertEqual(len(response.content), 10)
            self.assertTrue(response.headers['content-range'].startswith('bytes 0-9/'))

    def test_listener_lifecycle_on_loopback_only(self):
        # Exercise a real socket without exposing a test service to the LAN.
        service = mobile.MobileService()
        with patch.object(mobile, 'lan_addresses', return_value=['127.0.0.1']):
            try:
                result = service.start('127.0.0.1')
                self.assertTrue(result['enabled'])
                self.assertTrue(result['qr'].startswith('data:image/png;base64,'))
                self.assertEqual(len(result['pin']), 6)
            finally:
                service.stop()
                if service.thread:
                    service.thread.join(4)
            self.assertFalse(service.thread.is_alive())

    def test_local_admin_requires_local_host_and_origin(self):
        app = FastAPI()
        app.include_router(mobile_admin.router)
        with patch.object(mobile_admin.service, 'status', return_value={'enabled': False}), \
             TestClient(app, base_url='http://127.0.0.1:5173', client=('127.0.0.1', 123)) as client:
            self.assertEqual(client.get('/api/mobile/status').status_code, 200)
            self.assertEqual(client.get('/api/mobile/status', headers={'Origin': 'http://evil.example'}).status_code, 403)
            self.assertEqual(client.get('/api/mobile/status', headers={'Host': 'evil.example'}).status_code, 403)
            ui_origin = 'http://127.0.0.1:49152'
            self.assertEqual(client.get('/api/mobile/status', headers={'Origin': ui_origin}).status_code, 403)
            self.assertEqual(client.get('/api/mobile/status', headers={'Origin': ui_origin, 'X-Archiver-Desktop': 'wrong'}).status_code, 403)
            desktop = {'Origin': ui_origin, 'X-Archiver-Desktop': mobile_admin.DESKTOP_TOKEN}
            self.assertEqual(client.get('/api/mobile/status', headers=desktop).status_code, 200)
            with patch.object(mobile_admin.service, 'start', return_value={'enabled': True}):
                self.assertEqual(client.post('/api/mobile/enable', json={'address': '192.168.1.10'}, headers=desktop).status_code, 200)
            self.assertEqual(client.get('/api/mobile/status', headers={**desktop, 'Origin': 'https://evil.example'}).status_code, 403)

    def test_off_by_default_and_private_interface_only(self):
        service = mobile.MobileService()
        self.assertFalse(service.enabled)
        with patch.object(mobile, 'lan_addresses', return_value=['192.168.1.10']):
            with self.assertRaises(mobile.HTTPException):
                service.start('0.0.0.0')


if __name__ == '__main__':
    unittest.main()
