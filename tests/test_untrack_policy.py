"""Exercise account handlers without starting the app's scheduler or Telegram bot."""
import ast
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from fastapi import HTTPException
from pydantic import BaseModel


class UntrackPolicyTests(unittest.TestCase):
    def setUp(self):
        tree = ast.parse(Path('src/api.py').read_text('utf-8'))
        names = {'remove_entry', 'delete_local_account', '_delete_account_background',
                 '_finish_untracking', 'DeleteLocalAccountRequest'}
        nodes = [node for node in tree.body if getattr(node, 'name', '') in names]
        for node in nodes:
            node.decorator_list = []
        self.entry = SimpleNamespace(id='one', platform='x', handle='Name|account')
        self.state = SimpleNamespace(running=False, _store=Mock(), log_write=Mock())
        self.state._store.get_entry.return_value = self.entry
        self.namespace = dict(state=self.state, HTTPException=HTTPException, BaseModel=BaseModel,
                              _entry_archive_path=Mock())
        exec(compile(ast.Module(body=nodes, type_ignores=[]), 'handlers', 'exec'), self.namespace)

    def test_both_public_routes_always_enqueue_all_posts(self):
        with patch('src.account_deletion.enqueue') as enqueue:
            self.namespace['remove_entry']('one')
            enqueue.assert_called_once_with('x', 'account')
            self.state._store.remove_entry.assert_not_called()
            self.namespace['_entry_archive_path'].assert_not_called()
            enqueue.reset_mock()
            request = self.namespace['DeleteLocalAccountRequest'](platform='x', account_id='account')
            self.namespace['delete_local_account'](request)
            enqueue.assert_called_once_with('x', 'account')

    def test_sync_guard_prevents_enqueue(self):
        self.state.running = True
        with patch('src.account_deletion.enqueue') as enqueue:
            with self.assertRaises(HTTPException):
                self.namespace['remove_entry']('one')
            enqueue.assert_not_called()

    def test_worker_cleans_tracking_only_after_success_without_requeue(self):
        other = SimpleNamespace(id='two', platform='douyin', handle='account')
        self.state._store.all_entries.return_value = [self.entry, other]
        cleanup = Mock()
        self.namespace['_finish_untracking'] = cleanup
        with patch('viewer.app.queue_account_deletions', return_value=4) as delete, \
             patch('src.account_deletion.enqueue') as enqueue:
            self.assertEqual(self.namespace['_delete_account_background']('x', 'account', None), 4)
            cleanup.assert_called_once_with(self.entry)
            enqueue.assert_not_called()
            cleanup.reset_mock()
            delete.side_effect = OSError('locked')
            with self.assertRaises(OSError):
                self.namespace['_delete_account_background']('x', 'account', None)
            cleanup.assert_not_called()
