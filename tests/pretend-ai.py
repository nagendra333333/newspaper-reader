# A pretend AI program for the Windows test: it answers like Ollama or LM Studio, in small pieces.
import json
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Pretend(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *a):
        pass

    def do_GET(self):
        body = json.dumps({'data': [{'id': 'pretend'}]}).encode()
        self.send_response(200)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        q = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        words = f"The story has {len(q['messages'][0]['content'])} letters ₹".split(' ')
        self.send_response(200)
        self.send_header('Transfer-Encoding', 'chunked')
        self.end_headers()
        for w in words + [None]:
            line = 'data: ' + ('[DONE]' if w is None else json.dumps({'choices': [{'delta': {'content': w + ' '}}]}, ensure_ascii=False)) + '\n\n'
            data = line.encode()
            self.wfile.write(b'%x\r\n%s\r\n' % (len(data), data))
            self.wfile.flush()
            time.sleep(.1)
        self.wfile.write(b'0\r\n\r\n')


ThreadingHTTPServer(('127.0.0.1', 11434), Pretend).serve_forever()
