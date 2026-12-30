"""Le relais transmet uniquement les médias reconnus, jamais les paramètres LAN."""
import hashlib
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'pc'))
import print_media as media


class PrintMedia(unittest.TestCase):
    def setUp(self):
        self.item = dict(subtask_id='1245', time=1720000000, duration_ms=2055,
                         path='/media/test.mp4', size=128, model_name='Exemple')
        self.items, self.sources = media.inventory([self.item], 'TESTDEVICE01', [(1719990000, '1', b'PNG')])

    def test_ref(self):
        self.assertEqual(self.items[0]['ref'], hashlib.sha256(b'strate.bambu.1|TESTDEVICE01|1245').hexdigest()[:32])
        for private in ['TESTDEVICE01', '1245', 'test.mp4', 'PNG']:
            self.assertNotIn(private, str(self.items))
        self.assertEqual(media.clip_info({**self.item, 'subtask_id':'0'}, 'TEST')['ref'], '')

    def test_plan(self):
        client, data = Mock(), Mock(return_value=b'MP4')
        client.send.return_value = dict(plan=[dict(video=True), dict(preview=True)])
        client.put.side_effect = ['v','i']
        client.commit.return_value = dict(images=1, videos=1)
        result = media.transfer(client, self.items, self.sources, data, lambda:True)
        data.assert_called_once_with(self.item,'video')
        client.commit.assert_called_once_with(self.items,[dict(i=0, video='v'),dict(i=1, preview='i')])
        self.assertEqual(result, dict(images=1,videos=1,errors=0,more=False))

    def test_skip(self):
        client, data = Mock(), Mock()
        client.send.return_value = dict(plan=[None,dict(preview=False)])
        media.transfer(client, self.items, self.sources, data, lambda:True)
        client.send.return_value = dict(plan=[dict(video=True),dict(preview=True)])
        media.transfer(client, self.items, self.sources, data, lambda:False)
        data.assert_not_called()
        client.put.assert_not_called()
        client.commit.assert_not_called()

    def test_image_even_if_video_missing(self):
        client, data = Mock(), Mock(side_effect=[b'jpeg', OSError()])
        client.send.return_value = dict(plan=[dict(video=True, preview=True),None])
        client.put.return_value = 'j'
        client.commit.return_value = dict(images=1,videos=0)
        result = media.transfer(client, self.items, self.sources, data, lambda:True)
        self.assertEqual(result['errors'],1)
        client.commit.assert_called_once_with(self.items,[dict(i=0,preview='j')])

    def test_plate_number(self):
        camera = Mock()
        model = dict(time=1777777777, name='Demo_Plate 2.gcode.3mf')
        camera.models.return_value=[model]
        camera.plate.return_value=b'png'
        plates=[]
        media.add_plates(camera, plates, {})
        media.add_plates(camera, plates, {})
        camera.plate.assert_called_once_with(model, 2)
        self.assertEqual(plates,[(model['time'],'2',b'png')])


if __name__ == '__main__':
    unittest.main()
