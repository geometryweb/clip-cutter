import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from PySide6.QtCore import (
    QEasingCurve,
    QPoint,
    QPropertyAnimation,
    QRect,
    QThread,
    QTimer,
    QUrl,
    Qt,
    Signal,
)
from PySide6.QtGui import QColor, QCursor, QIcon, QPainter, QPen, QPixmap
from PySide6.QtMultimedia import QAudioOutput, QMediaPlayer
from PySide6.QtMultimediaWidgets import QVideoWidget
from PySide6.QtWidgets import (
    QApplication,
    QCheckBox,
    QComboBox,
    QDialog,
    QFileDialog,
    QFrame,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QMainWindow,
    QMenu,
    QMessageBox,
    QProgressBar,
    QPushButton,
    QSlider,
    QTextBrowser,
    QVBoxLayout,
    QWidget,
)

APP_NAME = "ClipCutter"
APP_TITLE = "Clip Cutter & Cropper"
APP_VERSION = "1.0.0"

THEMES = {
    "blue": {"label": "파랑", "btn": "#2563eb", "btn_dark": "#1d4ed8", "accent": "#bfdbfe"},
    "teal": {"label": "청록", "btn": "#0d9488", "btn_dark": "#0f766e", "accent": "#99f6e4"},
    "purple": {"label": "보라", "btn": "#7c3aed", "btn_dark": "#6d28d9", "accent": "#ddd6fe"},
    "pink": {"label": "핑크", "btn": "#ec4899", "btn_dark": "#db2777", "accent": "#fbcfe8"},
}

GIF_QUALITY_MAP = {
    "최상 (15 FPS / 256색)": (15, 256),
    "우수 (12 FPS / 128색)": (12, 128),
    "중간 (8 FPS / 64색)": (8, 64),
}


def get_resources_path(*parts: str) -> str:
    if getattr(sys, "frozen", False):
        base = Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
    else:
        base = Path(__file__).resolve().parent
    return str(base.joinpath("resources", *parts))


def get_config_path() -> Path:
    if os.name == "nt":
        root = Path(os.environ.get("APPDATA", Path.home())) / APP_NAME / "config"
    else:
        root = Path.home() / ".config" / APP_NAME / "config"
    root.mkdir(parents=True, exist_ok=True)
    return root / "settings.json"


def load_settings() -> dict:
    defaults = {"theme_mode": "light", "default_color": "blue", "default_over": False}
    p = get_config_path()
    if p.exists():
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                defaults.update(data)
        except Exception:
            pass
    return defaults


def save_settings(data: dict) -> None:
    try:
        get_config_path().write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass


def build_qss(theme_mode: str, color_key: str) -> str:
    pal = THEMES.get(color_key, THEMES["blue"])
    btn = pal["btn"]
    btn_dark = pal["btn_dark"]

    if theme_mode == "dark":
        surface_bg = "#1E1E1E"
        card_bg = "#252526"
        panel_bg = "#2D2D30"
        input_bg = "#1A1A1A"
        text_primary = "#E4E4E4"
        text_secondary = "#A0A0A0"
        box_border = "#3E3E42"
    else:
        surface_bg = "#F8FAFC"
        card_bg = "#FFFFFF"
        panel_bg = "#FFFFFF"
        input_bg = "#FFFFFF"
        text_primary = "#1E293B"
        text_secondary = "#475569"
        box_border = "#CBD5E1"

    return f"""
    QWidget {{
        background-color: {surface_bg};
        color: {text_primary};
        font-family: "Malgun Gothic", "Pretendard", sans-serif;
        font-size: 14px;
    }}
    QFrame#headerCard, QFrame#contentCard, QFrame#groupBox {{
        background-color: {card_bg};
        border: 1px solid {box_border};
        border-radius: 10px;
    }}
    QFrame#slideMenu {{
        background-color: {panel_bg};
        border: 1px solid {btn};
        border-radius: 8px;
    }}
    QLabel#appTitle {{
        font-size: 20px;
        font-weight: bold;
        background: transparent;
    }}
    QLabel#sectionTitle {{
        font-size: 14px;
        font-weight: bold;
        color: {btn};
        background: transparent;
    }}
    QLabel#mutedText {{
        color: {text_secondary};
        background: transparent;
    }}
    QLineEdit, QComboBox {{
        background-color: {input_bg};
        border: 1px solid {btn};
        border-radius: 6px;
        padding: 4px 8px;
        min-height: 28px;
    }}
    QPushButton {{
        border-radius: 6px;
        padding: 6px 12px;
        font-weight: 600;
        min-height: 30px;
    }}
    QPushButton#primaryBtn {{
        background-color: {btn};
        color: #FFFFFF;
        border: 1px solid {btn};
    }}
    QPushButton#primaryBtn:hover {{
        background-color: {btn_dark};
    }}
    QPushButton#primaryBtn:disabled {{
        background-color: #94A3B8;
        border-color: #94A3B8;
    }}
    QPushButton#secondaryBtn, QPushButton#menuBtn {{
        background-color: {card_bg};
        color: {btn};
        border: 1px solid {btn};
    }}
    QPushButton#secondaryBtn:hover, QPushButton#menuBtn:hover {{
        background-color: {panel_bg};
    }}
    QProgressBar {{
        border: 1px solid {btn};
        border-radius: 6px;
        text-align: center;
        height: 16px;
        background-color: {input_bg};
    }}
    QProgressBar::chunk {{
        background-color: {btn};
        border-radius: 5px;
    }}
    QCheckBox {{
        spacing: 8px;
        background: transparent;
    }}
    QCheckBox::indicator {{
        width: 16px;
        height: 16px;
        border: 1px solid #94A3B8;
        border-radius: 3px;
        background: transparent;
    }}
    QCheckBox::indicator:checked {{
        border: 2px solid {btn};
        background-color: {btn};
    }}
    """


