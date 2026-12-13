"""Serve only the bundled UI on this computer. Close the console to stop."""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from urllib.parse import urlsplit,unquote
import sys,webbrowser,os,mimetypes
BASE=(Path(__file__).resolve().parent/'Web-preview').resolve()
mimetypes.add_type('text/javascript','.js')
mimetypes.add_type('text/javascript','.mjs')
mimetypes.add_type('text/css','.css')
mimetypes.add_type('application/wasm','.wasm')
class Pages(SimpleHTTPRequestHandler):
 def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(BASE),**kwargs)
 def list_directory(self,path):self.send_error(404);return None
 def log_message(self,*args):pass
 def send_head(self):
  if self.headers.get('Host','').split(':')[0] not in ('127.0.0.1','localhost'):self.send_error(403);return None
  q=Path(self.translate_path(self.path)).resolve()
  if not q.is_relative_to(BASE):self.send_error(403);return None
  if not q.exists() and not q.suffix and 'text/html' in self.headers.get('Accept',''):self.path='/index.html'
  return super().send_head()
 def end_headers(self):
  self.send_header('Cache-Control','no-store')
  self.send_header('X-Content-Type-Options','nosniff')
  super().end_headers()
if __name__=='__main__':
 if not (BASE/'index.html').is_file():raise SystemExit('Extract the whole ZIP first.')
 import hashlib
 port=17000+int(hashlib.sha256(str(BASE).encode()).hexdigest()[:5],16)%19000
 try:server=ThreadingHTTPServer(('127.0.0.1',port),Pages)
 except OSError:server=ThreadingHTTPServer(('127.0.0.1',0),Pages)
 url='http://127.0.0.1:%s/' % server.server_port
 print(url,flush=True)
 if '--check' not in sys.argv:
  print('Keep this window open. Press Ctrl+C to stop.',flush=True)
  webbrowser.open(url)
 try:server.serve_forever()
 except KeyboardInterrupt:pass
 finally:server.server_close()
