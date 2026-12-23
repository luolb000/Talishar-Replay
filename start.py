"""Serve only player assets on loopback, never the user's replay files."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json, re, threading, webbrowser, os, time, mimetypes
from urllib.parse import urlsplit, unquote

root=Path(__file__).resolve().parent
state=dict(running=False, done=0, total=0)
lock=threading.Lock()
last=time.monotonic()

def sync():
    try:
        from cards import update
        def progress(done,total,new,failed):
            state.update(done=done,total=total,new=new,failed=failed)
        update(progress)
    except Exception as exc:
        print(exc,flush=True)
        state.update(error='无法更新，请检查网络和 Python requests 依赖后重试')
    finally:
        state.update(running=False)

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def reply(self,body,kind,cache='no-store'):
        self.send_response(200)
        self.send_header('Content-Type',kind)
        self.send_header('Cache-Control',cache)
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def status(self):
        self.reply(json.dumps(state).encode(),'application/json')
    def valid(self):
        return self.headers.get('Host')==address
    def do_POST(self):
        if not self.valid() or self.headers.get('Origin')!='http://'+address or self.path!='/update' or self.headers.get('X-Replay')!='local':
            return self.send_error(403)
        with lock:
            if not state['running']:
                state.clear()
                state.update(running=True,done=0,total=0)
                threading.Thread(target=sync,daemon=True).start()
        self.status()
    def do_GET(self):
        global last
        if not self.valid(): return self.send_error(403)
        last=time.monotonic()
        path=unquote(urlsplit(self.path).path)[1:] or 'Talishar Replay.html'
        if path=='status': return self.status()
        card=re.fullmatch(r'english/[\w-]+\.webp',path)
        icon=path=='gold-chain.webp' or re.fullmatch(r'(?:symbol-(?:attack|defense|health|resource|hit|draconic|onChain)|turnWidget-ActionPoint(?:Blue|Red)New)\.png',path)
        if not card and not icon and path not in ('Talishar Replay.html','upstream.css','replay.css','fflate.js','replay.js','favicon.svg','Default.webp','drawing_cards.wav','sword-clash.wav'):
            return self.send_error(404)
        file=root/path
        if not file.is_file() or file.is_symlink(): return self.send_error(404)
        self.reply(file.read_bytes(),mimetypes.guess_type(path)[0] or 'image/webp',
                   'private, max-age=3600' if card else 'no-store')

with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
    address='127.0.0.1:'+str(server.server_port)
    url='http://'+address+'/'
    print(url,flush=True)
    if 'REPLAY_TEST' not in os.environ: webbrowser.open(url)
    server.timeout=4
    while state['running'] or time.monotonic()-last<300:
        server.handle_request()
