from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import socket
import sqlite3
from tempfile import TemporaryDirectory
import threading
import unittest

import server
import store


class StageTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = self.root / 'fixture'
        store.seed(self.db)

    def test_copy_and_retention(self):
        for _ in range(14):
            store.snapshot(self.db, self.root)
        backups = sorted(self.root.glob('*.sqlite3'))
        self.assertEqual(len(backups), 12)
        restored = self.root / 'restored'
        self.assertEqual(store.copy_checked(backups[-1], restored), store.fingerprint(self.db))
        self.assertEqual(store.fingerprint(restored)[0], [2, 2])
        with self.assertRaises(FileExistsError):
            store.copy_checked(self.db, restored)

    def test_bad_backup(self):
        self.db.write_bytes(b'broken')
        with self.assertRaises(sqlite3.DatabaseError):
            store.snapshot(self.db, self.root)
        self.assertFalse(list(self.root.glob('*.sqlite3')))

    def test_budget(self):
        b = server.Budget()
        self.assertTrue(all(b.allow('one', 0) for _ in range(30)))
        self.assertFalse(b.allow('one', 9))
        self.assertTrue(b.allow('two', 9))
        self.assertTrue(b.allow('one', 10))

    def test_unix_http(self):
        addr = str(self.root / 'sock')
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        sock.bind(addr)
        sock.listen()

        def request(suffix, code):
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
                client.settimeout(3)
                client.connect(addr)
                client.sendall(f'GET {server.PREFIX}{suffix} HTTP/1.0\r\n\r\n'.encode())
                with client.makefile('rb') as stream:
                    head, body = stream.read().split(b'\r\n\r\n')
                self.assertEqual(int(head.split()[1]), code)
                self.assertIn(b'no-store', head)
                self.assertEqual(json.loads(body)['version'], server.VERSION)

        with server.Service(self.db, sock) as service, redirect_stdout(io.StringIO()) as logs:
            thread = threading.Thread(target=service.serve_forever, daemon=True)
            thread.start()
            try:
                request('ready', 200)
                request('live?redaction-marker', 404)
                self.db.rename(self.root / 'hold')
                request('ready', 503)
                self.assertFalse(self.db.exists())
                request('live', 200)
                (self.root / 'hold').rename(self.db)
                request('ready', 200)
                for _ in range(26):
                    request('live', 200)
                request('live', 429)
            finally:
                service.shutdown()
                thread.join()
            self.assertNotIn('redaction-marker', logs.getvalue())
            self.assertEqual(logs.getvalue().splitlines(),
                             ['storage_ready', 'ALERT storage_unavailable', 'storage_ready'])
