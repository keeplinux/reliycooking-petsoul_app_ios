"""Lab-only presence monitor. No device names or message bodies in logs or output."""
import json
import os
from pathlib import Path
import re
import time
import uuid


class Tracker:
    def __init__(self):
        self.devices = {}
        self.accepted = 0

    def accept(self, topic, data, retained, now):
        # A cached retained message alone cannot prove a device is online.
        if len(data) > 4096:
            return False
        match = re.fullmatch(r'silifield/v1/devices/([A-Z0-9-]{4,32})/(presence|capabilities)', topic)
        if not match:
            return False
        name, kind = match.groups()
        if retained and kind != 'capabilities':
            return False
        try:
            msg = json.loads(data)
            if msg['deviceId'] != name or msg['kind'] != kind or msg['schemaVersion'] != '1.0':
                return False
            boot = str(uuid.UUID(msg['bootId']))
            seq = msg['seq']
            payload = msg['payload']
            if type(seq) is not int or not 0 <= seq < 2**53 or not isinstance(payload, dict):
                return False
            if type(msg['uptimeMs']) is not int or msg['uptimeMs'] < 0:
                return False
        except (ValueError, TypeError, KeyError, AttributeError, RecursionError):
            return False
        if retained and name in self.devices:
            return False
        if name not in self.devices and len(self.devices) >= 8:
            return False
        dev = self.devices.setdefault(name, dict(boot=None, last=-1, online=False, retired=[]))
        if kind == 'capabilities':
            if boot in dev['retired'] or (boot == dev['boot'] and seq <= dev['last']):
                return False
            version = payload.get('firmwareVersion')
            if not isinstance(version, str) or not re.fullmatch('[0-9]{1,10}', version):
                return False
            if dev['boot'] and boot != dev['boot']:
                dev['retired'] = (dev['retired'] + [dev['boot']])[-8:]
            dev.update(boot=boot, last=seq, version=int(version), will=seq-1, online=False)
        else:
            reason = payload.get('reason')
            online = payload.get('online')
            if type(online) is not bool or boot in dev['retired']:
                return False
            if reason == 'will':
                # Lab firmware reserves the will sequence immediately before capabilities.
                if online or dev['boot'] != boot or dev.get('will') != seq or msg.get('ts') is not None:
                    return False
                dev.update(online=False, will=None)
            elif reason in ('connected', 'shutdown') and online == (reason == 'connected'):
                if dev['boot'] not in (None, boot) or seq <= dev['last']:
                    return False
                # A fresh heartbeat is sufficient after a monitor restart.
                dev.update(boot=boot, last=seq, online=online, received=now)
            else:
                return False
        self.accepted += 1
        return True

    def summary(self, now):
        active = [d for d in self.devices.values() if d['online'] and now-d['received'] < 90]
        return dict(online=len(active), accepted=self.accepted,
                    builds=sorted(d['version'] for d in active if 'version' in d))


def main():
    import paho.mqtt.client as mqtt
    tracker = Tracker()
    dest = Path(os.environ['RUNTIME_DIRECTORY']) / 'summary.json'
    password = (Path(os.environ['CREDENTIALS_DIRECTORY']) / 'monitor').read_text()
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, transport='unix')
    client.username_pw_set('monitor', password)

    def connect(c, _, flags, code, properties):
        if code.is_failure:
            raise RuntimeError('monitor authentication failed')
        c.subscribe('silifield/v1/devices/+/+', qos=1)

    def receive(c, _, msg):
        tracker.accept(msg.topic, msg.payload, msg.retain, time.monotonic())

    client.on_connect = connect
    client.on_message = receive
    client.connect('/run/silifield-mqtt/observer.sock')
    previous = None
    while client.loop(timeout=2) == mqtt.MQTT_ERR_SUCCESS:
        status = tracker.summary(time.monotonic())
        if status != previous:
            tmp = dest.with_suffix('.new')
            tmp.write_text(json.dumps(status))
            tmp.replace(dest)
            previous = status
    raise SystemExit(1)


if __name__ == '__main__':
    main()
