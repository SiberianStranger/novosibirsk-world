"""Admission and supervision for a single local Windows development workload.

status
run LABEL -- executable [arguments ...]
No polling to acquire admission. Uses stdlib only. Kills only the assigned job
tree at the runtime reserve or when the supervisor's job handle is closed.
"""
import ctypes as ct
from ctypes import wintypes as wt
import datetime as dt
from functools import lru_cache
from typing import NamedTuple
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

MIB = 1024 * 1024
START = (3072, 6144)
RUN = (1536, 3072)
ROOT = Path(__file__).resolve().parents[2]
LOG = ROOT / 'local/qa/host-budget.jsonl'
MUTEX = r'Local\CodexWorkstationHeavyTask-v1'

class Budget(NamedTuple):
    start: tuple[int, int]
    reserve: tuple[int, int]
    cap_mib: int

# Explicit task profiles. Unknown jobs use the conservative GPU/package profile.
HEAVY = Budget(START, RUN, 2048)
MAP_VIEWPORT = Budget((1280, 2560), (512, 1280), 1024)
MAP_VIEWPORT_LABELS = {"satellite-browser", "panorama-viewport"}
PROFILES = {
    'small': Budget((512, 1280), (320, 1024), 128),
    'metadata-write': Budget((256, 768), (160, 576), 48),
    'raster-stream': Budget((384, 1024), (256, 768), 72),
    'texture-stream': Budget((544, 1500), (320, 1024), 176),
    'pastvu-resume': Budget((512, 1280), (320, 1024), 128),
    'compile-test-fixtures': Budget((768, 2048), (384, 1280), 384),
    'asset-convert': Budget((896, 2560), (512, 1536), 384),
    # Measured 205 MiB for this specific single-process wardrobe rebuild.
    'wardrobe-fit': Budget((640, 1600), (352, 1100), 272),
    # One reused desktop map or panorama tab. Keep a separate per-tree cap.
    'satellite-browser': MAP_VIEWPORT,
    'panorama-viewport': MAP_VIEWPORT,
    'web-build': Budget((1024, 3072), (512, 1536), 768),
}

SIZE = ct.c_size_t

class Perf(ct.Structure):
    _fields_ = [('size', wt.DWORD)] + [(name, SIZE) for name in
        'commit limit peak physical available cache kernel paged nonpaged page'.split()] + [
        ('handles', wt.DWORD), ('processes', wt.DWORD), ('threads', wt.DWORD)]

class BasicLimits(ct.Structure):
    _fields_ = [('per_process_time', ct.c_longlong), ('per_job_time', ct.c_longlong),
        ('flags', wt.DWORD), ('min_ws', SIZE), ('max_ws', SIZE), ('process_limit', wt.DWORD),
        ('affinity', SIZE), ('priority', wt.DWORD), ('scheduling', wt.DWORD)]

class ExtendedLimits(ct.Structure):
    _fields_ = [('basic', BasicLimits), ('io', ct.c_ulonglong * 6), ('proc_mem', SIZE),
        ('job_mem', SIZE), ('proc_peak', SIZE), ('job_peak', SIZE)]

def function(dll, name, result, *args):
    fn = getattr(dll, name)
    fn.argtypes, fn.restype = args, result
    return fn

@lru_cache(maxsize=1)
def perf_query():
    return function(ct.WinDLL('psapi', use_last_error=True), 'GetPerformanceInfo', wt.BOOL,
                    ct.POINTER(Perf), wt.DWORD)

def sample():
    info = Perf()
    info.size = ct.sizeof(info)
    if not perf_query()(ct.byref(info), info.size):
        raise ct.WinError(ct.get_last_error())
    return {'available_mib': info.available * info.page // MIB,
            'commit_free_mib': (info.limit - info.commit) * info.page // MIB,
            'commit_limit_mib': info.limit * info.page // MIB}

def enough(s, limits):
    return s['available_mib'] >= limits[0] and s['commit_free_mib'] >= limits[1]

def record(action, label, state, pid=None, **details):
    entry = {'time': dt.datetime.now().astimezone().isoformat(timespec='seconds'),
             'action': action, 'label': label, 'supervisor': os.getpid(), 'pid': pid, 'cap_mib': PROFILES.get(label, HEAVY).cap_mib, **state, **details}
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with LOG.open('a', encoding='utf8') as stream:
        stream.write(json.dumps(entry, ensure_ascii=False) + '\n')
    print(json.dumps(entry, ensure_ascii=False), flush=True)

class ProcessEntry(ct.Structure):
    _fields_ = [('size', wt.DWORD), ('usage', wt.DWORD), ('pid', wt.DWORD),
                ('heap', SIZE), ('module', wt.DWORD), ('threads', wt.DWORD),
                ('parent', wt.DWORD), ('priority', wt.LONG), ('flags', wt.DWORD),
                ('exe', wt.WCHAR * 260)]

def owner_handles(k, close):
    """Keep handles, not just PIDs: a recycled PID is never the same owner."""
    snapshot = function(k, 'CreateToolhelp32Snapshot', wt.HANDLE, wt.DWORD, wt.DWORD)(2, 0)
    if snapshot == ct.c_void_p(-1).value:
        raise ct.WinError(ct.get_last_error())
    rows = {}
    try:
        entry = ProcessEntry()
        entry.size = ct.sizeof(entry)
        first = function(k, 'Process32FirstW', wt.BOOL, wt.HANDLE, ct.POINTER(ProcessEntry))
        next_entry = function(k, 'Process32NextW', wt.BOOL, wt.HANDLE, ct.POINTER(ProcessEntry))
        valid = first(snapshot, ct.byref(entry))
        while valid:
            rows[entry.pid] = (entry.parent, entry.exe.lower())
            valid = next_entry(snapshot, ct.byref(entry))
    finally:
        close(snapshot)
    immediate = os.getppid()
    needed = {immediate}
    cursor = immediate
    visited = set()
    while cursor in rows and cursor not in visited:
        visited.add(cursor)
        parent, name = rows[cursor]
        if name == 'codex.exe': needed.add(cursor)
        cursor = parent
    open_process = function(k, 'OpenProcess', wt.HANDLE, wt.DWORD, wt.BOOL, wt.DWORD)
    handles = []
    try:
        for pid in needed:
            h = open_process(0x00100000, False, pid)  # SYNCHRONIZE
            if not h: raise ct.WinError(ct.get_last_error())
            handles.append(h)
        return handles
    except BaseException:
        for h in handles: close(h)
        raise

def supervise(label, argv):
    import _winapi
    budget = PROFILES.get(label, HEAVY)
    k = ct.WinDLL('kernel32', use_last_error=True)
    close = function(k, 'CloseHandle', wt.BOOL, wt.HANDLE)
    mutex = None
    if label not in MAP_VIEWPORT_LABELS:
        mutex = function(k, 'CreateMutexW', wt.HANDLE, wt.LPVOID, wt.BOOL, wt.LPCWSTR)(None, True, MUTEX)
        code = ct.get_last_error()
        if not mutex:
            raise ct.WinError(code)
        if code == 183:  # ERROR_ALREADY_EXISTS
            close(mutex)
            record('busy', label, sample())
            return 75
    job = process = thread = None
    owners = []
    try:
        state = sample()
        if not enough(state, budget.start):
            record('refused', label, state, required_available_mib=budget.start[0], required_commit_free_mib=budget.start[1])
            return 75
        owners = owner_handles(k, close)
        exe = shutil.which(argv[0])
        if not exe:
            raise FileNotFoundError(argv[0])
        if Path(exe).suffix.lower() in {'.cmd', '.bat'}:
            raise ValueError('Pass the executable directly (node, python or pwsh -File).')
        job = function(k, 'CreateJobObjectW', wt.HANDLE, wt.LPVOID, wt.LPCWSTR)(None, None)
        if not job:
            raise ct.WinError(ct.get_last_error())
        limits = ExtendedLimits()
        # Windows enforces the group commit ceiling on every allocation, even
        # between calls to sample(). This applies only to this process tree.
        limits.basic.flags = 0x2000 | 0x0200  # KILL_ON_JOB_CLOSE | JOB_MEMORY
        limits.job_mem = budget.cap_mib * MIB
        configure = function(k, 'SetInformationJobObject', wt.BOOL, wt.HANDLE, ct.c_int, wt.LPVOID, wt.DWORD)
        if not configure(job, 9, ct.byref(limits), ct.sizeof(limits)):
            raise ct.WinError(ct.get_last_error())
        env = dict(os.environ, NSK_RESOURCE_JOB=str(os.getpid()))
        if budget != HEAVY:
            env.update(OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='1', MKL_NUM_THREADS='1', GOMAXPROCS='2')
        # Suspend before assignment so even a child which immediately spawns
        # another worker is supervised. Never target unrelated processes.
        process, thread, pid, _ = _winapi.CreateProcess(
            exe, subprocess.list2cmdline([exe, *argv[1:]]), None, None, True,
            0x00000004 | 0x00000400 | 0x00004000, env, None, subprocess.STARTUPINFO())
        assign = function(k, 'AssignProcessToJobObject', wt.BOOL, wt.HANDLE, wt.HANDLE)
        if not assign(job, process):
            error = ct.get_last_error()
            _winapi.TerminateProcess(process, 75)
            raise ct.WinError(error)
        record('started', label, state, pid)
        if function(k, 'ResumeThread', wt.DWORD, wt.HANDLE)(thread) == 0xFFFFFFFF:
            raise ct.WinError(ct.get_last_error())
        last_log = time.monotonic()
        while _winapi.WaitForSingleObject(process, 1000) == 258:
            state = sample()
            if any(_winapi.WaitForSingleObject(h, 0) == 0 for h in owners):
                record('owner_exited', label, state, pid)
                return 75
            if not enough(state, budget.reserve):
                record('stopped_at_reserve', label, state, pid)
                return 75
            if time.monotonic() - last_log >= 30:
                record('running', label, state, pid)
                last_log = time.monotonic()
        result = _winapi.GetExitCodeProcess(process)
        metrics = ExtendedLimits()
        query = function(k, 'QueryInformationJobObject', wt.BOOL, wt.HANDLE, ct.c_int, wt.LPVOID, wt.DWORD, wt.LPVOID)
        measured = query(job, 9, ct.byref(metrics), ct.sizeof(metrics), None)
        record('exit_'+str(result), label, sample(), pid,
               peak_job_commit_mib=round(metrics.job_peak/MIB, 1) if measured else None)
        return result
    finally:
        if job: close(job)
        for h in owners: close(h)
        if thread: close(thread)
        if process: close(process)
        if mutex:
            function(k, 'ReleaseMutex', wt.BOOL, wt.HANDLE)(mutex)
            close(mutex)

def main():
    if os.name != 'nt':
        raise SystemExit('This supervisor uses Windows commit accounting.')
    if sys.argv[1:] == ['status']:
        s = sample()
        print(json.dumps({**s, 'heavy_start_allowed': enough(s, START),
                          'runtime_reserve_ok': enough(s, RUN),
                          'admission': {name: enough(s, b.start) for name, b in PROFILES.items()}}))
        return 0
    if len(sys.argv) < 5 or sys.argv[1] != 'run' or sys.argv[3] != '--':
        raise SystemExit(__doc__)
    return supervise(sys.argv[2], sys.argv[4:])

if __name__ == '__main__':
    raise SystemExit(main())
