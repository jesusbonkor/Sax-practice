import functools, http.server, socketserver, threading, os
BASE = os.path.dirname(os.path.abspath(__file__))

def start(port=8812):
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=BASE)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", port), handler)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd
