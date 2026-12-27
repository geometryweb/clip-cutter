import functools
import http.server
import socketserver
import sys
import threading
import webbrowser
from pathlib import Path

APP_TITLE = "Clip Cutter & Cropper"


def get_base_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
    return Path(__file__).resolve().parent


def get_web_dir() -> Path:
    base = get_base_dir()
    candidate = base.parent / "web"
    if candidate.exists():
        return candidate
    return base / "web"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def start_local_server(web_dir: Path):
    handler = functools.partial(QuietHandler, directory=str(web_dir))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def main():
    web_dir = get_web_dir()
    if not web_dir.exists():
        print(f"웹 폴더를 찾을 수 없습니다: {web_dir}")
        sys.exit(1)

    httpd, port = start_local_server(web_dir)
    url = f"http://127.0.0.1:{port}/index.html"
    print(f"{APP_TITLE} 로컬 서버 실행 중: {url}")
    print("종료하려면 이 창에서 Ctrl+C를 누르세요.")
    webbrowser.open(url)

    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        print("\n서버를 종료합니다.")
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    main()
