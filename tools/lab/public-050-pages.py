import hashlib,http.client,pathlib,threading,time,urllib.parse
from concurrent.futures import ThreadPoolExecutor
base=pathlib.Path('docs/play');local=threading.local()
def check(path):
    relative=path.relative_to(base).as_posix()
    expected=hashlib.sha256(path.read_bytes()).digest()
    for attempt in range(4):
        try:
            if not getattr(local,'connection',None):
                local.connection=http.client.HTTPSConnection('siberianstranger.github.io',timeout=35)
            connection=local.connection
            connection.request('GET','/novosibirsk-world/play/'+urllib.parse.quote(relative,safe='/'),headers={
                'User-Agent':'Siberian-Kino-public-release-check/0.5.0','Accept-Encoding':'identity','Cache-Control':'no-cache'})
            response=connection.getresponse()
            if response.status!=200:raise ValueError('HTTP '+str(response.status))
            digest=hashlib.sha256();size=0
            while chunk:=response.read(65536):digest.update(chunk);size+=len(chunk)
            if digest.digest()!=expected or size!=path.stat().st_size:raise ValueError('Digest/size mismatch')
            return size
        except (OSError,http.client.HTTPException,ValueError) as ex:
            if getattr(local,'connection',None):local.connection.close();local.connection=None
            if attempt==3:raise RuntimeError('Public file '+relative+': '+str(ex)) from None
            time.sleep(2**attempt)
paths=sorted(p for p in base.rglob('*') if p.is_file())
total=0
with ThreadPoolExecutor(max_workers=8) as pool:
    for i,size in enumerate(pool.map(check,paths),1):
        total+=size
        if i%500==0:print('Verified',i,'public files',flush=True)
assert (len(paths),total)==(4228,164422674)
print('PASS: anonymous HTTPS returned all',len(paths),'public web files with exact SHA-256 and',total,'bytes.')
