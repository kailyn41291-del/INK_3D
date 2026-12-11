"""本機網頁伺服器（支援影片拖進度：HTTP Range）。用法：python3 serve.py [起始連接埠] [--no-open]"""
import http.server, os, re, sys

class H(http.server.SimpleHTTPRequestHandler):
    def send_head(self):
        rng = self.headers.get("Range")
        path = self.translate_path(self.path)
        if not rng or not os.path.isfile(path): return super().send_head()
        m = re.match(r"bytes=(\d*)-(\d*)", rng); size = os.path.getsize(path)
        a = int(m.group(1)) if m.group(1) else max(0, size - int(m.group(2)))
        b = int(m.group(2)) if m.group(1) and m.group(2) else size - 1
        b = min(b, size - 1)
        f = open(path, "rb"); f.seek(a)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Content-Range", f"bytes {a}-{b}/{size}")
        self.send_header("Content-Length", str(b - a + 1))
        self.send_header("Accept-Ranges", "bytes")
        self.end_headers()
        self._left = b - a + 1
        return f

    def copyfile(self, src, dst):
        left = getattr(self, "_left", None)
        if left is None: return super().copyfile(src, dst)
        while left > 0:
            buf = src.read(min(65536, left))
            if not buf: break
            dst.write(buf); left -= len(buf)

    def log_message(self, *a): pass

    def end_headers(self):                                  # 不要讓瀏覽器留舊的網頁和影片（換了版本打開就是新的）
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

os.chdir(os.path.dirname(os.path.abspath(__file__)))
start = int(sys.argv[1]) if len(sys.argv) > 1 else 8810
srv = None
for port in range(start, start + 50):                      # 自己找一個空的連接埠（不用 lsof：有些 Mac 的系統服務占著 8770，lsof 會卡住）
    try: srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), H); break
    except OSError: continue
if srv is None: sys.exit("找不到空的連接埠")
url = f"http://127.0.0.1:{port}/"
print(f"書法3D展：{url}\n看完關掉這個視窗就好。", flush=True)
def open_browser():
    # Windows 筆電有內顯＋獨顯：用 Chrome 並強制獨顯（用內顯會卡到每秒只有幾格），獨立設定檔才不會被已開的 Chrome 吃掉參數
    if os.name == "nt":
        chrome = os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), r"Google\Chrome\Application\chrome.exe")
        if os.path.isfile(chrome):
            import subprocess
            prof = os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "書法3D展瀏覽器")
            subprocess.Popen([chrome, "--force_high_performance_gpu", f"--user-data-dir={prof}", "--no-first-run", "--new-window", url])
            print("已用 Chrome（獨立顯卡）打開。", flush=True)
            return
        print("沒有 Chrome，用預設瀏覽器開。很卡的話：Windows 設定 > 系統 > 顯示器 > 圖形，把瀏覽器設成「高效能」", flush=True)
    import webbrowser
    webbrowser.open(url)

if "--no-open" not in sys.argv:
    import threading
    threading.Timer(0.5, open_browser).start()   # 伺服器開好了才打開瀏覽器
srv.serve_forever()
