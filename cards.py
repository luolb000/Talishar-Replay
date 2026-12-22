"""English WebP mirror for Talishar Replay. No replay data is transmitted."""
from pathlib import Path
import concurrent.futures as futures
import hashlib, threading, re, time, os
import requests
from requests.adapters import HTTPAdapter

ROOT = Path(__file__).resolve().parent
DIR = ROOT / 'english'
API = 'https://api.github.com/repos/Talishar/CardImages/'
PATH = 'media/uploaded/public/cardimages'
local = threading.local()

def get(url):
    if not hasattr(local,'client'):
        local.client = requests.Session()
        local.client.mount('https://',HTTPAdapter(max_retries=1))
    r = local.client.get(url,timeout=(8,25))
    r.raise_for_status()
    return r

def digest(b):
    return hashlib.sha1(b'blob %d\0'%len(b)+b).hexdigest()

def install(item):
    name, sha = item
    path = (ROOT if name == 'CardBack.webp' else DIR) / name
    if path.is_file() and digest(path.read_bytes()) == sha:
        return 0
    for base in ('https://images.talishar.net/public/cardimages/english/',
                 'https://images.talishar.net/public/cardimages/english/',
                 'https://raw.githubusercontent.com/Talishar/CardImages/main/'+PATH+'/english/'):
        try:
            data = get(base+name+('' if base.startswith('https://raw') else '?v='+sha[:9])).content
            if data[8:12] == b'WEBP' and digest(data)==sha:
                tmp = path.with_suffix('.part')
                tmp.write_bytes(data)
                os.replace(tmp,path)
                return 1
        except (requests.RequestException,OSError):
            time.sleep(.35)
    return -1

def update(report):
    DIR.mkdir(exist_ok=True)
    entries = get(API+'contents/'+PATH).json()
    tree = get(API+'git/trees/'+next(e['sha'] for e in entries if e['name']=='english')).json()
    if tree.get('truncated') or not tree.get('tree'):
        raise ValueError('Incomplete card list')
    items = [(e['path'],e['sha']) for e in tree['tree'] if re.fullmatch(r'[a-zA-Z0-9_.,!()~ +\'&-]+\.webp',e['path'])]
    if not items or len(items)!=sum(e['path'].endswith('.webp') and e['path']!='.webp' for e in tree['tree']):
        raise ValueError('Unexpected card filenames')
    # The default back lives on the image server outside the card manifest.
    if not (ROOT / 'CardBack.webp').is_file():
        items.append(('CardBack.webp','eb11a014162b10ebf33daf80846376b76f879b7f'))
    failed, new = [],0
    report(0,len(items),0,0)
    with futures.ThreadPoolExecutor(max_workers=10) as pool:
        jobs={pool.submit(install,item):item[0] for item in items}
        for i,job in enumerate(futures.as_completed(jobs),1):
            result=job.result()
            if result<0: failed.append(jobs[job])
            else: new+=result
            report(i,len(items),new,len(failed))
    if failed: print('Failed:',failed[:20],flush=True)

if __name__=='__main__':
    update(lambda i,n,new,bad: print(i,n,new,bad,flush=True) if i%250==0 or i==n else None)
