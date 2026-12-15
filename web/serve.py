"""Run Avatar Web on loopback. Only the explicitly requested site importer accesses other hosts."""
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import argparse, json, threading, webbrowser, hashlib, http.client

HOME = Path(__file__).resolve().parent
APP = HOME / 'app'
import_lock = threading.Lock()

def manifest():
    files = {}
    for path in sorted(APP.rglob('*')):
        if not path.is_file() or path.name == 'sw.js' or path.name.startswith('.'):
            continue
        if path.is_symlink():
            raise ValueError('Unsupported link ' + str(path))
        blob = path.read_bytes()
        if blob.startswith(b'version https://git-lfs.github.com/spec/v1'):
            raise SystemExit('Missing Git LFS asset: '+path.name+'. Clone the repository with Git LFS and run git lfs pull, or extract the full Avatar Studio Web ZIP.')
        files[path.relative_to(APP).as_posix()] = [len(blob), hashlib.sha256(blob).hexdigest()]
    template = (HOME/'service-worker.js').read_text('utf8')
    data = json.dumps(files, separators=(',',':'), sort_keys=True)
    rev = hashlib.sha256((template+data).encode()).hexdigest()[:16]
    code = template.replace('__ASSET_MAP__',data).replace('__REVISION__',rev).encode('utf8')
    out = APP/'sw.js'
    if not out.exists() or out.read_bytes()!=code:
        out.write_bytes(code)
    print(f'Offline bundle {rev} has {len(files)} files ({sum(x[0] for x in files.values())/1e6:.1f} MB)',flush=True)

class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js':'text/javascript',
       '.mjs':'text/javascript','.wasm':'application/wasm','.webmanifest':'application/manifest+json',
       '.woff2':'font/woff2','.svg':'image/svg+xml'}
    def __init__(self,*args,**kwargs): super().__init__(*args,directory=str(APP),**kwargs)
    def list_directory(self,path): self.send_error(404)
    def end_headers(self):
        self.send_header('X-Avatar-Studio','web')
        self.send_header('Cross-Origin-Opener-Policy','same-origin')
        self.send_header('Cross-Origin-Embedder-Policy','require-corp')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Permissions-Policy','camera=(), microphone=(self), geolocation=()')
        self.send_header('Cache-Control','no-cache')
        self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self' blob: data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
        super().end_headers()
    def send_json(self,status,obj):
        data=json.dumps(obj,ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def do_POST(self):
        host=self.headers.get('Host','')
        if (self.path!='/_capture' or host not in ('127.0.0.1:'+str(self.server.server_port),'localhost:'+str(self.server.server_port))
            or self.headers.get('Origin')!='http://'+host or self.headers.get('X-Avatar-Import')!='website'):
            return self.send_json(403,{'error':'Use the local Creator to capture a website.'})
        if not import_lock.acquire(blocking=False):
            return self.send_json(409,{'error':'Another site is being imported.'})
        try:
            from website import crawl
            n=int(self.headers.get('Content-Length',0))
            if not 0<n<=5000:raise ValueError('Enter a shorter web address.')
            request=json.loads(self.rfile.read(n))
            result=crawl(str(request['url']),max(1,min(int(request['limit']),1000)),lambda message:None)
            self.send_json(200,result)
        except (ValueError,KeyError,TypeError,OSError) as e:
            self.send_json(400,{'error':str(e)})
        finally: import_lock.release()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port',type=int,default=7878)
    parser.add_argument('--open',action='store_true')
    parser.add_argument('--prepare',action='store_true',help='Refresh the static offline manifest only')
    options=parser.parse_args()
    if options.prepare:
        manifest()
        raise SystemExit
    url=f'http://127.0.0.1:{options.port}/'
    try:
        server=ThreadingHTTPServer(('127.0.0.1',options.port),Handler)
    except OSError:
        probe=http.client.HTTPConnection('127.0.0.1',options.port,timeout=3)
        try:
            probe.request('HEAD','/')
            if options.open and probe.getresponse().getheader('X-Avatar-Studio')=='web':
                webbrowser.open(url)
                raise SystemExit
        except (OSError,http.client.HTTPException):
            pass
        finally:
            probe.close()
        raise SystemExit('Port in use. Choose a different port with python -B serve.py --port 7879 --open')
    with server:
        manifest()
        print('Open '+url+' in Edge or Chrome. Press Ctrl+C to stop.',flush=True)
        if options.open:webbrowser.open(url)
        try:server.serve_forever()
        except KeyboardInterrupt:pass
