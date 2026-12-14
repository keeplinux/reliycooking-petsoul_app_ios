import json
import unittest
import uuid

from presence import Tracker


class TestPresence(unittest.TestCase):
    def setUp(self):
        self.tracker = Tracker()
        self.boot = str(uuid.uuid4())

    def send(self, n, status, retained=False, device='TEST-01'):
        kind = 'capabilities' if status == 'caps' else 'presence'
        payload = {'firmwareVersion':'5'} if status == 'caps' else {
            'online': status == 'connected', 'reason':status}
        msg = dict(deviceId=device, schemaVersion='1.0', bootId=self.boot, seq=n,
                   uptimeMs=1, ts=None, kind=kind, payload=payload)
        return self.tracker.accept('silifield/v1/devices/TEST-01/'+kind, json.dumps(msg), retained, n)

    def test_expiry_and_replay(self):
        self.assertTrue(self.send(2, 'caps', retained=True))
        self.assertFalse(self.send(2, 'connected', retained=True))
        self.assertEqual(self.tracker.summary(2)['online'], 0)
        self.assertTrue(self.send(3, 'connected'))
        self.assertFalse(self.send(3, 'connected'))
        self.assertEqual(self.tracker.summary(92)['online'], 1)
        self.assertEqual(self.tracker.summary(93)['online'], 0)

    def test_sessions(self):
        self.assertTrue(self.send(2, 'caps'))
        self.assertTrue(self.send(3, 'connected'))
        self.assertTrue(self.send(1, 'will'))
        self.assertEqual(self.tracker.summary(4)['online'], 0)
        self.assertTrue(self.send(5, 'caps'))
        self.assertTrue(self.send(6, 'connected'))
        self.assertFalse(self.send(1, 'will'))
        self.assertEqual(self.tracker.summary(7)['builds'], [5])
        old, self.boot = self.boot, str(uuid.uuid4())
        self.assertTrue(self.send(2, 'caps'))
        self.boot = old
        self.assertFalse(self.send(7, 'connected'))

    def test_cross_topic_and_malformed(self):
        self.assertFalse(self.send(2, 'connected', device='TEST-02'))
        self.assertFalse(self.tracker.accept('silifield/v1/devices/TEST-01/presence', b'{', False, 0))
        self.assertFalse(self.send(3, 'bad'))
