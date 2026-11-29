import importlib.util
from contextlib import closing
import os
from pathlib import Path
import sqlite3
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch


PROJECT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('pastvu_pump', PROJECT / 'tools/geo/pastvu_pump.py')
PUMP = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(PUMP)


@unittest.skipUnless(os.name == 'nt', 'pump supervises Windows processes')
class PumpTimeoutTests(unittest.TestCase):
    def run_pump(self, outcomes):
        archive = Path(self.directory.name).resolve()
        database = archive / 'manifest.sqlite'
        events = []
        outcomes = iter(outcomes)
        with closing(sqlite3.connect(database)) as connection, connection:
            connection.execute('CREATE TABLE asset (cid INTEGER PRIMARY KEY, state TEXT)')
            connection.executemany('INSERT INTO asset VALUES (?, ?)', [(1, 'pending'), (2, 'pending')])

        def spawn(*args, **kwargs):
            returncode, cid = next(outcomes)
            if cid is not None:
                with closing(sqlite3.connect(database)) as connection, connection:
                    queued = connection.execute("SELECT MIN(cid) FROM asset WHERE state = 'pending'").fetchone()[0]
                    self.assertEqual(queued, cid)
                    connection.execute("UPDATE asset SET state = 'ok' WHERE cid = ?", (cid,))
            return FakeChild(returncode)

        with (
            patch.object(PUMP, 'ARCHIVE', archive),
            patch.object(PUMP.time, 'monotonic', side_effect=range(0, 10_000, 200)),
            patch.object(PUMP.subprocess, 'Popen', side_effect=spawn),
            patch.object(PUMP, 'event', side_effect=lambda action, **details: events.append((action, details))),
            patch.object(PUMP, 'report', return_value={'reason': PUMP.BATCH_REMAINING}),
        ):
            result = PUMP.pump(SimpleNamespace(batch_count=4, max_batches=1), [])
        self.assertEqual(list(outcomes), [])
        return result, events

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory(dir=PROJECT / 'local' if (PROJECT / 'local').exists() else None)
        self.addCleanup(self.directory.cleanup)

    def test_timeout_resumes_from_committed_checkpoint(self):
        result, events = self.run_pump([(None, 1), (0, 2)])
        self.assertEqual(result, 0)
        self.assertEqual([name for name, _ in events], ['started', 'batch_timeout_retry', 'batch_finished', 'run_limit_reached'])
        self.assertEqual(events[1][1]['saved'], 1)
        self.assertEqual(events[1][1]['pending'], 1)

    def test_repeated_timeouts_stop_after_bounded_backoff(self):
        result, events = self.run_pump([(None, None)] * 4)
        self.assertEqual(result, 2)
        self.assertEqual(events[-1][0], 'batch_timeout_limit')
        self.assertEqual([data['delay_seconds'] for name, data in events if name == 'batch_timeout_retry'], [30, 60, 120])

    def test_terminal_worker_response_stops_immediately(self):
        result, events = self.run_pump([(2, None)])
        self.assertEqual(result, 2)
        self.assertEqual([name for name, _ in events], ['started', 'worker_stopped'])


class FakeChild:
    pid = 200

    def __init__(self, returncode):
        self.returncode = returncode

    def poll(self):
        return self.returncode

    def terminate(self):
        self.returncode = 1

    def wait(self, timeout):
        if self.returncode is None:
            raise AssertionError('guard was left running at timeout')
        return self.returncode
