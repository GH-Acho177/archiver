import ast
from pathlib import Path
import unittest
from unittest.mock import Mock


class RunProgressTests(unittest.TestCase):
    def test_douyin_downloading_counts_only_pending_run_items(self):
        tree = ast.parse(Path('helpers/f2_user.py').read_text('utf-8'))
        calls = [node for node in ast.walk(tree) if isinstance(node, ast.Call)
                 and isinstance(node.func, ast.Name) and node.func.id == 'progress_callback'
                 and len(node.args) == 3 and isinstance(node.args[2], ast.Constant)
                 and node.args[2].value == 'downloading']
        self.assertEqual(len(calls), 2)
        callback = Mock()
        context = dict(progress_callback=callback, items=[1, 2, 3], remote_ids=set(range(400)),
                       remote_total=1000, offset=0, chunk=[1, 2], stopped=False)
        for node in sorted(calls, key=lambda node: node.lineno):
            eval(compile(ast.Expression(node), 'progress', 'eval'), context)
        self.assertEqual(callback.call_args_list[0].args, (0, 3, 'downloading'))
        self.assertEqual(callback.call_args_list[1].args, (2, 3, 'downloading'))

    def test_api_percentage_uses_run_total(self):
        tree = ast.parse(Path('src/api.py').read_text('utf-8'))
        callback = next(node for node in ast.walk(tree) if isinstance(node, ast.FunctionDef)
                        and node.name == '_f2_progress')
        callback.body = [node for node in callback.body if not isinstance(node, ast.Nonlocal)]
        state = Mock()
        context = dict(self=state, progress_key='test')
        exec(compile(ast.Module(body=[callback], type_ignores=[]), 'callback', 'exec'), context)
        context['_f2_progress'](2, 3, 'downloading')
        values = state.progress_update.call_args.kwargs
        self.assertEqual((values['done'], values['total']), (2, 3))
        self.assertAlmostEqual(values['percent'], 200/3)
        context['_f2_progress'](20, None, 'scanning')
        self.assertIsNone(state.progress_update.call_args.kwargs['total'])
        self.assertIsNone(state.progress_update.call_args.kwargs['percent'])
