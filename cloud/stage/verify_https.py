"""Exercise only the lab namespace. Does not follow redirects."""
import http.client
import json
import time
import unittest

HOST = 'api.silifield.com'
BASE = '/petsoul-stage/v1/'


class PublicProbes(unittest.TestCase):
    def expect(self, suffix, expected, method='GET'):
        conn = http.client.HTTPSConnection(HOST, timeout=6)
        try:
            conn.request(method, BASE + suffix)
            r = conn.getresponse()
            self.assertEqual(r.status, expected)
            if expected == 200:
                self.assertEqual(r.getheader('Cache-Control'), 'no-store')
                result = json.loads(r.read(1024))
                self.assertEqual(set(result), {'service', 'version', 'status'})
                self.assertEqual(result['status'], suffix)
                self.assertEqual(result['service'], 'petsoul-stage')
                self.assertTrue(result['version'])
        finally:
            conn.close()

    def test_contract(self):
        self.expect('live', 200)
        self.expect('ready', 200)
        self.expect('unknown', 404)
        self.expect('live?marker=s1-test', 400)
        self.expect('ready', 405, 'POST')

    def test_limit(self):
        time.sleep(11)
        # Keep a single connection so the test fits into one ten-second window.
        conn = http.client.HTTPSConnection(HOST, timeout=6)
        try:
            for i in range(31):
                conn.request('GET', BASE + 'live')
                r = conn.getresponse()
                r.read()
                self.assertEqual(r.status, 200 if i < 30 else 429)
        finally:
            conn.close()
        time.sleep(11)
        self.expect('ready', 200)


if __name__ == '__main__':
    unittest.main()
