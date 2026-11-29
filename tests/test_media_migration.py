import tempfile
import unittest
from pathlib import Path
from src.media_migration import copy_archive, remap


class MediaMigrationTests(unittest.TestCase):
    def test_verified_copy_and_retry_keep_source(self):
        with tempfile.TemporaryDirectory() as directory:
            source, target = Path(directory)/'old', Path(directory)/'new'
            source.mkdir(); (source/'video.mp4').write_bytes(b'media')
            progress = {}
            self.assertEqual(len(copy_archive(source,target,progress)),1)
            self.assertEqual((target/'video.mp4').read_bytes(),b'media')
            self.assertTrue((source/'video.mp4').exists())
            self.assertEqual(len(copy_archive(source,target,progress)),1)
            (target/'video.mp4').write_bytes(b'conflict')
            with self.assertRaises(ValueError): copy_archive(source,target,progress)
            self.assertEqual((target/'video.mp4').read_bytes(),b'conflict')
            with self.assertRaises(ValueError): copy_archive(source,source/'nested',{})
            value={'file':str(source/'video.mp4'),'other':str(Path(directory)/'outside')}
            self.assertEqual(remap(value,source,target)['file'],str(target/'video.mp4'))
            self.assertEqual(remap(value,source,target)['other'],value['other'])
