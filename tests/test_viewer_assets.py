import unittest
from fastapi.testclient import TestClient
from viewer.app import app


class ViewerAssetsTests(unittest.TestCase):
    def test_viewer_documents_and_scripts_are_not_cached(self):
        client = TestClient(app)
        for path in ('/', '/index.html', '/app.js?v=test', '/ux.js?v=test', '/style.css'):
            with self.subTest(path=path):
                response = client.get(path)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.headers.get('cache-control'), 'no-store')
