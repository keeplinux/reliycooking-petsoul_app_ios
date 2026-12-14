"""Read-only lab probes. Only the local Nginx worker may access the socket."""
from collections import OrderedDict
from contextlib import closing
import hashlib
from http.server import BaseHTTPRequestHandler
import json
import os
import socket
from socketserver import UnixStreamServer
import sqlite3
import time

import store

VERSION = 's1.1'
PREFIX = '/petsoul-stage/v1/'
SALT = os.urandom(16)


class Budget:
    def __init__(self):
        self.clients = OrderedDict()

    def allow(self, client, now):
        key = hashlib.blake2s(client.encode(), key=SALT).digest()
        start, count = self.clients.get(key, (now, 0))
        if now - start >= 10:
            start, count = now, 0
        self.clients[key] = (start, count + 1)
        self.clients.move_to_end(key)
        if len(self.clients) > 1024:
            self.clients.popitem(last=False)
        return count < 30


class Service(UnixStreamServer):
    def __init__(self, db_path, listener):
        self.db_path = db_path
        self.budget = Budget()
        self.healthy = None
        super().__init__('', Probe, bind_and_activate=False)
        self.socket.close()
        self.socket = listener

    def ready(self):
        try:
            with closing(store.readonly(self.db_path)) as db:
                store.check(db)
            ok = True
        except (OSError, sqlite3.Error, ValueError):
            ok = False
        if self.healthy != ok:
            print('storage_ready' if ok else 'ALERT storage_unavailable', flush=True)
            self.healthy = ok
        return ok

    def handle_error(self, request, client_address):
        print('request_failed', flush=True)


class Probe(BaseHTTPRequestHandler):
    timeout = 2

    def log_message(self, *args):
        pass  # Never record raw request lines or headers.

    def do_GET(self):
        if self.path not in (PREFIX + 'live', PREFIX + 'ready'):
            return self.reply(404, 'unknown')
        if not self.server.budget.allow(self.headers.get('X-Client', ''), time.monotonic()):
            return self.reply(429, 'limited')
        if self.path.endswith('/ready') and not self.server.ready():
            return self.reply(503, 'unavailable')
        self.reply(200, 'ready' if self.path.endswith('/ready') else 'live')

    def reply(self, code, status):
        data = json.dumps(dict(service='petsoul-stage', version=VERSION, status=status)).encode()
        self.send_response_only(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)


if __name__ == '__main__':
    if os.environ.get('LISTEN_PID') != str(os.getpid()) or os.environ.get('LISTEN_FDS') != '1':
        raise SystemExit('Expected systemd socket activation')
    with Service(store.SOURCE, socket.socket(fileno=3)) as server:
        server.ready()
        server.serve_forever()
