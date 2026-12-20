import functools
import http.server
import os
import socketserver
import sys
import threading
from pathlib import Path

from PySide6.QtCore import QUrl, Qt
from PySide6.QtGui import QIcon
from PySide6.QtWebEngineCore import QWebEngineDownloadRequest, QWebEngineProfile
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtWidgets import QApplication, QFileDialog, QMainWindow

APP_TITLE = "Clip Cutter & Cropper"


def get_base_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
    return Path(__file__).resolve().parent


def get_resources_path(*parts: str) -> str:
    return str(get_base_dir().joinpath("resources", *parts))


def get_web_dir() -> Path:
    base = get_base_dir()
    candidate = base.parent / "web"
    if candidate.exists():
        return candidate
    fallback = base / "web"
    return fallback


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


class ClipCutterWindow(QMainWindow):
    def __init__(self, port: int):
        super().__init__()
        self.setWindowTitle(APP_TITLE)
        self.resize(1120, 820)

        icon_path = get_resources_path("icons", "title_icon.ico")
        if os.path.exists(icon_path):
            self.setWindowIcon(QIcon(icon_path))

        self.web_view = QWebEngineView(self)
        self.setCentralWidget(self.web_view)

        profile = QWebEngineProfile.defaultProfile()
        profile.downloadRequested.connect(self._on_download_requested)

        self.web_view.load(QUrl(f"http://127.0.0.1:{port}/index.html"))

    def _on_download_requested(self, download: QWebEngineDownloadRequest):
        suggested = download.downloadFileName() or "edited_clip.mp4"
        save_path, _ = QFileDialog.getSaveFileName(
            self, "파일 저장", suggested, "All Files (*)"
        )
        if not save_path:
            download.cancel()
            return
        p = Path(save_path)
        download.setDownloadDirectory(str(p.parent))
        download.setDownloadFileName(p.name)
        download.accept()


def main():
    web_dir = get_web_dir()
    httpd, port = start_local_server(web_dir)

    app = QApplication(sys.argv)
    icon_path = get_resources_path("icons", "title_icon.ico")
    if os.path.exists(icon_path):
        app.setWindowIcon(QIcon(icon_path))

    win = ClipCutterWindow(port)
    win.show()
    exit_code = app.exec()
    httpd.shutdown()
    sys.exit(exit_code)


if __name__ == "__main__":
    main()