def format_time(sec: float) -> str:
    sec = max(0, int(sec))
    return f"{sec // 60}:{sec % 60:02d}"


def compute_keep_ranges(duration: float, deletes: list[tuple[float, float]]) -> list[tuple[float, float]]:
    if not deletes:
        return [(0.0, duration)]
    sorted_d = sorted(deletes, key=lambda x: x[0])
    merged = [list(sorted_d[0])]
    for s, e in sorted_d[1:]:
        if s <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], e)
        else:
            merged.append([s, e])
    keeps = []
    cur = 0.0
    for s, e in merged:
        if s > cur:
            keeps.append((cur, s))
        cur = max(cur, e)
    if cur < duration:
        keeps.append((cur, duration))
    return keeps


class FilmstripWidget(QWidget):
    seek_requested = Signal(float)
    cut_left_requested = Signal(float)
    cut_right_requested = Signal(float)
    undo_requested = Signal()
    redo_requested = Signal()
    reset_requested = Signal()

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setMinimumHeight(58)
        self.setMaximumHeight(58)
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.duration = 0.0
        self.current_time = 0.0
        self.delete_ranges: list[tuple[float, float]] = []
        self.thumbs: list[QPixmap] = []

    def set_data(self, duration: float, thumbs: list[QPixmap]):
        self.duration = duration
        self.thumbs = thumbs
        self.update()

    def set_delete_ranges(self, ranges: list[tuple[float, float]]):
        self.delete_ranges = ranges
        self.update()

    def set_current_time(self, t: float):
        self.current_time = t
        self.update()

    def paintEvent(self, event):
        p = QPainter(self)
        w, h = self.width(), self.height()
        p.fillRect(0, 0, w, h, QColor("#020617"))

        if self.thumbs:
            tw = w / len(self.thumbs)
            for i, pix in enumerate(self.thumbs):
                p.drawPixmap(QRect(int(i * tw), 0, int(tw) + 1, h), pix)

        if self.duration > 0:
            for s, e in self.delete_ranges:
                x1 = int((s / self.duration) * w)
                x2 = int((e / self.duration) * w)
                if x2 > x1:
                    p.fillRect(x1, 0, x2 - x1, h, QColor(220, 38, 38, 130))
                    p.setPen(QPen(QColor("#f87171"), 2))
                    p.drawLine(x1, 0, x1, h)
                    p.drawLine(x2, 0, x2, h)

            px = int((self.current_time / self.duration) * w)
            p.setPen(QPen(QColor("#38bdf8"), 2))
            p.drawLine(px, 0, px, h)

        p.setPen(QPen(QColor("#334155"), 1))
        p.drawRect(0, 0, w - 1, h - 1)

    def mouseReleaseEvent(self, event):
        if self.duration <= 0 or self.width() <= 0:
            return
        ratio = max(0.0, min(1.0, event.position().x() / self.width()))
        t = ratio * self.duration
        self.current_time = t
        self.seek_requested.emit(t)
        self.update()

        menu = QMenu(self)
        act_left = menu.addAction("왼쪽 자르기")
        act_right = menu.addAction("오른쪽 자르기")
        act_undo = menu.addAction("이전으로 되돌리기 (Ctrl+Z)")
        act_redo = menu.addAction("다시 적용 (Ctrl+Y)")
        act_reset = menu.addAction("처음으로")
        menu.addAction("취소")

        chosen = menu.exec(self.mapToGlobal(event.position().toPoint()))
        if chosen == act_left:
            self.cut_left_requested.emit(t)
        elif chosen == act_right:
            self.cut_right_requested.emit(t)
        elif chosen == act_undo:
            self.undo_requested.emit()
        elif chosen == act_redo:
            self.redo_requested.emit()
        elif chosen == act_reset:
            self.reset_requested.emit()


class ThumbWorker(QThread):
    done = Signal(list)

    def __init__(self, video_path: str, duration: float, count: int = 12):
        super().__init__()
        self.video_path = video_path
        self.duration = duration
        self.count = count

    def run(self):
        ffmpeg_bin = shutil.which("ffmpeg")
        if not ffmpeg_bin or self.duration <= 0:
            self.done.emit([])
            return
        pixmaps = []
        tmp_dir = tempfile.mkdtemp(prefix="clipcutter_")
        creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
        try:
            for i in range(self.count):
                t = (self.duration * (i + 0.5)) / self.count
                out_jpg = os.path.join(tmp_dir, f"t_{i:02d}.jpg")
                subprocess.run(
                    [ffmpeg_bin, "-y", "-ss", f"{t:.2f}", "-i", self.video_path, "-vframes", "1", "-vf", "scale=-1:58", out_jpg],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    creationflags=creationflags,
                )
                if os.path.exists(out_jpg):
                    pixmaps.append(QPixmap(out_jpg))
        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)
        self.done.emit(pixmaps)


