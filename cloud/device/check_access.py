"""Operator-invoked isolated stage rehearsal. Restarts this lab broker only."""
from pathlib import Path
import secrets
import ssl
import subprocess
import sys
import threading
import time

import paho.mqtt.client as mqtt

from enroll import provision

ROOT = Path('/etc/silifield-mqtt')
TEST = 'LAB-ACL-01'
OTHER = 'LAB-ACL-02'


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def unit(action, name='silifield-mqtt'):
    subprocess.run(['systemctl', action, name], check=True)


def connect(user, key, accept=True, context=None):
    result = []
    event = threading.Event()
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, transport='websockets',
                         reconnect_on_failure=False)
    client.username_pw_set(user, key)
    client.tls_set_context(context or ssl.create_default_context())
    client.ws_set_options(path='/petsoul-stage/v1/mqtt',
                          headers=lambda h: {k:v for k,v in h.items() if k != 'Origin'})

    def on_connect(c, u, f, code, p):
        result.append(code.value)
        event.set()

    client.on_connect = on_connect
    client.connect('api.silifield.com', 443)
    client.loop_start()
    require(event.wait(8), 'broker did not reply')
    if accept:
        require(result == [0], 'login failed')
    else:
        require(result[0] in (4, 5, 134, 135), 'unexpected authentication result')
    return client


def close(client):
    client.disconnect()
    client.loop_stop()


def check_topics(pub):
    observer = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, transport='unix')
    observer.username_pw_set('monitor', (ROOT/'monitor').read_text())
    marker = secrets.token_hex(8).encode()
    got = []
    received = []
    ready = threading.Event()
    base = 'silifield/v1/devices/'
    own = base+TEST+'/presence'
    observer.on_connect = lambda c, u, f, code, p: c.subscribe('silifield/v1/devices/+/+', qos=1)
    observer.on_subscribe = lambda *args: ready.set()
    observer.on_message = lambda c, u, m: got.append(m.topic) if m.payload == marker else None
    pub.on_message = lambda c, u, m: received.append(True)
    observer.connect('/run/silifield-mqtt/observer.sock')
    observer.loop_start()
    require(ready.wait(6), 'observer not ready')
    pub.subscribe(base+'+/+', qos=1)
    for topic in (base+OTHER+'/presence', base+TEST+'/command', own):
        pub.publish(topic, marker, qos=1).wait_for_publish(5)
    time.sleep(1)
    close(observer)
    require(got == [own] and not received, 'topic isolation failed')
    print('PASS own write / cross write denied / command denied / device reads denied', flush=True)


def rehearse(records):
    def change(extra):
        provision(ROOT, records + extra)
        unit('restart')
        time.sleep(2)

    first, second, other = (secrets.token_hex(32) for _ in range(3))
    require(not any(r.split(':')[0] in (TEST, OTHER) for r in records), 'fixture conflict')
    try:
        change([TEST+':'+first, OTHER+':'+other])
        unit('stop', 'silifield-presence')
        try:
            close(connect(TEST, first, context=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)))
            raise RuntimeError('unexpected untrusted TLS success')
        except ssl.SSLCertVerificationError:
            print('PASS untrusted TLS rejected', flush=True)
        client = connect(TEST, first)
        check_topics(client)
        close(client)
        change([TEST+':'+second, OTHER+':'+other])
        close(connect(TEST, first, accept=False))
        close(connect(TEST, second))
        close(connect(OTHER, other))
        print('PASS old denied / new accepted / unrelated identity accepted', flush=True)
    finally:
        change([])
        unit('start', 'silifield-presence')
    close(connect(TEST, second, accept=False))
    print('PASS temporary identity revoked', flush=True)


if __name__ == '__main__':
    if sys.argv[1:] != ['--restart-lab']:
        sys.exit('Explicit --restart-lab required')
    records = sys.stdin.read(1024).splitlines()
    existing = (ROOT/'publish').read_text().splitlines()
    require([r.split(':')[0] for r in existing] == [r.split(':')[0] for r in records],
            'enrollment list mismatch')
    rehearse(records)
