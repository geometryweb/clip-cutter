import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

from PySide6.QtCore import QCursor, QEasingCurve, QPropertyAnimation, QRect, QThread, QTimer, Qt, Signal
from PySide6.QtGui import QIcon, QPixmap
from PySide6.QtWidgets import (
    QApplication,
    QCheckBox,
    QComboBox,
    QDialog,
    QDoubleSpinBox,
    QFileDialog,
    QFrame,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QMainWindow,
    QMessageBox,
    QProgressBar,
    QPushButton,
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
    defaults = {
        "theme_mode": "light",
        "default_color": "blue",
        "default_over": False,
    }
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
    QLineEdit, QComboBox, QDoubleSpinBox {{
        background-color: {input_bg};
        border: 1px solid {btn};
        border-radius: 6px;
        padding: 4px 8px;
        min-height: 30px;
    }}
    QPushButton {{
        border-radius: 6px;
        padding: 6px 12px;
        font-weight: 600;
        min-height: 32px;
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
        height: 18px;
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


class InfoDialog(QDialog):
    def __init__(self, parent, title: str, html_body: str, width: int = 520, height: int = 400):
        super().__init__(parent)
        self.setWindowTitle(title)
        self.resize(width, height)
        layout = QVBoxLayout(self)

        browser = QTextBrowser()
        browser.setOpenExternalLinks(True)
        browser.setHtml(html_body)
        layout.addWidget(browser)

        btn_row = QHBoxLayout()
        btn_row.addStretch()
        close_btn = QPushButton("확인")
        close_btn.setObjectName("primaryBtn")
        close_btn.setFixedWidth(100)
        close_btn.clicked.connect(self.accept)
        btn_row.addWidget(close_btn)
        btn_row.addStretch()
        layout.addLayout(btn_row)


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
        qr_label = QLabel()
        qr_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        qr_path = get_resources_path("images", "kakaopay_qr.png")
        if os.path.exists(qr_path):
            pix = QPixmap(qr_path).scaled(180, 180, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
            qr_label.setPixmap(pix)
        else:
            qr_label.setText("QR 이미지 없음")
        qr_layout.addWidget(qr_label)
        layout.addWidget(qr_box, alignment=Qt.AlignmentFlag.AlignCenter)

        desc = QLabel("스마트폰 카메라로 QR코드를 스캔해 주세요.")
        desc.setAlignment(Qt.AlignmentFlag.AlignCenter)
        layout.addWidget(desc)

        btn_row = QHBoxLayout()
        btn_row.addStretch()
        close_btn = QPushButton("닫기")
        close_btn.setObjectName("primaryBtn")
        close_btn.setFixedWidth(100)
        close_btn.clicked.connect(self.accept)
        btn_row.addWidget(close_btn)
        btn_row.addStretch()
        layout.addLayout(btn_row)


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
                self.failed.emit(proc.stderr[-500:] if proc.stderr else "FFmpeg 실행 오류")
                return
            self.finished_ok.emit(self.output_path)
        except Exception as e:
            self.failed.emit(str(e))


class SlideMenu(QFrame):
    theme_mode_changed = Signal(str)
    theme_color_changed = Signal(str)
    always_on_top_changed = Signal(bool)
    open_modal_requested = Signal(str)

    def __init__(self, parent, anchor_widget: QWidget, settings: dict):
        super().__init__(parent)
        self.setObjectName("slideMenu")
        self._anchor = anchor_widget
        self._is_open = False
        self._menu_width = 230
        self._menu_height = 290
        self.hide()

        layout = QVBoxLayout(self)
        layout.setContentsMargins(10, 10, 10, 10)
        layout.setSpacing(6)

        row_mode = QHBoxLayout()
        row_mode.addWidget(QLabel("화면 모드"))
        self.mode_combo = QComboBox()
        self.mode_combo.addItem("라이트", "light")
        self.mode_combo.addItem("다크", "dark")
        idx = self.mode_combo.findData(settings.get("theme_mode", "light"))
        self.mode_combo.setCurrentIndex(max(0, idx))
        self.mode_combo.currentIndexChanged.connect(
            lambda: self.theme_mode_changed.emit(self.mode_combo.currentData())
        )
        row_mode.addWidget(self.mode_combo)
        layout.addLayout(row_mode)

        row_color = QHBoxLayout()
        row_color.addWidget(QLabel("테마 색상"))
        self.color_combo = QComboBox()
        for key, info in THEMES.items():
            self.color_combo.addItem(info["label"], key)
        cidx = self.color_combo.findData(settings.get("default_color", "blue"))
        self.color_combo.setCurrentIndex(max(0, cidx))
        self.color_combo.currentIndexChanged.connect(
            lambda: self.theme_color_changed.emit(self.color_combo.currentData())
        )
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
        self._anim.setDuration(260)
        self._anim.setEasingCurve(QEasingCurve.Type.InOutQuad)

        self._cursor_timer = QTimer(self)
        self._cursor_timer.setInterval(80)
        self._cursor_timer.timeout.connect(self._check_cursor_outside)

    def toggle(self):
        if self._is_open:
            self.close_menu()
        else:
            self.open_menu()

    def open_menu(self):
        anchor_pos = self._anchor.mapTo(self.parentWidget(), self._anchor.rect().bottomRight())
        x = max(8, anchor_pos.x() - self._menu_width)
        y = anchor_pos.y() + 4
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
        rect = self.geometry()
        self._anim.stop()
        self._anim.setStartValue(rect)
        self._anim.setEndValue(QRect(rect.x(), rect.y(), rect.width(), 0))
        self._anim.start()
        QTimer.singleShot(270, lambda: self.hide() if not self._is_open else None)

    def _check_cursor_outside(self):
        if not self._is_open or self._anim.state() == QPropertyAnimation.State.Running:
            return
        pos = QCursor.pos()
        menu_rect = QRect(self.mapToGlobal(self.rect().topLeft()), self.size()).adjusted(-4, -8, 4, 4)
        anchor_rect = QRect(
            self._anchor.mapToGlobal(self._anchor.rect().topLeft()),
            self._anchor.size(),
        ).adjusted(-4, -4, 4, 8)
        if not menu_rect.contains(pos) and not anchor_rect.contains(pos):
            self.close_menu()


class ClipCutterWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.settings = load_settings()
        self.selected_file = ""
        self.worker: FfmpegWorker | None = None
        self.start_time = 0.0

        self.setWindowTitle(APP_TITLE)
        self.resize(760, 520)

        icon_path = get_resources_path("icons", "title_icon.ico")
        if os.path.exists(icon_path):
            self.setWindowIcon(QIcon(icon_path))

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
        title_col = QVBoxLayout()
        t_lbl = QLabel(APP_TITLE)
        t_lbl.setObjectName("appTitle")
        s_lbl = QLabel("로컬 FFmpeg 기반 고속 무손실 동영상 자르기 및 GIF 변환기")
        s_lbl.setObjectName("mutedText")
        title_col.addWidget(t_lbl)
        title_col.addWidget(s_lbl)
        hl.addLayout(title_col, 1)

        self.btn_settings = QPushButton("설정")
        self.btn_settings.setObjectName("secondaryBtn")
        self.btn_settings.setFixedWidth(96)
        hl.addWidget(self.btn_settings)
        root.addWidget(header)

        # 하단 항목 카드
        content = QFrame()
        content.setObjectName("contentCard")
        cl = QVBoxLayout(content)
        cl.setContentsMargins(16, 16, 16, 16)
        cl.setSpacing(12)

        # 1. 파일 선택
        file_box = QFrame()
        file_box.setObjectName("groupBox")
        fl = QVBoxLayout(file_box)
        f_title = QLabel("1. 동영상 파일 불러오기")
        f_title.setObjectName("sectionTitle")
        fl.addWidget(f_title)
        f_row = QHBoxLayout()
        self.file_edit = QLineEdit()
        self.file_edit.setReadOnly(True)
        self.file_edit.setPlaceholderText("동영상 파일을 선택하세요 (MP4, WebM, MOV)")
        btn_browse = QPushButton("파일 선택")
        btn_browse.setObjectName("primaryBtn")
        btn_browse.setFixedWidth(110)
        btn_browse.clicked.connect(self._browse_file)
        f_row.addWidget(self.file_edit, 1)
        f_row.addWidget(btn_browse)
        fl.addLayout(f_row)
        cl.addWidget(file_box)

        # 2. 자르기 구간 및 옵션
        opt_box = QFrame()
        opt_box.setObjectName("groupBox")
        ol = QVBoxLayout(opt_box)
        o_title = QLabel("2. 자르기 구간 및 변환 옵션")
        o_title.setObjectName("sectionTitle")
        ol.addWidget(o_title)

        range_row = QHBoxLayout()
        range_row.addWidget(QLabel("시작(초):"))
        self.spin_start = QDoubleSpinBox()
        self.spin_start.setRange(0, 36000)
        self.spin_start.setDecimals(2)
        self.spin_start.setValue(0.0)
        range_row.addWidget(self.spin_start)

        range_row.addWidget(QLabel("종료(초, 0=끝까지):"))
        self.spin_end = QDoubleSpinBox()
        self.spin_end.setRange(0, 36000)
        self.spin_end.setDecimals(2)
        self.spin_end.setValue(0.0)
        range_row.addWidget(self.spin_end)

        self.chk_mute = QCheckBox("오디오 제거")
        range_row.addWidget(self.chk_mute)
        range_row.addStretch()
        ol.addLayout(range_row)

        fmt_row = QHBoxLayout()
        fmt_row.addWidget(QLabel("영상 형식:"))
        self.video_fmt_combo = QComboBox()
        self.video_fmt_combo.addItem("MP4 (.mp4)", "mp4")
        self.video_fmt_combo.addItem("WebM (.webm)", "webm")
        self.video_fmt_combo.addItem("MOV (.mov)", "mov")
        fmt_row.addWidget(self.video_fmt_combo)

        fmt_row.addWidget(QLabel("GIF 크기:"))
        self.gif_scale_combo = QComboBox()
        for label, val in [("원본 크기", 1.0), ("80%", 0.8), ("60%", 0.6), ("50%", 0.5), ("40%", 0.4), ("20%", 0.2)]:
            self.gif_scale_combo.addItem(label, val)
        fmt_row.addWidget(self.gif_scale_combo)

        fmt_row.addWidget(QLabel("GIF 품질:"))
        self.gif_quality_combo = QComboBox()
        for label in GIF_QUALITY_MAP:
            self.gif_quality_combo.addItem(label)
        self.gif_quality_combo.setCurrentIndex(1)
        fmt_row.addWidget(self.gif_quality_combo)
        ol.addLayout(fmt_row)
        cl.addWidget(opt_box)

        # 3. 실행 버튼 및 진행 상태
        act_row = QHBoxLayout()
        self.btn_export_video = QPushButton("무손실 고속 편집 실행")
        self.btn_export_video.setObjectName("primaryBtn")
        self.btn_export_video.setMinimumHeight(40)
        self.btn_export_video.clicked.connect(lambda: self._run_export("video"))

        self.btn_export_gif = QPushButton("GIF 변환 실행")
        self.btn_export_gif.setObjectName("secondaryBtn")
        self.btn_export_gif.setMinimumHeight(40)
        self.btn_export_gif.clicked.connect(lambda: self._run_export("gif"))
        act_row.addWidget(self.btn_export_video)
        act_row.addWidget(self.btn_export_gif)
        cl.addLayout(act_row)

        prog_row = QHBoxLayout()
        self.progress_bar = QProgressBar()
        self.progress_bar.setRange(0, 100)
        self.progress_bar.setValue(0)
        self.elapsed_label = QLabel("00분 00초")
        prog_row.addWidget(self.progress_bar, 1)
        prog_row.addWidget(self.elapsed_label)
        cl.addLayout(prog_row)

        self.status_label = QLabel("대기 중 (시스템 FFmpeg 필요)")
        self.status_label.setObjectName("mutedText")
        cl.addWidget(self.status_label)
        cl.addStretch()

        root.addWidget(content, 1)

        # 슬라이드 메뉴
        self.slide_menu = SlideMenu(self, self.btn_settings, self.settings)
        self.btn_settings.clicked.connect(self.slide_menu.toggle)
        self.slide_menu.theme_mode_changed.connect(self._on_mode_changed)
        self.slide_menu.theme_color_changed.connect(self._on_color_changed)
        self.slide_menu.always_on_top_changed.connect(self._set_always_on_top)
        self.slide_menu.open_modal_requested.connect(self._open_modal)

    def _browse_file(self):
        path, _ = QFileDialog.getOpenFileName(
            self, "동영상 선택", "", "Video Files (*.mp4 *.webm *.mov *.mkv);;All Files (*)"
        )
        if path:
            self.selected_file = path
            self.file_edit.setText(path)
            self.status_label.setText("파일 준비 완료")

    def _update_elapsed(self):
        total = int(max(0, time.time() - self.start_time))
        self.elapsed_label.setText(f"{total // 60:02d}분 {total % 60:02d}초")

    def _run_export(self, mode: str):
        if not self.selected_file or not os.path.exists(self.selected_file):
            QMessageBox.warning(self, "안내", "먼저 동영상 파일을 선택해 주세요.")
            return
        ffmpeg_bin = shutil.which("ffmpeg")
        if not ffmpeg_bin:
            QMessageBox.critical(
                self, "FFmpeg 없음", "시스템 PATH에서 ffmpeg 실행 파일을 찾을 수 없습니다.\nFFmpeg를 설치한 뒤 다시 시도해 주세요."
            )
            return

        start = self.spin_start.value()
        end = self.spin_end.value()
        src = Path(self.selected_file)

        if mode == "gif":
            out_path, _ = QFileDialog.getSaveFileName(self, "GIF 저장", str(src.with_name(f"edited_{src.stem}.gif")), "GIF (*.gif)")
            if not out_path:
                return
            fps, colors = GIF_QUALITY_MAP.get(self.gif_quality_combo.currentText(), (12, 128))
            scale = float(self.gif_scale_combo.currentData() or 1.0)
            args = [ffmpeg_bin, "-y"]
            if start > 0:
                args += ["-ss", f"{start:.3f}"]
            if end > start:
                args += ["-to", f"{end:.3f}"]
            vf = f"fps={fps},scale=trunc(iw*{scale}/2)*2:trunc(ih*{scale}/2)*2,split[s0][s1];[s0]palettegen=max_colors={colors}:stats_mode=full[p];[s1][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle"
            args += ["-i", str(src), "-vf", vf, "-loop", "0", out_path]
        else:
            fmt = self.video_fmt_combo.currentData()
            out_path, _ = QFileDialog.getSaveFileName(
                self, "영상 저장", str(src.with_name(f"edited_{src.stem}.{fmt}")), f"{fmt.upper()} (*.{fmt})"
            )
            if not out_path:
                return
            args = [ffmpeg_bin, "-y"]
            if start > 0:
                args += ["-ss", f"{start:.3f}"]
            if end > start:
                args += ["-to", f"{end:.3f}"]
            args += ["-i", str(src)]
            if self.chk_mute.isChecked():
                args += ["-an"]
            if fmt in ("mp4", "mov"):
                args += ["-c", "copy"]
                if fmt == "mp4":
                    args += ["-movflags", "+faststart"]
            else:
                args += ["-c:v", "libvpx", "-b:v", "1M", "-cpu-used", "4"]
            args.append(out_path)

        self.btn_export_video.setEnabled(False)
        self.btn_export_gif.setEnabled(False)
        self.progress_bar.setRange(0, 0)
        self.status_label.setText("변환 진행 중...")
        self.start_time = time.time()
        self.elapsed_label.setText("00분 00초")
        self.elapsed_timer.start()

        self.worker = FfmpegWorker(args, out_path)
        self.worker.finished_ok.connect(self._on_export_done)
        self.worker.failed.connect(self._on_export_failed)
        self.worker.start()

    def _on_export_done(self, out_path: str):
        self.elapsed_timer.stop()
        self._update_elapsed()
        self.progress_bar.setRange(0, 100)
        self.progress_bar.setValue(100)
        self.btn_export_video.setEnabled(True)
        self.btn_export_gif.setEnabled(True)
        self.status_label.setText(f"완료: {out_path}")
        QMessageBox.information(self, "완료", f"파일이 저장되었습니다.\n{out_path}")

    def _on_export_failed(self, err: str):
        self.elapsed_timer.stop()
        self.progress_bar.setRange(0, 100)
        self.progress_bar.setValue(0)
        self.btn_export_video.setEnabled(True)
        self.btn_export_gif.setEnabled(True)
        self.status_label.setText("오류 발생")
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
                "2. 시작/종료 초를 입력합니다 (종료 0은 끝까지).<br>"
                "3. [무손실 고속 편집 실행] 또는 [GIF 변환 실행]을 클릭합니다.</p>"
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
