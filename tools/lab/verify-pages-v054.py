import hashlib
import http.client
import json
import pathlib
import sys
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

data = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding='utf-8'))
local = threading.local()
request_spacing = 0.024
request_gate = threading.Lock()
next_request_at = 0.0
base = pathlib.Path('docs/play')


def verify(item):
    relative, expected = item
    global next_request_at
    for attempt in range(7):
        try:
            if not getattr(local, 'connection', None):
                local.connection = http.client.HTTPSConnection('siberianstranger.github.io', timeout=35)
            connection = local.connection
            url = '/novosibirsk-world/play/' + urllib.parse.quote(relative, safe='/')
            with request_gate:
                now = time.monotonic()
                slot = max(now, next_request_at)
                next_request_at = slot + request_spacing
            time.sleep(max(0, slot - time.monotonic()))
            connection.request('GET', url, headers={
                'User-Agent': 'Siberian-Kino-public-release-check/0.5.4',
                'Accept-Encoding': 'identity',
                'Cache-Control': 'no-cache',
            })
            response = connection.getresponse()
            if response.status == 429:
                retry = response.getheader('Retry-After', '60')
                seconds = min(180, max(60, int(retry))) if retry.isdecimal() else 60
                response.close()
                with request_gate:
                    next_request_at = max(next_request_at, time.monotonic() + seconds)
                raise ValueError(f'HTTP 429; honoring {seconds} seconds retry delay')
            if response.status != 200:
                raise ValueError(f'HTTP {response.status}')
            digest = hashlib.sha256()
            size = 0
            while chunk := response.read(65536):
                digest.update(chunk)
                size += len(chunk)
            if digest.hexdigest() != expected or size != (base / relative).stat().st_size:
                raise ValueError('SHA-256 or size differs from the tested file')
            return size
        except (OSError, http.client.HTTPException, ValueError) as error:
            if getattr(local, 'connection', None):
                local.connection.close()
                local.connection = None
            if attempt == 6:
                raise RuntimeError(f'{relative}: {error}') from None
            time.sleep(2**attempt)


files = data['files']
total = 0
with ThreadPoolExecutor(max_workers=4) as pool:
    for index, size in enumerate(pool.map(verify, files.items()), 1):
        total += size
        if index % 500 == 0:
            print(f'Verified {index} public files', flush=True)
print(f'PASS: anonymous HTTPS verified {len(files)} files and {total} bytes for {data["commit"]}.')
