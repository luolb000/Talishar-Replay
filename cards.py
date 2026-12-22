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
# Talishar serves these special layer images separately from the English faces.
LAYER_IMAGES = {
    'FINALIZECHAINLINK.webp': '277ffa47c9d82d5dd009d734125813dcd3d37bf3',
    'RESOLUTIONSTEP.webp': '33ae00025bd8a075778e4c0920a4bba3e5f5fbd4',
    'ENDTURN.webp': 'bf616bf9f34983c791fb624ad557d33e00a27978',
    'DEFENDSTEP.webp': '068f24b2b3c9b1aecf03475ff1311b642435289d',
    'RESUMETURN.webp': '2defda57447dae0f99cd67fa54416dfb29a81b93',
    'WATERYGRAVE.webp': '0c23689c5eb55dbe5dbfd22019fc3fe0c587f979',
    'ATTACKSTEP.webp': 'a5169a7c5cdf92f8a1dfa7ec8a0fb3a22123f086',
    'STARTTURN.webp': 'de48e91a062c5002ccd6a16db82a6ae4f14f668b',
    'ENDPHASE.webp': '3a562a75d5b7d9b6ec1d6320e2ade716b85f73ff',
}

def get(url, *, image=False):
    if not hasattr(local,'client'):
        local.client = requests.Session()
        local.client.mount('https://',HTTPAdapter(max_retries=1))
    r = local.client.get(url,timeout=(8,25),allow_redirects=not image)
    r.raise_for_status()
    if image and r.status_code != 200:
        raise requests.RequestException('Unexpected response from Talishar')
    return r

def digest(b):
    return hashlib.sha1(b'blob %d\0'%len(b)+b).hexdigest()

def install(item):
    name, sha = item
    path = DIR / name
    if path.is_file() and digest(path.read_bytes()) == sha:
        return 0
    category = 'cardsquares' if name in LAYER_IMAGES else 'cardimages'
    url = f'https://images.talishar.net/public/{category}/english/{name}'
    for suffix in ('?v='+sha[:9], ''):
        try:
            data = get(url+suffix, image=True).content
            # FINALIZECHAINLINK is a PNG served under a .webp filename.
            if (data[8:12] == b'WEBP' or (name in LAYER_IMAGES and data.startswith(b'\x89PNG'))) and digest(data)==sha:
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
    items = list(LAYER_IMAGES.items()) + [(name,sha) for name,sha in items if name not in LAYER_IMAGES]
    failed, new = [],0
    report(0,len(items),0,0)
    with futures.ThreadPoolExecutor(max_workers=4) as pool:
        jobs={pool.submit(install,item):item[0] for item in items}
        for i,job in enumerate(futures.as_completed(jobs),1):
            result=job.result()
            if result<0: failed.append(jobs[job])
            else: new+=result
            report(i,len(items),new,len(failed))
    if failed: print('Failed:',failed[:20],flush=True)

if __name__=='__main__':
    update(lambda i,n,new,bad: print(i,n,new,bad,flush=True) if i%250==0 or i==n else None)
