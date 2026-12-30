#!/usr/bin/env python3
"""A pretend AI service for the tests: HTTPS on https://localhost:8443/v1, with a key, like Groq, NVIDIA NIM or OpenRouter.
   pretend-cloud.py --certificate      makes tests/pretend.pem and pretend.key (needs openssl)
   pretend-cloud.py                    runs the service"""
import json, os, ssl, subprocess, sys, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__)); PEM, KEY = os.path.join(HERE, 'pretend.pem'), os.path.join(HERE, 'pretend.key'); GOOD = 'Bearer pretend-key-1234'
if '--certificate' in sys.argv:
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-keyout', KEY, '-out', PEM], check=True, stderr=subprocess.DEVNULL); sys.exit()


class Pretend(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *a):
        pass

    def reply(self, code, v, extra=()):
        b = json.dumps(v).encode(); self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b)))
        for k, w in extra: self.send_header(k, w)
        self.end_headers(); self.wfile.write(b)

    def refused(self):
        if self.headers.get('Authorization') == GOOD: return False
        self.reply(401, {'error': {'message': 'Invalid API Key', 'code': 'invalid_api_key'}}, [('WWW-Authenticate', 'Bearer')]); return True

    def do_GET(self):
        if self.path == '/v1/models' and not self.refused(): self.reply(200, {'data': [{'id': n} for n in ('whisper-large-v3', 'openai/gpt-oss-120b', 'slow-model', 'busy-model', 'nvidia/nv-embed-v1')]})

    def do_POST(self):
        q = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        if self.refused(): return
        if 'temperature' in q: return self.reply(400, {'error': {'message': 'temperature is not allowed'}})
        if q['model'] == 'busy-model': return self.reply(429, {'error': {'message': 'Rate limit reached. Please try again in 7.66s.'}}, [('retry-after', '8')])
        web = q.get('tools') == [{'type': 'browser_search'}] and q.get('tool_choice') == 'required'; text = q['messages'][0]['content']
        words = ('**Main point:** The story has %d letters ₹【1†L3-L5】.\n- Web: %s\n- See https://example.com/story for more.' % (len(text), 'asked' if web and 'from web' in text else 'not asked')).split(' ')
        self.send_response(200); self.send_header('Content-Type', 'text/event-stream'); self.send_header('Transfer-Encoding', 'chunked'); self.end_headers()
        parts = [{'delta': {'reasoning': 'Hm.'}}] + [{'delta': {'content': w + ' '}} for w in words] + [{'delta': {'annotations': [{'type': 'url_citation', 'url_citation': {'url': 'https://example.org/a', 'title': 'A page'}}]}}, {'delta': {}, 'finish_reason': 'length'}]
        try:
            for p in [json.dumps({'choices': [p]}, ensure_ascii=False) for p in parts] + ['[DONE]']:
                d = ('data: ' + p + '\n\n').encode(); self.wfile.write(b'%x\r\n%s\r\n' % (len(d), d)); self.wfile.flush(); time.sleep(3 if q['model'] == 'slow-model' else .05)
            self.wfile.write(b'0\r\n\r\n')
        except OSError: pass


s = ThreadingHTTPServer(('127.0.0.1', 8443), Pretend); c = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); c.load_cert_chain(PEM, KEY); s.socket = c.wrap_socket(s.socket, server_side=True); s.serve_forever()
