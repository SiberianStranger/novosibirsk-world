"""Run short supervised PastVu resume batches while the launch owner is alive."""
import argparse
import ctypes as ct
from ctypes import wintypes as wt
import datetime as dt
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import time


PROJECT = Path(__file__).resolve().parents[2]
ARCHIVE = PROJECT / 'local/research/pastvu'
GUARD = PROJECT / 'tools/lab/host_budget.py'
WORKER = Path(__file__).with_name('pastvu_archive.py')
LOG = PROJECT / 'local/research/pastvu-pump.jsonl'
BATCH_REMAINING = 'batch limit reached; pending queue remains'
BETWEEN_BATCHES_SECONDS = 25
BATCH_TIMEOUT_SECONDS = 60
TIMEOUT_RETRY_DELAYS_SECONDS = (30, 60, 120)


def event(action, **details):
    line = json.dumps({'time': dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),
                       'pump': os.getpid(), 'owner': os.getppid(), 'action': action, **details})
    with LOG.open('a', encoding='utf-8') as stream:
        stream.write(line + '\n')
    print(line, flush=True)


def report():
    data = json.loads((ARCHIVE / 'report.json').read_text(encoding='utf-8'))
    return {key: data.get(key) for key in ('reason', 'saved', 'unsaved_known', 'unavailable',
            'complete_coordinate_radius_exclusive_m', 'farthest_saved_m', 'archive_bytes_before_report_update')}


def checkpoint():
    uri = (ARCHIVE / 'manifest.sqlite').as_uri() + '?mode=ro'
    connection = sqlite3.connect(uri, uri=True, timeout=5)
    try:
        counts = dict(connection.execute('SELECT state, COUNT(*) FROM asset GROUP BY state'))
    finally:
        connection.close()
    return {'saved': counts.get('ok', 0), 'pending': counts.get('pending', 0)}


def pump(args, owners):
    import _winapi

    def owner_alive():
        return all(_winapi.WaitForSingleObject(handle, 0) == 258 for handle in owners)

    completed = 0
    backoff = 10
    consecutive_timeouts = 0
    env = dict(os.environ)
    deps = str(PROJECT / 'local/research/pastvu-deps')
    env['PYTHONPATH'] = os.pathsep.join(filter(None, (deps, env.get('PYTHONPATH'))))
    env['PYTHONUTF8'] = '1'
    argv = [sys.executable, '-I', '-S', str(GUARD), 'run', 'pastvu-resume', '--',
            sys.executable, '-u', str(WORKER), 'resume', '--batch-count', str(args.batch_count)]

    def keep_running():
        return owner_alive() and not (ARCHIVE / '.stop').exists()

    def pause(seconds):
        deadline = time.monotonic() + seconds
        while keep_running() and time.monotonic() < deadline:
            time.sleep(min(0.5, max(0, deadline - time.monotonic())))

    event('started', batch_count=args.batch_count, max_batches=args.max_batches, cap_mib=128,
          worker_timeout_seconds=BATCH_TIMEOUT_SECONDS, between_batches_seconds=BETWEEN_BATCHES_SECONDS,
          timeout_retry_delays_seconds=TIMEOUT_RETRY_DELAYS_SECONDS)
    while keep_running():
        child = subprocess.Popen(argv, cwd=PROJECT, env=env)
        deadline = time.monotonic() + BATCH_TIMEOUT_SECONDS
        try:
            while child.poll() is None and owner_alive() and time.monotonic() < deadline:
                time.sleep(0.25)
        finally:
            still_running = child.poll() is None
            if still_running:
                child.terminate()
                child.wait(timeout=5)
        if not owner_alive():
            event('owner_exited', guard=child.pid)
            return 0
        if still_running:
            if (ARCHIVE / '.stop').exists():
                event('operator_stop', guard=child.pid)
                return 0
            try:
                saved = checkpoint()
            except sqlite3.Error as exc:
                event('checkpoint_failed', guard=child.pid, error=str(exc))
                return 2
            if consecutive_timeouts == len(TIMEOUT_RETRY_DELAYS_SECONDS):
                event('batch_timeout_limit', guard=child.pid, **saved)
                return 2
            delay = TIMEOUT_RETRY_DELAYS_SECONDS[consecutive_timeouts]
            consecutive_timeouts += 1
            event('batch_timeout_retry', guard=child.pid, delay_seconds=delay,
                  consecutive_timeouts=consecutive_timeouts, **saved)
            pause(delay)
            continue
        if child.returncode == 75:
            event('guard_deferred', guard=child.pid, delay_seconds=backoff)
            pause(backoff)
            backoff = min(backoff + 10, 30)
            continue
        if child.returncode != 0:
            if (ARCHIVE / '.stop').exists():
                event('operator_stop', guard=child.pid)
                return 0
            event('worker_stopped', guard=child.pid, exit_code=child.returncode,
                  **(report() if child.returncode == 2 else {}))
            return child.returncode
        summary = report()
        completed += 1
        consecutive_timeouts = 0
        event('batch_finished', batches=completed, guard=child.pid, **summary)
        if summary['reason'] != BATCH_REMAINING:
            return 0
        if args.max_batches is not None and completed >= args.max_batches:
            event('run_limit_reached', batches=completed)
            return 0
        backoff = 10
        pause(BETWEEN_BATCHES_SECONDS)
    event('operator_stop' if owner_alive() else 'owner_exited')
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--batch-count', type=int, choices=range(4, 9), default=4)
    parser.add_argument('--max-batches', type=int)
    args = parser.parse_args()
    if os.name != 'nt':
        parser.error('this pump requires the Windows host guard')
    if args.max_batches is not None and args.max_batches < 1:
        parser.error('--max-batches must be positive')

    sys.path.insert(0, str(GUARD.parent))
    from host_budget import function, owner_handles

    kernel = ct.WinDLL('kernel32', use_last_error=True)
    close = function(kernel, 'CloseHandle', wt.BOOL, wt.HANDLE)
    mutex = function(kernel, 'CreateMutexW', wt.HANDLE, wt.LPVOID, wt.BOOL, wt.LPCWSTR)(
        None, True, r'Local\NovosibirskWorldPastVuPump-v1')
    error = ct.get_last_error()
    if not mutex:
        raise ct.WinError(error)
    if error == 183:
        close(mutex)
        print('A PastVu pump already holds the project mutex.', file=sys.stderr)
        return 75
    owners = []
    try:
        owners = owner_handles(kernel, close)
        return pump(args, owners)
    finally:
        for owner in owners:
            close(owner)
        function(kernel, 'ReleaseMutex', wt.BOOL, wt.HANDLE)(mutex)
        close(mutex)


if __name__ == '__main__':
    raise SystemExit(main())
