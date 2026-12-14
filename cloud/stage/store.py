"""Disposable S1 fixture. No production connections or customer data."""
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import sys
import time
from contextlib import closing

SCHEMA = 1
SOURCE = Path(__file__).resolve().parent / 'fixture.sqlite3'


def seed(path):
    # Never initialize a missing database during readiness checks.
    path.touch(mode=0o600, exist_ok=False)
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript("""
            CREATE TABLE grants (unit INTEGER PRIMARY KEY, owner INTEGER NOT NULL);
            CREATE TABLE commands (id INTEGER PRIMARY KEY, unit INTEGER REFERENCES grants(unit),
                                   state TEXT NOT NULL CHECK(state='done'));
            INSERT INTO grants VALUES (1, 10), (2, 20);
            INSERT INTO commands VALUES (1, 1, 'done'), (2, 2, 'done');
            PRAGMA user_version=1;
        """)


def readonly(path):
    return sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True, timeout=0.4)


def check(db):
    if db.execute('PRAGMA user_version').fetchone() != (SCHEMA,):
        raise ValueError('schema')
    for table in ('grants', 'commands'):
        if not db.execute(f'SELECT 1 FROM {table} LIMIT 1').fetchone():
            raise ValueError('empty fixture')


def fingerprint(path):
    with closing(readonly(path)) as db:
        check(db)
        if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)] or db.execute(
                'PRAGMA foreign_key_check').fetchone():
            raise ValueError('integrity')
        rows = [db.execute(f'SELECT * FROM {t} ORDER BY 1').fetchall()
                for t in ('grants', 'commands')]
        return [list(map(len, rows)), hashlib.sha256(json.dumps(rows).encode()).hexdigest()]


def copy_checked(source, output):
    before = fingerprint(source)
    output.touch(mode=0o600, exist_ok=False)
    try:
        with closing(readonly(source)) as src, closing(sqlite3.connect(output)) as dest:
            src.backup(dest)
        if fingerprint(output) != before:
            raise ValueError('copy mismatch')
    except Exception:
        output.unlink(missing_ok=True)
        raise
    return before


def snapshot(source, folder):
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    target = folder / f's1-{time.time_ns()}.sqlite3'
    tmp = target.with_suffix('.partial')
    result = copy_checked(source, tmp)
    tmp.replace(target)
    for old in sorted(folder.glob('s1-[0-9]*.sqlite3'))[:-12]:
        old.unlink()
    return result


if __name__ == '__main__':
    os.umask(0o077)
    if sys.argv[1:] == ['seed']:
        seed(SOURCE)
    elif sys.argv[1:] == ['snapshot']:
        print(snapshot(SOURCE, Path(os.environ['STATE_DIRECTORY'])))
    elif len(sys.argv) == 4 and sys.argv[1] == 'restore':
        print(copy_checked(Path(sys.argv[2]), Path(sys.argv[3])))
    else:
        sys.exit('Use seed, snapshot, or restore SOURCE NEW_FILE')