class FfmpegWorker(QThread):
    finished_ok = Signal(str)
    failed = Signal(str)

    def __init__(self, args: list[str], output_path: str):
        super().__init__()
        self.args = args
        self.output_path = output_path

    def run(self):
        try:
            creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
            proc = subprocess.run(
                self.args,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                creationflags=creationflags,
            )
            if proc.returncode != 0:
                self.failed.emit(proc.stderr[-600:] if proc.stderr else "FFmpeg 실행 오류")
                return
            self.finished_ok.emit(self.output_path)
        except Exception as e:
            self.failed.emit(str(e))


class InfoDialog(QDialog):
    def __init__(self, parent, title: str, html_body: str, width: int = 520, height: int = 380):
        super().__init__(parent)
        self.setWindowTitle(title)
        self.resize(width, height)
        layout = QVBoxLayout(self)
        browser = QTextBrowser()
        browser.setOpenExternalLinks(True)
        browser.setHtml(html_body)
        layout.addWidget(browser)
        row = QHBoxLayout()
        row.addStretch()
        btn = QPushButton("확인")
        btn.setObjectName("primaryBtn")
        btn.setFixedWidth(100)
        btn.clicked.connect(self.accept)
        row.addWidget(btn)
        row.addStretch()
        layout.addLayout(row)


class DonateDialog(QDialog):
    def __init__(self, parent):
        super().__init__(parent)
        self.setWindowTitle("개발자에게 커피 사주기")
        self.setFixedSize(360, 390)
        layout = QVBoxLayout(self)
        layout.setAlignment(Qt.AlignmentFlag.AlignCenter)
        cheer = QLabel("도구가 유용하셨다면 따뜻한 커피 한 잔으로 응원해 주세요^^")
        cheer.setWordWrap(True)
        cheer.setAlignment(Qt.AlignmentFlag.AlignCenter)
        layout.addWidget(cheer)

        qr_box = QFrame()
        qr_box.setStyleSheet("background-color: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px;")
        qr_box.setFixedSize(210, 210)
        qr_layout = QVBoxLayout(qr_box)
        qr_lbl = QLabel()
        qr_lbl.setAlignment(Qt.AlignmentFlag.AlignCenter)
        qr_path = get_resources_path("images", "kakaopay_qr.png")
        if os.path.exists(qr_path):
            qr_lbl.setPixmap(QPixmap(qr_path).scaled(180, 180, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation))
        else:
            qr_lbl.setText("QR 이미지 없음")
        qr_layout.addWidget(qr_lbl)
        layout.addWidget(qr_box, alignment=Qt.AlignmentFlag.AlignCenter)

        desc = QLabel("스마트폰 카메라로 QR코드를 스캔해 주세요.")
        desc.setAlignment(Qt.AlignmentFlag.AlignCenter)
        layout.addWidget(desc)

        row = QHBoxLayout()
        row.addStretch()
        btn = QPushButton("닫기")
        btn.setObjectName("primaryBtn")
        btn.setFixedWidth(100)
        btn.clicked.connect(self.accept)
        row.addWidget(btn)
        row.addStretch()
        layout.addLayout(row)


