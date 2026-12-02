"""Small Windows-only probes. Workloads here are sleeping stdlib children."""
import ctypes
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

guard_path = Path(__file__).resolve().parents[1] / 'tools/lab/host_budget.py'
spec = importlib.util.spec_from_file_location('guard', guard_path)
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)

HIGH = dict(available_mib=4096, commit_free_mib=8192, commit_limit_mib=40960)
LOW_RAM = {**HIGH, 'available_mib': 512}
LOW_COMMIT = {**HIGH, 'commit_free_mib': 228}

@unittest.skipUnless(sys.platform == 'win32', 'Windows job objects')
class BudgetTests(unittest.TestCase):
    def setUp(self):
        local = guard.ROOT / 'local/qa'
        local.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=local)
        self.addCleanup(self.temp.cleanup)
        self.folder = Path(self.temp.name)
        self.settings = patch.multiple(guard, LOG=self.folder/'events.jsonl',
                                       MUTEX=r'Local\NSK-guard-test-' + self.folder.name)
        self.settings.start()
        self.addCleanup(self.settings.stop)

    def test_two_independent_reserves(self):
        self.assertTrue(guard.enough(HIGH, guard.START))
        for low in [LOW_RAM, LOW_COMMIT]:
            with patch.object(guard, 'sample', return_value=low):
                self.assertEqual(guard.supervise('blocked', ['deliberately-missing.exe']), 75)
        self.assertNotIn('started', guard.LOG.read_text())

    def test_small_job_below_heavy_thresholds_enforces_real_commit_cap(self):
        state = {**HIGH, 'available_mib': 700, 'commit_free_mib': 1700}
        # Inspect the OS job limit without allocating the corresponding memory.
        probe = """import ctypes as C
from ctypes import wintypes as W
class B(C.Structure):
    _fields_=[('a',C.c_longlong*2),('flags',W.DWORD),('min',C.c_size_t),('max',C.c_size_t),('count',W.DWORD),('mask',C.c_size_t),('priority',W.DWORD),('cls',W.DWORD)]
class E(C.Structure):
    _fields_=[('b',B),('io',C.c_ulonglong*6),('process',C.c_size_t),('job',C.c_size_t),('peak',C.c_size_t*2)]
e=E()
assert C.windll.kernel32.QueryInformationJobObject(None,9,C.byref(e),C.sizeof(e),None)
assert e.b.flags & 0x200 and e.job == 128*1024*1024,(e.b.flags,e.job)
"""
        with patch.object(guard, 'sample', return_value=state):
            self.assertFalse(guard.enough(state,guard.HEAVY.start))
            self.assertEqual(guard.supervise('small',[sys.executable,'-I','-S','-c',probe]),0)
        event=json.loads(guard.LOG.read_text().splitlines()[-1])
        self.assertGreater(event['peak_job_commit_mib'],0)

    def test_ownership_and_exit_code(self):
        with patch.object(guard, 'sample', return_value=HIGH):
            self.assertEqual(guard.supervise('noop', [sys.executable,'-I','-S','-c','raise SystemExit(7)']), 7)

    def test_heavy_mutex_blocks_heavy_tasks_but_allows_capped_map_viewports(self):
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        create = guard.function(kernel,'CreateMutexW',guard.wt.HANDLE,guard.wt.LPVOID,guard.wt.BOOL,guard.wt.LPCWSTR)
        close = guard.function(kernel,'CloseHandle',guard.wt.BOOL,guard.wt.HANDLE)
        handle = create(None, False, guard.MUTEX)
        self.assertTrue(handle)
        try:
            state = {**HIGH, "available_mib": 1400, "commit_free_mib": 3000}
            self.assertFalse(guard.enough(state, guard.HEAVY.start))
            with patch.object(guard, "sample", return_value=state):
                self.assertEqual(guard.supervise("busy", ["missing.exe"]), 75)
                for label in ("satellite-browser", "panorama-viewport"):
                    with self.subTest(label=label):
                        command = [sys.executable, "-I", "-S", "-c", "pass"]
                        self.assertEqual(guard.supervise(label, command), 0)
                        event = json.loads(guard.LOG.read_text().splitlines()[-1])
                        self.assertEqual(event["label"], label)
                        self.assertEqual(event["cap_mib"], 1024)
        finally:
            close(handle)

    def test_low_commit_reaps_the_job_and_its_child(self):
        pidfile=self.folder/'child.pid'
        code = ("import subprocess,sys,time;from pathlib import Path;"
                "q=subprocess.Popen([sys.executable,'-I','-S','-c','import time;time.sleep(15)']);"
                "Path(sys.argv[1]).write_text(str(q.pid));time.sleep(15)")
        with patch.object(guard, 'sample', side_effect=[HIGH, LOW_COMMIT]):
            self.assertEqual(guard.supervise('reserve', [sys.executable,'-I','-S','-c',code,str(pidfile)]), 75)
        self.assertTrue(pidfile.is_file())
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        get=guard.function(kernel,'OpenProcess',guard.wt.HANDLE,guard.wt.DWORD,guard.wt.BOOL,guard.wt.DWORD)
        handle=get(0x00100000,False,int(pidfile.read_text()))
        if handle:
            try:
                self.assertEqual(guard.function(kernel,'WaitForSingleObject',guard.wt.DWORD,guard.wt.HANDLE,guard.wt.DWORD)(handle,2000),0)
            finally:
                guard.function(kernel,'CloseHandle',guard.wt.BOOL,guard.wt.HANDLE)(handle)

if __name__ == '__main__':
    unittest.main()