class SlideMenu(QFrame):
    theme_mode_changed = Signal(str)
    theme_color_changed = Signal(str)
    always_on_top_changed = Signal(bool)
    open_modal_requested = Signal(str)

    def __init__(self, parent, anchor_widget: QWidget, settings: dict):
        super().__init__(parent, Qt.WindowType.Tool | Qt.WindowType.FramelessWindowHint)
        self.setObjectName("slideMenu")
        self.setAttribute(Qt.WidgetAttribute.WA_ShowWithoutActivating, True)
        self._anchor = anchor_widget
        self._is_open = False
        self._menu_width = 250
        self._menu_height = 370
        self.hide()

        layout = QVBoxLayout(self)
        layout.setContentsMargins(12, 12, 12, 12)
        layout.setSpacing(8)

        row_mode = QHBoxLayout()
        row_mode.addWidget(QLabel("화면 모드"))
        self.mode_combo = QComboBox()
        self.mode_combo.addItem("라이트", "light")
        self.mode_combo.addItem("다크", "dark")
        self.mode_combo.setCurrentIndex(max(0, self.mode_combo.findData(settings.get("theme_mode", "light"))))
        self.mode_combo.currentIndexChanged.connect(lambda: self.theme_mode_changed.emit(self.mode_combo.currentData()))
        row_mode.addWidget(self.mode_combo)
        layout.addLayout(row_mode)

        row_color = QHBoxLayout()
        row_color.addWidget(QLabel("테마 색상"))
        self.color_combo = QComboBox()
        for k, info in THEMES.items():
            self.color_combo.addItem(info["label"], k)
        self.color_combo.setCurrentIndex(max(0, self.color_combo.findData(settings.get("default_color", "blue"))))
        self.color_combo.currentIndexChanged.connect(lambda: self.theme_color_changed.emit(self.color_combo.currentData()))
        row_color.addWidget(self.color_combo)
        layout.addLayout(row_color)

        self.chk_top = QCheckBox("항상 위 (Always on Top)")
        self.chk_top.setChecked(bool(settings.get("default_over", False)))
        self.chk_top.toggled.connect(self.always_on_top_changed.emit)
        layout.addWidget(self.chk_top)

        for label, key in [
            ("이용 약관", "terms"),
            ("개인정보 보호", "privacy"),
            ("오픈소스 라이선스", "license"),
            ("사용 방법 / 개발자 정보", "help"),
            ("개발자 후원", "donate"),
        ]:
            btn = QPushButton(label)
            btn.setObjectName("menuBtn")
            btn.clicked.connect(lambda checked=False, k=key: self.open_modal_requested.emit(k))
            layout.addWidget(btn)

        self._anim = QPropertyAnimation(self, b"geometry")
        self._anim.setDuration(240)
        self._anim.setEasingCurve(QEasingCurve.Type.InOutQuad)

        self._cursor_timer = QTimer(self)
        self._cursor_timer.setInterval(80)
        self._cursor_timer.timeout.connect(self._check_cursor_outside)

    def toggle(self):
        self.close_menu() if self._is_open else self.open_menu()

    def open_menu(self):
        anchor_global = self._anchor.mapToGlobal(self._anchor.rect().bottomRight())
        x = anchor_global.x() - self._menu_width
        y = anchor_global.y() + 4
        self.setGeometry(x, y, self._menu_width, 0)
        self.show()
        self.raise_()
        self._anim.stop()
        self._anim.setStartValue(QRect(x, y, self._menu_width, 0))
        self._anim.setEndValue(QRect(x, y, self._menu_width, self._menu_height))
        self._anim.start()
        self._is_open = True
        self._cursor_timer.start()

    def close_menu(self):
        if not self._is_open:
            return
        self._is_open = False
        self._cursor_timer.stop()
        r = self.geometry()
        self._anim.stop()
        self._anim.setStartValue(r)
        self._anim.setEndValue(QRect(r.x(), r.y(), r.width(), 0))
        self._anim.start()
        QTimer.singleShot(250, lambda: self.hide() if not self._is_open else None)

    def _check_cursor_outside(self):
        if not self._is_open or self._anim.state() == QPropertyAnimation.State.Running:
            return
        pos = QCursor.pos()
        menu_rect = QRect(self.mapToGlobal(QPoint(0, 0)), self.size()).adjusted(-4, -8, 4, 4)
        anchor_rect = QRect(self._anchor.mapToGlobal(QPoint(0, 0)), self._anchor.size()).adjusted(-4, -4, 4, 8)
        if not menu_rect.contains(pos) and not anchor_rect.contains(pos):
            self.close_menu()


class ClipCutterWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.settings = load_settings()
        self.selected_file = ""
        self.duration_sec = 0.0
        self.delete_ranges: list[tuple[float, float]] = []
        self.undo_stack: list[list[tuple[float, float]]] = []
        self.redo_stack: list[list[tuple[float, float]]] = []
        self.worker: FfmpegWorker | None = None
        self.thumb_worker: ThumbWorker | None = None
        self.start_time = 0.0
        self.active_mode = "video"

        self.setWindowTitle(APP_TITLE)
        self.resize(960, 760)
        self.setAcceptDrops(True)
        icon_path = get_resources_path("icons", "title_icon.ico")
        if os.path.exists(icon_path):
            self.setWindowIcon(QIcon(icon_path))

        self.player = QMediaPlayer(self)
        self.audio_output = QAudioOutput(self)
        self.player.setAudioOutput(self.audio_output)
        self.player.positionChanged.connect(self._on_position_changed)
        self.player.durationChanged.connect(self._on_duration_changed)

        self.elapsed_timer = QTimer(self)
        self.elapsed_timer.setInterval(500)
        self.elapsed_timer.timeout.connect(self._update_elapsed)

        self._build_ui()
        self._apply_theme()
        if self.settings.get("default_over"):
            self._set_always_on_top(True)

    def _build_ui(self):
        central = QWidget()
        self.setCentralWidget(central)
        root = QVBoxLayout(central)
        root.setContentsMargins(14, 14, 14, 14)
        root.setSpacing(10)

        # 상단 제목 카드
        header = QFrame()
        header.setObjectName("headerCard")
        hl = QHBoxLayout(header)
        hl.setContentsMargins(16, 12, 16, 12)
        tc = QVBoxLayout()
        t_lbl = QLabel(APP_TITLE)
        t_lbl.setObjectName("appTitle")
        s_lbl = QLabel("PySide6 + 로컬 FFmpeg 기반 고속 무손실 동영상 자르기 및 GIF 변환기")
        s_lbl.setObjectName("mutedText")
        tc.addWidget(t_lbl)
        tc.addWidget(s_lbl)
        hl.addLayout(tc, 1)
        self.btn_settings = QPushButton("설정")
        self.btn_settings.setObjectName("secondaryBtn")
        self.btn_settings.setFixedWidth(96)
        hl.addWidget(self.btn_settings)
        root.addWidget(header)

        # 하단 메인 카드
        content = QFrame()
        content.setObjectName("contentCard")
        cl = QVBoxLayout(content)
        cl.setContentsMargins(14, 14, 14, 14)
        cl.setSpacing(10)

        # 1. 동영상 불러오기
        file_box = QFrame()
        file_box.setObjectName("groupBox")
        fl = QHBoxLayout(file_box)
        fl.setContentsMargins(12, 10, 12, 10)
        self.file_edit = QLineEdit()
        self.file_edit.setReadOnly(True)
        self.file_edit.setPlaceholderText("동영상 파일을 선택하거나 여기에 드래그하세요 (MP4, WebM, MOV, AVI, MKV)")
        btn_browse = QPushButton("파일 선택")
        btn_browse.setObjectName("primaryBtn")
        btn_browse.setFixedWidth(104)
        btn_browse.clicked.connect(self._browse_file)
        fl.addWidget(QLabel("1."))
        fl.addWidget(self.file_edit, 1)
        fl.addWidget(btn_browse)
        cl.addWidget(file_box)

        # 2. 영상 미리보기 + 컨트롤바 + 필름 스트립
        prev_box = QFrame()
        prev_box.setObjectName("groupBox")
        pl = QVBoxLayout(prev_box)
        pl.setContentsMargins(12, 10, 12, 10)
        p_title = QLabel("2. 화면 미리보기 및 필름 스트립 (필름 클릭 후 메뉴에서 왼쪽/오른쪽 자르기)")
        p_title.setObjectName("sectionTitle")
        pl.addWidget(p_title)

        self.video_widget = QVideoWidget()
        self.video_widget.setMinimumHeight(300)
        self.video_widget.setStyleSheet("background-color: #020617; border-radius: 6px;")
        self.player.setVideoOutput(self.video_widget)
        pl.addWidget(self.video_widget, 1)

        ctrl_row = QHBoxLayout()
        self.btn_play = QPushButton("재생")
        self.btn_play.setObjectName("secondaryBtn")
        self.btn_play.setFixedWidth(74)
        self.btn_play.clicked.connect(self._toggle_play)
        self.seek_slider = QSlider(Qt.Orientation.Horizontal)
        self.seek_slider.setRange(0, 0)
        self.seek_slider.sliderMoved.connect(lambda ms: self.player.setPosition(ms))
        self.time_lbl = QLabel("0:00 / 0:00")
        self.btn_mute = QPushButton("음소거")
        self.btn_mute.setObjectName("secondaryBtn")
        self.btn_mute.setFixedWidth(74)
        self.btn_mute.clicked.connect(self._toggle_mute)
        ctrl_row.addWidget(self.btn_play)
        ctrl_row.addWidget(self.seek_slider, 1)
        ctrl_row.addWidget(self.time_lbl)
        ctrl_row.addWidget(self.btn_mute)
        pl.addLayout(ctrl_row)

        self.filmstrip = FilmstripWidget()
        self.filmstrip.seek_requested.connect(lambda sec: self.player.setPosition(int(sec * 1000)))
        self.filmstrip.cut_left_requested.connect(self._cut_left)
        self.filmstrip.cut_right_requested.connect(self._cut_right)
        self.filmstrip.undo_requested.connect(self._undo)
        self.filmstrip.redo_requested.connect(self._redo)
        self.filmstrip.reset_requested.connect(self._reset_cuts)
        pl.addWidget(self.filmstrip)
        cl.addWidget(prev_box, 1)

        # 3. 편집 실행 (좌) / 4. GIF 변환 실행 (우)
        cards_row = QHBoxLayout()
        cards_row.setSpacing(10)

        # 3번 카드
        v_card = QFrame()
        v_card.setObjectName("groupBox")
        vl = QVBoxLayout(v_card)
        vl.setContentsMargins(12, 10, 12, 10)
        vt = QLabel("3. 편집 실행")
        vt.setObjectName("sectionTitle")
        vl.addWidget(vt)
        vo_row = QHBoxLayout()
        self.chk_mute = QCheckBox("오디오(소리) 제거")
        vo_row.addWidget(self.chk_mute, 1)
        vo_row.addWidget(QLabel("변환 형식"))
        self.video_fmt_combo = QComboBox()
        self.video_fmt_combo.addItem("원본과 동일", "same")
        self.video_fmt_combo.addItem("MP4 (.mp4)", "mp4")
        self.video_fmt_combo.addItem("WebM (.webm)", "webm")
        self.video_fmt_combo.addItem("MOV (.mov)", "mov")
        self.video_fmt_combo.addItem("AVI (.avi)", "avi")
        vo_row.addWidget(self.video_fmt_combo)
        vl.addLayout(vo_row)
        self.btn_export_video = QPushButton("편집 실행")
        self.btn_export_video.setObjectName("primaryBtn")
        self.btn_export_video.clicked.connect(lambda: self._run_export("video"))
        vl.addWidget(self.btn_export_video)
        vp_row = QHBoxLayout()
        self.video_prog = QProgressBar()
        self.video_elapsed = QLabel("00분 00초")
        vp_row.addWidget(self.video_prog, 1)
        vp_row.addWidget(self.video_elapsed)
        vl.addLayout(vp_row)
        self.video_status = QLabel("대기 중")
        self.video_status.setObjectName("mutedText")
        vl.addWidget(self.video_status)
        cards_row.addWidget(v_card, 1)

        # 4번 카드
        g_card = QFrame()
        g_card.setObjectName("groupBox")
        gl = QVBoxLayout(g_card)
        gl.setContentsMargins(12, 10, 12, 10)
        gt = QLabel("4. GIF 변환 실행")
        gt.setObjectName("sectionTitle")
        gl.addWidget(gt)
        go_row = QHBoxLayout()
        go_row.addWidget(QLabel("GIF 크기"))
        self.gif_scale_combo = QComboBox()
        for label, val in [("원본 크기", 1.0), ("80%", 0.8), ("60%", 0.6), ("50%", 0.5), ("40%", 0.4), ("20%", 0.2)]:
            self.gif_scale_combo.addItem(label, val)
        go_row.addWidget(self.gif_scale_combo)
        go_row.addWidget(QLabel("GIF 품질"))
        self.gif_quality_combo = QComboBox()
        for label in GIF_QUALITY_MAP:
            self.gif_quality_combo.addItem(label)
        self.gif_quality_combo.setCurrentIndex(1)
        go_row.addWidget(self.gif_quality_combo)
        gl.addLayout(go_row)
        self.btn_export_gif = QPushButton("GIF 변환 실행")
        self.btn_export_gif.setObjectName("primaryBtn")
        self.btn_export_gif.clicked.connect(lambda: self._run_export("gif"))
        gl.addWidget(self.btn_export_gif)
        gp_row = QHBoxLayout()
        self.gif_prog = QProgressBar()
        self.gif_elapsed = QLabel("00분 00초")
        gp_row.addWidget(self.gif_prog, 1)
        gp_row.addWidget(self.gif_elapsed)
        gl.addLayout(gp_row)
        self.gif_status = QLabel("대기 중")
        self.gif_status.setObjectName("mutedText")
        gl.addWidget(self.gif_status)
        cards_row.addWidget(g_card, 1)

        cl.addLayout(cards_row)
        root.addWidget(content, 1)

        self.slide_menu = SlideMenu(self, self.btn_settings, self.settings)
        self.btn_settings.clicked.connect(self.slide_menu.toggle)
        self.slide_menu.theme_mode_changed.connect(self._on_mode_changed)
        self.slide_menu.theme_color_changed.connect(self._on_color_changed)
        self.slide_menu.always_on_top_changed.connect(self._set_always_on_top)
        self.slide_menu.open_modal_requested.connect(self._open_modal)

    def _load_video_file(self, path: str):
        if not path or not os.path.isfile(path):
            return
        self.selected_file = path
        self.file_edit.setText(path)
        self.delete_ranges = []
        self.undo_stack = []
        self.redo_stack = []
        self.filmstrip.set_delete_ranges([])
        self.player.setSource(QUrl.fromLocalFile(path))
        self.player.pause()
        self.btn_play.setText("재생")

    def _browse_file(self):
        path, _ = QFileDialog.getOpenFileName(
            self, "동영상 선택", "", "Video Files (*.mp4 *.webm *.mov *.avi *.mkv *.wmv *.flv *.m4v);;All Files (*)"
        )
        if path:
            self._load_video_file(path)

    def dragEnterEvent(self, event):
        if event.mimeData().hasUrls():
            for url in event.mimeData().urls():
                if url.isLocalFile() and Path(url.toLocalFile()).suffix.lower() in (
                    ".mp4", ".webm", ".mov", ".avi", ".mkv", ".wmv", ".flv", ".m4v"
                ):
                    event.acceptProposedAction()
                    return
        event.ignore()

    def dropEvent(self, event):
        for url in event.mimeData().urls():
            if url.isLocalFile():
                local_path = url.toLocalFile()
                if Path(local_path).suffix.lower() in (
                    ".mp4", ".webm", ".mov", ".avi", ".mkv", ".wmv", ".flv", ".m4v"
                ):
                    self._load_video_file(local_path)
                    event.acceptProposedAction()
                    return

    def keyPressEvent(self, event):
        if event.modifiers() & Qt.KeyboardModifier.ControlModifier:
            if event.key() == Qt.Key.Key_Z:
                self._undo()
                return
            if event.key() == Qt.Key.Key_Y:
                self._redo()
                return
        super().keyPressEvent(event)

    def _toggle_play(self):
        if self.player.playbackState() == QMediaPlayer.PlaybackState.PlayingState:
            self.player.pause()
            self.btn_play.setText("재생")
        else:
            self.player.play()
            self.btn_play.setText("일시정지")

    def _toggle_mute(self):
        muted = not self.audio_output.isMuted()
        self.audio_output.setMuted(muted)
        self.btn_mute.setText("음소거됨" if muted else "음소거")

    def _on_duration_changed(self, ms: int):
        self.duration_sec = max(0.0, ms / 1000.0)
        self.seek_slider.setRange(0, ms)
        self.time_lbl.setText(f"{format_time(0)} / {format_time(self.duration_sec)}")
        if self.selected_file and self.duration_sec > 0:
            self.thumb_worker = ThumbWorker(self.selected_file, self.duration_sec)
            self.thumb_worker.done.connect(lambda pixs: self.filmstrip.set_data(self.duration_sec, pixs))
            self.thumb_worker.start()

    def _on_position_changed(self, ms: int):
        t = ms / 1000.0
        if self.player.playbackState() == QMediaPlayer.PlaybackState.PlayingState and self.delete_ranges:
            for s, e in self.delete_ranges:
                if s <= t < e:
                    if e >= self.duration_sec - 0.05:
                        self.player.pause()
                        self.btn_play.setText("재생")
                        self.player.setPosition(int(s * 1000))
                    else:
                        self.player.setPosition(int(e * 1000))
                    return
        self.seek_slider.blockSignals(True)
        self.seek_slider.setValue(ms)
        self.seek_slider.blockSignals(False)
        self.time_lbl.setText(f"{format_time(t)} / {format_time(self.duration_sec)}")
        self.filmstrip.set_current_time(t)

    def _save_history(self):
        self.undo_stack.append(list(self.delete_ranges))
        self.redo_stack.clear()

    def _cut_left(self, t: float):
        if t <= 0:
            return
        self._save_history()
        self.delete_ranges.append((0.0, t))
        self.filmstrip.set_delete_ranges(self.delete_ranges)
        self.player.setPosition(int(min(self.duration_sec, t) * 1000))

    def _cut_right(self, t: float):
        if t >= self.duration_sec:
            return
        self._save_history()
        self.delete_ranges.append((t, self.duration_sec))
        self.filmstrip.set_delete_ranges(self.delete_ranges)

    def _undo(self):
        if not self.undo_stack:
            return
        self.redo_stack.append(list(self.delete_ranges))
        self.delete_ranges = self.undo_stack.pop()
        self.filmstrip.set_delete_ranges(self.delete_ranges)

    def _redo(self):
        if not self.redo_stack:
            return
        self.undo_stack.append(list(self.delete_ranges))
        self.delete_ranges = self.redo_stack.pop()
        self.filmstrip.set_delete_ranges(self.delete_ranges)

    def _reset_cuts(self):
        if not self.delete_ranges:
            return
        self._save_history()
        self.delete_ranges = []
        self.filmstrip.set_delete_ranges([])
        self.player.setPosition(0)

    def _update_elapsed(self):
        total = int(max(0, time.time() - self.start_time))
        text = f"{total // 60:02d}분 {total % 60:02d}초"
        if self.active_mode == "gif":
            self.gif_elapsed.setText(text)
        else:
            self.video_elapsed.setText(text)

    def _run_export(self, mode: str):
        if not self.selected_file or not os.path.exists(self.selected_file):
            QMessageBox.warning(self, "안내", "먼저 동영상 파일을 선택해 주세요.")
            return
        ffmpeg_bin = shutil.which("ffmpeg")
        if not ffmpeg_bin:
            QMessageBox.critical(self, "FFmpeg 없음", "시스템 PATH에서 ffmpeg 실행 파일을 찾을 수 없습니다.")
            return

        keep_ranges = compute_keep_ranges(self.duration_sec, self.delete_ranges)
        if not keep_ranges:
            QMessageBox.warning(self, "안내", "영상 전체가 삭제되어 남는 구간이 없습니다.")
            return

        src = Path(self.selected_file)
        self.active_mode = mode

        if mode == "gif":
            out_path, _ = QFileDialog.getSaveFileName(self, "GIF 저장", str(src.with_name(f"edited_{src.stem}.gif")), "GIF (*.gif)")
            if not out_path:
                return
            fps, colors = GIF_QUALITY_MAP.get(self.gif_quality_combo.currentText(), (12, 128))
            scale = float(self.gif_scale_combo.currentData() or 1.0)
            parts = []
            concats = []
            for i, (s, e) in enumerate(keep_ranges):
                parts.append(f"[0:v]trim=start={s:.3f}:end={e:.3f},setpts=PTS-STARTPTS[v{i}]")
                concats.append(f"[v{i}]")
            parts.append(f"{''.join(concats)}concat=n={len(keep_ranges)}:v=1:a=0[outv]")
            parts.append(f"[outv]fps={fps},scale=trunc(iw*{scale}/2)*2:trunc(ih*{scale}/2)*2,split[s0][s1]")
            parts.append(f"[s0]palettegen=max_colors={colors}:stats_mode=full[p]")
            parts.append("[s1][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle[gifout]")
            args = [ffmpeg_bin, "-y", "-i", str(src), "-filter_complex", ";".join(parts), "-map", "[gifout]", "-loop", "0", out_path]
        else:
            fmt = self.video_fmt_combo.currentData()
            if fmt == "same":
                fmt = src.suffix.lstrip(".").lower() or "mp4"
            out_path, _ = QFileDialog.getSaveFileName(
                self, "영상 저장", str(src.with_name(f"edited_{src.stem}.{fmt}")), f"{fmt.upper()} (*.{fmt})"
            )
            if not out_path:
                return
            mute = self.chk_mute.isChecked()
            if len(keep_ranges) == 1:
                s, e = keep_ranges[0]
                dur = max(0.05, e - s)
                args = [ffmpeg_bin, "-y", "-i", str(src), "-ss", f"{s:.3f}", "-t", f"{dur:.3f}"]
                if mute:
                    args.append("-an")
                if fmt == "webm":
                    args += ["-c:v", "libvpx", "-b:v", "1M", "-cpu-used", "4"]
                else:
                    args += ["-c:v", "libx264", "-preset", "ultrafast"]
                    if fmt == "mp4":
                        args += ["-movflags", "+faststart"]
                args.append(out_path)
            else:
                parts = []
                concats = []
                for i, (s, e) in enumerate(keep_ranges):
                    parts.append(f"[0:v]trim=start={s:.3f}:end={e:.3f},setpts=PTS-STARTPTS[v{i}]")
                    concats.append(f"[v{i}]")
                parts.append(f"{''.join(concats)}concat=n={len(keep_ranges)}:v=1:a=0[outv]")
                args = [ffmpeg_bin, "-y", "-i", str(src), "-filter_complex", ";".join(parts), "-map", "[outv]"]
                if fmt == "webm":
                    args += ["-c:v", "libvpx", "-b:v", "1M", "-cpu-used", "4"]
                else:
                    args += ["-c:v", "libx264", "-preset", "ultrafast"]
                args.append(out_path)

        self.btn_export_video.setEnabled(False)
        self.btn_export_gif.setEnabled(False)
        prog = self.gif_prog if mode == "gif" else self.video_prog
        lbl = self.gif_status if mode == "gif" else self.video_status
        prog.setRange(0, 0)
        lbl.setText("변환 진행 중...")
        self.start_time = time.time()
        self.elapsed_timer.start()

        self.worker = FfmpegWorker(args, out_path)
        self.worker.finished_ok.connect(self._on_export_done)
        self.worker.failed.connect(self._on_export_failed)
        self.worker.start()

    def _on_export_done(self, out_path: str):
        self.elapsed_timer.stop()
        self._update_elapsed()
        self.btn_export_video.setEnabled(True)
        self.btn_export_gif.setEnabled(True)
        prog = self.gif_prog if self.active_mode == "gif" else self.video_prog
        lbl = self.gif_status if self.active_mode == "gif" else self.video_status
        prog.setRange(0, 100)
        prog.setValue(100)
        lbl.setText(f"완료: {out_path}")
        QMessageBox.information(self, "완료", f"파일이 저장되었습니다.\n{out_path}")

    def _on_export_failed(self, err: str):
        self.elapsed_timer.stop()
        self.btn_export_video.setEnabled(True)
        self.btn_export_gif.setEnabled(True)
        prog = self.gif_prog if self.active_mode == "gif" else self.video_prog
        lbl = self.gif_status if self.active_mode == "gif" else self.video_status
        prog.setRange(0, 100)
        prog.setValue(0)
        lbl.setText("오류 발생")
        QMessageBox.critical(self, "오류", f"변환에 실패했습니다.\n\n{err}")

    def _on_mode_changed(self, mode: str):
        self.settings["theme_mode"] = mode
        save_settings(self.settings)
        self._apply_theme()

    def _on_color_changed(self, color: str):
        self.settings["default_color"] = color
        save_settings(self.settings)
        self._apply_theme()

    def _apply_theme(self):
        qss = build_qss(self.settings.get("theme_mode", "light"), self.settings.get("default_color", "blue"))
        app = QApplication.instance()
        if app:
            app.setStyleSheet(qss)
        self.setStyleSheet(qss)
        for w in self.findChildren(QWidget):
            w.style().unpolish(w)
            w.style().polish(w)
        self.update()

    def _set_always_on_top(self, enabled: bool):
        self.settings["default_over"] = enabled
        save_settings(self.settings)
        self.setWindowFlag(Qt.WindowType.WindowStaysOnTopHint, enabled)
        self.show()

    def _open_modal(self, key: str):
        self.slide_menu.close_menu()
        if key == "donate":
            DonateDialog(self).exec()
        elif key == "terms":
            InfoDialog(
                self,
                "이용 약관",
                "<p><b>제1조 (저작권 및 소유권)</b><br>본 소프트웨어의 저작권은 원저작자(Kim Jeongman)에게 귀속됩니다.</p>"
                "<p><b>제2조 (이용 조건)</b><br>본 도구를 이용해 생성한 결과물의 상업적/비상업적 이용은 제한하지 않습니다.</p>"
                "<p><b>제3조 (책임의 한계)</b><br>본 소프트웨어는 있는 그대로(AS IS) 제공됩니다.</p>",
            ).exec()
        elif key == "privacy":
            InfoDialog(
                self,
                "개인정보 보호",
                "<p>본 프로그램은 사용자의 동영상 파일을 외부 서버로 전송하거나 저장하지 않습니다.</p>"
                "<p>모든 작업은 사용자의 PC 내부에서만 처리됩니다.</p>",
            ).exec()
        elif key == "license":
            InfoDialog(
                self,
                "오픈소스 라이선스",
                "<p>- <b>PySide6 / shiboken6</b>: LGPL-3.0</p>"
                "<p>- <b>Pillow</b>: HPND</p>"
                "<p>- <b>FFmpeg</b>: GPL v2+ / LGPL v2.1+ (ffmpeg.org)</p>",
            ).exec()
        elif key == "help":
            InfoDialog(
                self,
                "사용 방법 / 개발자 정보",
                f"<p><b>{APP_TITLE} (v{APP_VERSION})</b></p>"
                "<p>1. 동영상 파일을 선택합니다.<br>"
                "2. 필름 스트립을 클릭해 [왼쪽 자르기], [오른쪽 자르기], [이전으로 되돌리기], [다시 적용]을 사용합니다.<br>"
                "3. [3. 편집 실행] 또는 [4. GIF 변환 실행]으로 저장합니다.</p>"
                "<hr>"
                "<p>개발자: Kim Jeongman<br>"
                "네이버 블로그: <a href='https://blog.naver.com/jungman3'>https://blog.naver.com/jungman3</a><br>"
                "티스토리 블로그: <a href='https://pyapp.tistory.com/'>https://pyapp.tistory.com/</a></p>",
            ).exec()

    def closeEvent(self, event):
        save_settings(self.settings)
        super().closeEvent(event)


def main():
    app = QApplication(sys.argv)
    icon_path = get_resources_path("icons", "title_icon.ico")
    if os.path.exists(icon_path):
        app.setWindowIcon(QIcon(icon_path))
    win = ClipCutterWindow()
    win.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
