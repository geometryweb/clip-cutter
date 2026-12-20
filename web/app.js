// 전역 상태 관리
let ffmpeg = null;
let selectedFile = null;
let videoDuration = 0;
let currentObjectURL = null;

// 삭제할 구간 목록: [{ start: 1.0, end: 3.5 }, ...]
let deleteRanges = [];

// 화면 크롭(Crop) 영역 (원본 영상 픽셀 기준, null이면 전체 화면 유지)
let cropRect = null;
let cropAppliedPreview = false;
let isDragging = false;
let dragStartX = 0;
let dragStartY = 0;

// DOM 요소 참조
const sidebar = document.getElementById("sidebar");
const btnToggleSidebar = document.getElementById("btn-toggle-sidebar");
const navGroups = document.querySelectorAll(".nav-group");

const engineStatus = document.getElementById("engine-status");
const videoInput = document.getElementById("video-input");
const clearFileBtn = document.getElementById("clear-file-btn");
const videoInfo = document.getElementById("video-info");
const videoPlayer = document.getElementById("video-player");
const cropOverlay = document.getElementById("crop-overlay");
const cropCtx = cropOverlay.getContext("2d");
const cropInfo = document.getElementById("crop-info");
const resetCropBtn = document.getElementById("reset-crop-btn");
const cropApplyBtn = document.getElementById("crop-apply-btn");

function updateCropApplyButton(box) {
  if (!cropApplyBtn) return;
  if (!box || box.w < 10 || box.h < 10) {
    cropApplyBtn.hidden = true;
    return;
  }
  const btnW = 86;
  const btnH = 32;
  let left = box.x + box.w + 8;
  if (left + btnW > cropOverlay.width) {
    left = Math.max(4, box.x + box.w - btnW - 6);
  }
  const top = Math.max(4, Math.min(cropOverlay.height - btnH - 4, box.y + box.h - btnH));
  cropApplyBtn.style.left = `${left}px`;
  cropApplyBtn.style.top = `${top}px`;
  cropApplyBtn.hidden = false;
}

if (cropApplyBtn) {
  cropApplyBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!cropRect || !selectedFile) return;
    cropAppliedPreview = true;
    cropApplyBtn.hidden = true;
    const box = getDisplayBoxFromCropRect();
    drawCropBox(box.x, box.y, box.w, box.h);
  });
}

const delStartInput = document.getElementById("del-start");
const delEndInput = document.getElementById("del-end");
const setStartCurrentBtn = document.getElementById("set-start-current");
const setEndCurrentBtn = document.getElementById("set-end-current");
const addDeleteRangeBtn = document.getElementById("add-delete-range-btn");
const deleteListEl = document.getElementById("delete-list");

const muteAudioCheckbox = document.getElementById("mute-audio");
const videoFormatSelect = document.getElementById("video-format-select");
const videoResultTitle = document.getElementById("video-result-title");
const videoPreviewPlaceholder = document.getElementById("video-preview-placeholder");
const gifScaleSelect = document.getElementById("gif-scale-select");
const gifQualitySelect = document.getElementById("gif-quality-select");
const gifPreviewPlaceholder = document.getElementById("gif-preview-placeholder");
const processBtn = document.getElementById("process-btn");
const processGifBtn = document.getElementById("process-gif-btn");
const videoProgressBarFill = document.getElementById("video-progress-bar-fill");
const videoProgressText = document.getElementById("video-progress-text");
const videoElapsedText = document.getElementById("video-elapsed-text");
const gifProgressBarFill = document.getElementById("gif-progress-bar-fill");
const gifProgressText = document.getElementById("gif-progress-text");
const gifElapsedText = document.getElementById("gif-elapsed-text");
let elapsedTimerId = null;
let exportStartTime = 0;

function formatElapsed(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}분 ${String(s).padStart(2, "0")}초`;
}

function startElapsedTimer(isGif) {
  stopElapsedTimer();
  exportStartTime = Date.now();
  const el = isGif ? gifElapsedText : videoElapsedText;
  if (el) el.textContent = "00분 00초";
  elapsedTimerId = setInterval(() => {
    if (el) el.textContent = formatElapsed(Date.now() - exportStartTime);
  }, 500);
}

function stopElapsedTimer() {
  if (elapsedTimerId !== null) {
    clearInterval(elapsedTimerId);
    elapsedTimerId = null;
  }
}
let activeExportMode = "video";
let activeMaxPercent = 0;
let gifTotalFrames = 1;
let gifLogPhase = "idle"; // "idle" | "encoding"

function setActiveProgress(percent, text, allowReset = false) {
  const bar = activeExportMode === "gif" ? gifProgressBarFill : videoProgressBarFill;
  const label = activeExportMode === "gif" ? gifProgressText : videoProgressText;
  if (typeof percent === "number") {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    if (allowReset) {
      activeMaxPercent = clamped;
    } else {
      activeMaxPercent = Math.max(activeMaxPercent, clamped);
    }
    if (bar) bar.style.width = `${activeMaxPercent}%`;
    if (label && text) {
      label.textContent = text;
    } else if (label && !text) {
      label.textContent = activeExportMode === "gif" ? `GIF 변환 중... ${activeMaxPercent}%` : `변환 진행 중... ${activeMaxPercent}%`;
    }
  } else if (label && text) {
    label.textContent = text;
  }
}

const resultVideo = document.getElementById("result-video");
const resultGif = document.getElementById("result-gif");
const downloadVideoLink = document.getElementById("download-video-link");
const downloadGifLink = document.getElementById("download-gif-link");

function setDownloadEnabled(linkEl, enabled) {
  if (!linkEl) return;
  linkEl.style.pointerEvents = enabled ? "auto" : "none";
  linkEl.style.opacity = enabled ? "1" : "0.5";
}

    if (videoFormatSelect) {
  videoFormatSelect.addEventListener("change", () => {
    const label = videoFormatSelect.value.toUpperCase();
    if (downloadVideoLink) downloadVideoLink.textContent = `${label} 다운로드`;
  });
}

const modalOverlay = document.getElementById("modal-overlay");
const modalTitle = document.getElementById("modal-title");
const modalBody = document.getElementById("modal-body");
const modalCloseX = document.getElementById("modal-close-x");
const modalCloseBtn = document.getElementById("modal-close-btn");

// =========================================================
// 0. 사이드바 슬라이드 메뉴, 테마, 모달
// =========================================================
function initTheme() {
  const savedTheme = localStorage.getItem("clip_cutter_theme") || "light";
  const savedAccent = localStorage.getItem("clip_cutter_accent") || "blue";
  applyTheme(savedTheme, false);
  applyAccent(savedAccent, false);
}

function applyTheme(mode, save = true) {
  document.documentElement.setAttribute("data-theme", mode);
  if (save) localStorage.setItem("clip_cutter_theme", mode);
  document.querySelectorAll("[data-theme-option]").forEach((btn) => {
    btn.classList.toggle("checked", btn.getAttribute("data-theme-option") === mode);
  });
}

function applyAccent(accent, save = true) {
  document.documentElement.setAttribute("data-accent", accent);
  if (save) localStorage.setItem("clip_cutter_accent", accent);
  document.querySelectorAll("[data-accent-option]").forEach((btn) => {
    btn.classList.toggle("checked", btn.getAttribute("data-accent-option") === accent);
  });
}

function collapseSidebar() {
  sidebar.classList.remove("expanded");
  navGroups.forEach((group) => group.classList.remove("open"));
}

function toggleSidebar() {
  if (sidebar.classList.contains("expanded")) {
    collapseSidebar();
  } else {
    sidebar.classList.add("expanded");
  }
}

btnToggleSidebar.addEventListener("click", toggleSidebar);

navGroups.forEach((group) => {
  const toggleBtn = group.querySelector(".nav-group-toggle");
  toggleBtn.addEventListener("click", () => {
    const isExpanded = sidebar.classList.contains("expanded");
    if (!isExpanded) {
      sidebar.classList.add("expanded");
      navGroups.forEach((g) => g.classList.remove("open"));
      group.classList.add("open");
      return;
    }
    const willOpen = !group.classList.contains("open");
    navGroups.forEach((g) => g.classList.remove("open"));
    if (willOpen) group.classList.add("open");
  });
});

document.querySelectorAll("[data-theme-option]").forEach((btn) => {
  btn.addEventListener("click", () => {
    applyTheme(btn.getAttribute("data-theme-option"));
  });
});

document.querySelectorAll("[data-accent-option]").forEach((btn) => {
  btn.addEventListener("click", () => {
    applyAccent(btn.getAttribute("data-accent-option"));
  });
});

const MODAL_CONTENT = {
  terms: {
    title: "이용 약관",
    body: `
      <p><strong>제1조 (저작권 및 소유권)</strong><br />본 소프트웨어의 저작권은 원저작자(Kim Jeongman)에게 귀속됩니다.</p>
      <p><strong>제2조 (서비스 이용)</strong><br />본 서비스는 별도의 회원가입이나 서버 업로드 없이 사용자 브라우저 내에서만 동작하는 무료 동영상 편집 도구입니다.</p>
      <p><strong>제3조 (편집 결과물)</strong><br />편집된 결과물의 저작권 및 법적 책임은 파일을 업로드하고 편집하는 사용자 본인에게 있습니다.</p>
      <p><strong>제4조 (책임의 한계)</strong><br />본 소프트웨어는 있는 그대로(AS IS) 제공되며, 예기치 않은 브라우저 오류나 파일 손실에 대한 책임을 지지 않습니다.</p>
    `
  },
  privacy: {
    title: "개인정보 보호",
    body: `
      <p>본 앱은 사용자의 동영상을 외부 서버로 전송하거나 저장하지 않습니다.</p>
      <p>1. 모든 동영상 변환 및 자르기 작업은 사용자의 웹 브라우저 메모리(FFmpeg WASM) 내부에서만 처리됩니다.</p>
      <p>2. 화면 모드 및 테마 색상 설정값만 브라우저 <code>localStorage</code>에 저장됩니다.</p>
      <p>3. 쿠키 추적이나 개인식별정보 수집을 하지 않습니다.</p>
    `
  },
  license: {
    title: "오픈 소스 라이선스 안내",
    body: `
      <p>이 웹 앱은 동영상 변환 및 처리를 위해 오픈 소스 소프트웨어인 FFmpeg 및 ffmpeg.wasm을 사용합니다.</p>
      <p>- <strong>FFmpeg</strong>: GNU GPL v2 이상 / LGPL v2.1 이상 라이선스<br />
      공식 사이트: <a href="https://ffmpeg.org" target="_blank" rel="noopener noreferrer">ffmpeg.org</a><br />
      소스코드: <a href="https://github.com/FFmpeg/FFmpeg" target="_blank" rel="noopener noreferrer">github.com/FFmpeg/FFmpeg</a></p>
      <p>- <strong>ffmpeg.wasm (@ffmpeg/ffmpeg, @ffmpeg/core, @ffmpeg/util)</strong>: MIT 라이선스<br />
      소스코드: <a href="https://github.com/ffmpegwasm/ffmpeg.wasm" target="_blank" rel="noopener noreferrer">github.com/ffmpegwasm/ffmpeg.wasm</a></p>
      <p>- <strong>x264 (libx264)</strong>: GNU GPL v2 이상 라이선스 (FFmpeg WASM 빌드 내 포함)<br />
      공식 사이트: <a href="https://www.videolan.org/developers/x264.html" target="_blank" rel="noopener noreferrer">videolan.org/developers/x264.html</a></p>
      <p>- <strong>UI 및 아이콘</strong>: 외부 아이콘 라이브러리 없이 순수 HTML, CSS, JavaScript 및 인라인 SVG로 제작되었습니다.</p>
      <p style="margin-top:10px; font-size:13px;">※ 이 앱은 모든 영상 처리를 사용자의 웹 브라우저 내부에서만 수행하며, 영상 파일을 외부 서버로 전송하거나 저장하지 않습니다.</p>
    `
  },
  help: {
    title: "사용 방법 및 제작자 정보",
    body: `
      <p><strong>1. 동영상 불러오기:</strong> 편집할 MP4, WebM, MOV 파일을 선택합니다.</p>
      <p><strong>2. 화면 자르기(Crop):</strong> 영상 위를 마우스나 터치로 드래그하면 해당 영역만 남깁니다. MP4 인코딩 오류 방지를 위해 가로/세로는 자동으로 짝수 픽셀로 보정됩니다.</p>
      <p><strong>3. 구간 삭제:</strong> 삭제할 시작/종료 시간을 입력하고 [구간 추가]를 누릅니다. 앞, 뒤, 중간 여러 구간을 등록할 수 있습니다.</p>
      <p><strong>4. 실행 및 다운로드:</strong> 오디오가 없는 화면 녹화 영상은 [오디오 제거하기]를 켠 상태로 실행하세요.</p>
      <p style="margin-top:12px;">
        <strong>제작자 블로그:</strong><br />
        - 네이버 블로그: <a href="https://blog.naver.com/jungman3" target="_blank" rel="noopener noreferrer">https://blog.naver.com/jungman3</a><br />
        - 티스토리 블로그: <a href="https://pyapp.tistory.com/" target="_blank" rel="noopener noreferrer">https://pyapp.tistory.com/</a>
      </p>
    `
  },
  donate: {
    title: `<span class="modal-title-row"><span>개발자에게 커피 사주기</span><svg class="yellow-mug-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8h1a4 4 0 0 1 0 8h-1" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path><path d="M3 8h15v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8z" fill="#fde047" stroke="#eab308" stroke-width="1.8" stroke-linejoin="round"></path><path d="M7 2v3M11 2v3M15 2v3" fill="none" stroke="#eab308" stroke-width="1.8" stroke-linecap="round"></path></svg></span>`,
    isHtmlTitle: true,
    body: `
      <p style="text-align:center;">도구가 유용하셨다면 따뜻한 커피 한 잔으로 응원해 주세요^^</p>
      <div class="qr-wrapper">
        <img src="resources/images/kakaopay_qr.png" alt="카카오페이 후원 QR코드" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" />
        <div class="qr-placeholder" style="display:none;">카카오페이 QR 이미지를<br />resources/images/kakaopay_qr.png<br />경로에 넣어주세요.</div>
      </div>
      <p style="text-align:center; font-size:13px;">스마트폰 카메라로 QR코드를 스캔해 주세요.</p>
      <div style="text-align:center;">
        <a class="btn btn-primary mobile-donate-link" href="https://qr.kakaopay.com/" target="_blank" rel="noopener noreferrer">모바일 카카오페이로 후원하기</a>
      </div>
    `
  }
};

function openModal(key) {
  const data = MODAL_CONTENT[key];
  if (!data) return;
  if (data.isHtmlTitle) {
    modalTitle.innerHTML = data.title;
  } else {
    modalTitle.textContent = data.title;
  }
  modalBody.innerHTML = data.body;
  modalOverlay.classList.add("open");
}

function closeModal() {
  modalOverlay.classList.remove("open");
}

document.querySelectorAll("[data-modal]").forEach((btn) => {
  btn.addEventListener("click", () => {
    openModal(btn.getAttribute("data-modal"));
  });
});

modalCloseX.addEventListener("click", closeModal);
modalCloseBtn.addEventListener("click", closeModal);
modalOverlay.addEventListener("click", (e) => {
  if (e.target === modalOverlay) closeModal();
});

// =========================================================
// 1. FFmpeg 엔진 초기화 (video_to_gif 동일 방식: 절대 URL + 동적 스크립트 로드)
// =========================================================
let lastLogBuffer = "";
let ffmpegLoadingPromise = null;

function setEngineStatus(text, stateClass = "") {
  engineStatus.textContent = text;
  engineStatus.className = "status-badge";
  if (stateClass) engineStatus.classList.add(stateClass);
}

function loadExternalScript(url) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${url}"]`);
    if (existing) {
      resolve();
      return;
    }
    const s = document.createElement("script");
    s.src = url;
    s.crossOrigin = "anonymous";
    s.onload = resolve;
    s.onerror = () => reject(new Error(`스크립트를 불러오지 못했습니다: ${url}`));
    document.head.appendChild(s);
  });
}

async function getFfmpeg(showStatus = true) {
  if (ffmpeg && ffmpeg.loaded) return ffmpeg;
  if (ffmpegLoadingPromise) return ffmpegLoadingPromise;

  ffmpegLoadingPromise = (async () => {
    setEngineStatus("FFmpeg 엔진 준비 중...", "");
    if (showStatus) {
      videoProgressText.textContent = "변환 엔진(ffmpeg.wasm) 로딩 중...";
    }

    const vendorBase = "./vendor/ffmpeg";
    await loadExternalScript(`${vendorBase}/ffmpeg.js`);
    await loadExternalScript(`${vendorBase}/util.js`);

    const { FFmpeg } = window.FFmpegWASM;
    const instance = new FFmpeg();

    instance.on("log", ({ message }) => {
      if (!message) return;
      lastLogBuffer += message + "\n";

      if (activeExportMode === "gif" && gifLogPhase === "encoding") {
        const frameMatch = message.match(/frame=\s*(\d+)/);
        if (frameMatch && gifTotalFrames > 0) {
          const curFrame = parseInt(frameMatch[1], 10);
          const ratio = Math.min(1, curFrame / gifTotalFrames);
          const pct = Math.max(10, Math.min(99, Math.round(10 + ratio * 89)));
          setActiveProgress(pct, `GIF 변환 중... ${pct}%`);
        }
      }
    });

    instance.on("progress", ({ progress }) => {
      if (activeExportMode === "gif" && gifLogPhase === "encoding") return;
      const percent = Math.max(0, Math.min(99, Math.round(progress * 100)));
      setActiveProgress(percent, `변환 진행 중... ${percent}%`);
    });

    const absBase = new URL("./vendor/ffmpeg/", window.location.href).href;
    await instance.load({
      coreURL: `${absBase}ffmpeg-core.js`,
      wasmURL: `${absBase}ffmpeg-core.wasm`
    });

    ffmpeg = instance;
    setEngineStatus("FFmpeg 엔진 준비 완료", "ready");
    engineStatus.title = "모든 동영상 형식 변환 준비 완료";
    if (selectedFile) {
      processBtn.disabled = false;
      processGifBtn.disabled = false;
    }
    return instance;
  })().catch((error) => {
    console.error("[ffmpeg.wasm load error]", error);
    ffmpegLoadingPromise = null;
    ffmpeg = null;
    setEngineStatus("FFmpeg 로드 실패", "error");
    engineStatus.title = String(error && error.message ? error.message : error);
    videoProgressText.textContent = "FFmpeg 엔진 로드에 실패했습니다. 로컬 서버(python -m http.server 8000)로 실행했는지와 ./vendor/ffmpeg/ 경로를 확인하세요.";
    throw error;
  });

  return ffmpegLoadingPromise;
}

window.addEventListener("DOMContentLoaded", () => {
  initTheme();
});

window.addEventListener("load", () => {
  getFfmpeg(false).catch(() => {});
});

// =========================================================
// 2. 동영상 파일 불러오기, 초기화 및 커스텀 컨트롤바
// =========================================================
const ctrlPlayBtn = document.getElementById("ctrl-play-btn");
const ctrlSeek = document.getElementById("ctrl-seek");
const ctrlTime = document.getElementById("ctrl-time");
const ctrlMuteBtn = document.getElementById("ctrl-mute-btn");
const seekContextMenu = document.getElementById("seek-context-menu");
const seekMenuCutLeft = document.getElementById("seek-menu-cut-left");
const seekMenuCutRight = document.getElementById("seek-menu-cut-right");
const seekMenuUndo = document.getElementById("seek-menu-undo");
const seekMenuRedo = document.getElementById("seek-menu-redo");
const seekMenuClose = document.getElementById("seek-menu-close");

let undoStack = [];
let redoStack = [];

function saveDeleteHistory() {
  undoStack.push(deleteRanges.map((r) => ({ ...r })));
  redoStack = [];
}

function undoDelete() {
  if (undoStack.length === 0) return;
  redoStack.push(deleteRanges.map((r) => ({ ...r })));
  deleteRanges = undoStack.pop();
  renderDeleteList();
}

function redoDelete() {
  if (redoStack.length === 0) return;
  undoStack.push(deleteRanges.map((r) => ({ ...r })));
  deleteRanges = redoStack.pop();
  renderDeleteList();
}

if (seekMenuUndo) {
  seekMenuUndo.addEventListener("click", () => {
    undoDelete();
    hideSeekContextMenu();
  });
}

if (seekMenuRedo) {
  seekMenuRedo.addEventListener("click", () => {
    redoDelete();
    hideSeekContextMenu();
  });
}
const filmstripSection = document.getElementById("filmstrip-section");
const filmstripBar = document.getElementById("filmstrip-bar");
const filmstripBarFill = document.getElementById("filmstrip-bar-fill");
const filmstripWrap = document.getElementById("filmstrip-wrap");
const filmstripFrames = document.getElementById("filmstrip-frames");
const filmstripOverlays = document.getElementById("filmstrip-overlays");
const filmstripPlayhead = document.getElementById("filmstrip-playhead");

async function generateFilmstrip(videoUrl, duration) {
  if (!filmstripSection || !filmstripFrames || !duration || !isFinite(duration)) return;
  filmstripFrames.innerHTML = "";
  filmstripSection.hidden = false;

  const frameCount = 12;
  const tempVideo = document.createElement("video");
  tempVideo.src = videoUrl;
  tempVideo.muted = true;
  tempVideo.playsInline = true;
  tempVideo.preload = "auto";

  await new Promise((resolve) => {
    tempVideo.onloadedmetadata = resolve;
    tempVideo.onerror = resolve;
  });

  if (!tempVideo.videoWidth || !tempVideo.videoHeight) return;

  const thumbH = 58;
  const thumbW = Math.max(40, Math.round((tempVideo.videoWidth / tempVideo.videoHeight) * thumbH));
  const canvas = document.createElement("canvas");
  canvas.width = thumbW;
  canvas.height = thumbH;
  const ctx = canvas.getContext("2d");

  for (let i = 0; i < frameCount; i++) {
    const t = (duration * (i + 0.5)) / frameCount;
    await new Promise((resolve) => {
      tempVideo.onseeked = resolve;
      tempVideo.currentTime = Math.min(duration - 0.01, Math.max(0, t));
    });
    ctx.drawImage(tempVideo, 0, 0, thumbW, thumbH);
    const img = document.createElement("img");
    img.src = canvas.toDataURL("image/jpeg", 0.65);
    img.alt = `${t.toFixed(1)}초`;
    filmstripFrames.appendChild(img);
  }
  updateFilmstripOverlays();
  updateFilmstripPlayhead();
}

function updateFilmstripOverlays() {
  if (!filmstripOverlays || !videoDuration) return;
  filmstripOverlays.innerHTML = "";
  deleteRanges.forEach((r) => {
    const startPct = Math.max(0, Math.min(100, (r.start / videoDuration) * 100));
    const endPct = Math.max(0, Math.min(100, (r.end / videoDuration) * 100));
    if (endPct <= startPct) return;
    const div = document.createElement("div");
    div.className = "filmstrip-delete-zone";
    div.style.left = `${startPct}%`;
    div.style.width = `${endPct - startPct}%`;
    filmstripOverlays.appendChild(div);
  });
}

function updateFilmstripPlayhead() {
  if (!videoDuration) return;
  const pct = Math.max(0, Math.min(100, (videoPlayer.currentTime / videoDuration) * 100));
  if (filmstripPlayhead) filmstripPlayhead.style.left = `${pct}%`;
  if (filmstripBarFill) filmstripBarFill.style.width = `${pct}%`;
}

function handleFilmstripSeekAndMenu(targetEl, clientX) {
  if (!selectedFile || !videoDuration || !targetEl) return;
  const rect = targetEl.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  videoPlayer.currentTime = ratio * videoDuration;
  ctrlSeek.value = videoPlayer.currentTime;
  ctrlTime.textContent = `${formatTime(videoPlayer.currentTime)} / ${formatTime(videoDuration)}`;
  updateFilmstripPlayhead();
  showSeekContextMenu(ratio);
}

[filmstripBar, filmstripWrap].forEach((el) => {
  if (!el) return;
  el.addEventListener("pointerup", (e) => {
    handleFilmstripSeekAndMenu(el, e.clientX);
  });
  el.addEventListener("touchend", (e) => {
    const touch = e.changedTouches && e.changedTouches[0];
    if (touch) handleFilmstripSeekAndMenu(el, touch.clientX);
  });
});

function showSeekContextMenu(ratioOverride) {
  if (!seekContextMenu || !selectedFile || !videoDuration) return;
  const ratio =
    typeof ratioOverride === "number"
      ? Math.max(0, Math.min(1, ratioOverride))
      : Math.max(0, Math.min(1, videoPlayer.currentTime / videoDuration));
  // 양쪽 끝에서 잘리지 않게 제한
  const clampedPct = Math.max(22, Math.min(78, ratio * 100));
  seekContextMenu.style.left = `${clampedPct}%`;
  seekContextMenu.hidden = false;
}

function hideSeekContextMenu() {
  if (seekContextMenu) seekContextMenu.hidden = true;
}

if (seekMenuCutLeft) {
  seekMenuCutLeft.addEventListener("click", () => {
    const end = parseFloat(videoPlayer.currentTime.toFixed(2));
    hideSeekContextMenu();
    if (end > 0) {
      saveDeleteHistory();
      deleteRanges.push({ start: 0, end });
      renderDeleteList();
      // 삭제 구간을 즉시 건너뛰어 남는 시작 위치로 이동
      videoPlayer.currentTime = Math.min(videoDuration, end);
      updateFilmstripPlayhead();
    }
  });
}

if (seekMenuCutRight) {
  seekMenuCutRight.addEventListener("click", () => {
    const start = parseFloat(videoPlayer.currentTime.toFixed(2));
    hideSeekContextMenu();
    if (videoDuration > start) {
      saveDeleteHistory();
      deleteRanges.push({ start, end: videoDuration });
      renderDeleteList();
      updateFilmstripPlayhead();
    }
  });
}

if (seekMenuClose) {
  seekMenuClose.addEventListener("click", hideSeekContextMenu);
}

document.addEventListener("click", (e) => {
  if (!seekContextMenu || seekContextMenu.hidden) return;
  const insideFilm =
    (filmstripBar && filmstripBar.contains(e.target)) ||
    (filmstripWrap && filmstripWrap.contains(e.target));
  if (!seekContextMenu.contains(e.target) && !insideFilm) {
    hideSeekContextMenu();
  }
});

function formatTime(sec) {
  if (!isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function setControlsEnabled(enabled) {
  ctrlPlayBtn.disabled = !enabled;
  ctrlSeek.disabled = !enabled;
  ctrlMuteBtn.disabled = !enabled;
}

ctrlPlayBtn.addEventListener("click", () => {
  if (!selectedFile) return;
  if (videoPlayer.paused || videoPlayer.ended) {
    videoPlayer.play().catch(() => {});
  } else {
    videoPlayer.pause();
  }
});

videoPlayer.addEventListener("play", () => {
  ctrlPlayBtn.innerHTML = "&#10074;&#10074;";
});

videoPlayer.addEventListener("pause", () => {
  ctrlPlayBtn.innerHTML = "&#9654;";
});

videoPlayer.addEventListener("ended", () => {
  ctrlPlayBtn.innerHTML = "&#9654;";
});

videoPlayer.addEventListener("timeupdate", () => {
  if (!videoDuration) return;
  // 비파괴 편집 미리보기: 재생 중 삭제 구간에 들어가면 다음 남는 구간으로 즉시 건너뜀
  if (!videoPlayer.paused && deleteRanges.length > 0) {
    const t = videoPlayer.currentTime;
    const hit = deleteRanges.find((r) => t >= r.start && t < r.end);
    if (hit) {
      if (hit.end >= videoDuration - 0.05) {
        videoPlayer.pause();
        videoPlayer.currentTime = Math.max(0, hit.start);
      } else {
        videoPlayer.currentTime = hit.end;
      }
    }
  }
  ctrlSeek.value = videoPlayer.currentTime;
  ctrlTime.textContent = `${formatTime(videoPlayer.currentTime)} / ${formatTime(videoDuration)}`;
  updateFilmstripPlayhead();
});

ctrlSeek.addEventListener("input", () => {
  if (!videoDuration) return;
  videoPlayer.currentTime = parseFloat(ctrlSeek.value);
  ctrlTime.textContent = `${formatTime(videoPlayer.currentTime)} / ${formatTime(videoDuration)}`;
  updateFilmstripPlayhead();
});

ctrlMuteBtn.addEventListener("click", () => {
  videoPlayer.muted = !videoPlayer.muted;
  ctrlMuteBtn.innerHTML = videoPlayer.muted ? "&#128263;" : "&#128266;";
});

function resetAllState() {
  selectedFile = null;
  videoDuration = 0;
  deleteRanges = [];
  cropRect = null;
  if (currentObjectURL) {
    URL.revokeObjectURL(currentObjectURL);
    currentObjectURL = null;
  }
  videoInput.value = "";
  videoPlayer.removeAttribute("src");
  videoPlayer.load();
  ctrlPlayBtn.innerHTML = "&#9654;";
  ctrlSeek.value = 0;
  ctrlSeek.max = 100;
  ctrlTime.textContent = "0:00 / 0:00";
  setControlsEnabled(false);
  cropCtx.clearRect(0, 0, cropOverlay.width, cropOverlay.height);
  videoInfo.textContent = "선택된 파일이 없습니다.";
  cropInfo.textContent = "선택 영역: 전체 화면 (원본 유지)";
  if (delStartInput) delStartInput.value = "0";
  if (delEndInput) delEndInput.value = "0";
  undoStack = [];
  redoStack = [];
  videoProgressBarFill.style.width = "0%";
  videoProgressText.textContent = "대기 중";
  gifProgressBarFill.style.width = "0%";
  gifProgressText.textContent = "대기 중";
  clearFileBtn.disabled = true;
  processBtn.disabled = true;
  processGifBtn.disabled = true;
  resultVideo.style.display = "none";
  resultVideo.removeAttribute("src");
  resultGif.style.display = "none";
  resultGif.removeAttribute("src");
  if (videoPreviewPlaceholder) videoPreviewPlaceholder.style.display = "inline";
  if (gifPreviewPlaceholder) gifPreviewPlaceholder.style.display = "inline";
  setDownloadEnabled(downloadVideoLink, false);
  setDownloadEnabled(downloadGifLink, false);
  if (filmstripSection) filmstripSection.hidden = true;
  if (filmstripBarFill) filmstripBarFill.style.width = "0%";
  if (filmstripFrames) filmstripFrames.innerHTML = "";
  if (filmstripOverlays) filmstripOverlays.innerHTML = "";
  hideSeekContextMenu();
  renderDeleteList();
}

clearFileBtn.addEventListener("click", resetAllState);

videoInput.addEventListener("change", (event) => {
  const file = event.target.files[0];
  if (!file) return;

  if (currentObjectURL) {
    URL.revokeObjectURL(currentObjectURL);
  }
  selectedFile = file;
  currentObjectURL = URL.createObjectURL(file);
  videoPlayer.src = currentObjectURL;

  deleteRanges = [];
  cropRect = null;
  renderDeleteList();
  updateCropInfoText();
  videoProgressBarFill.style.width = "0%";
  videoProgressText.textContent = "대기 중";
  gifProgressBarFill.style.width = "0%";
  gifProgressText.textContent = "대기 중";
  clearFileBtn.disabled = false;

  videoPlayer.onloadedmetadata = () => {
    videoDuration = videoPlayer.duration;
    videoInfo.textContent = `파일명: ${file.name} | 해상도: ${videoPlayer.videoWidth}x${videoPlayer.videoHeight} | 길이: ${videoDuration.toFixed(2)}초`;
    if (delEndInput) delEndInput.max = videoDuration.toFixed(2);
    if (delStartInput) delStartInput.max = videoDuration.toFixed(2);
    ctrlSeek.max = videoDuration;
    ctrlSeek.value = 0;
    ctrlTime.textContent = `0:00 / ${formatTime(videoDuration)}`;
    setControlsEnabled(true);
    syncOverlaySize();
    generateFilmstrip(currentObjectURL, videoDuration).catch(() => {});

    if (ffmpeg && ffmpeg.loaded) {
      processBtn.disabled = false;
      processGifBtn.disabled = false;
    }
  };
});

function syncOverlaySize() {
  const w = videoPlayer.clientWidth;
  const h = videoPlayer.clientHeight;
  cropOverlay.width = w;
  cropOverlay.height = h;
  cropOverlay.style.width = `${w}px`;
  cropOverlay.style.height = `${h}px`;

  if (cropRect && videoPlayer.videoWidth > 0 && videoPlayer.videoHeight > 0) {
    const box = getDisplayBoxFromCropRect();
    drawCropBox(box.x, box.y, box.w, box.h);
  }
}

window.addEventListener("resize", () => {
  if (selectedFile) {
    syncOverlaySize();
  }
});

// =========================================================
// 3. 마우스 / 터치 드래그 크롭 (자유 이동 + 8개 조절점 리사이즈 + 새 영역)
// =========================================================
const HANDLE_SIZE = 10;
const HANDLE_HIT = 14;
let dragMode = null; // "draw" | "move" | "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w"
let origBox = null;
let currentBox = null; // 표시 좌표 { x, y, w, h }

function getDisplayBoxFromCropRect() {
  const scaleX = cropOverlay.width / videoPlayer.videoWidth;
  const scaleY = cropOverlay.height / videoPlayer.videoHeight;
  return {
    x: cropRect.x * scaleX,
    y: cropRect.y * scaleY,
    w: cropRect.w * scaleX,
    h: cropRect.h * scaleY
  };
}

function commitDisplayBoxToCropRect(box) {
  if (!box || box.w < 10 || box.h < 10 || !videoPlayer.videoWidth || !videoPlayer.videoHeight) {
    cropRect = null;
    updateCropInfoText();
    return;
  }
  const scaleX = videoPlayer.videoWidth / cropOverlay.width;
  const scaleY = videoPlayer.videoHeight / cropOverlay.height;

  // H.264(MP4) 인코딩 오류 방지를 위해 가로/세로는 짝수로 보정
  const realX = Math.max(0, Math.floor((box.x * scaleX) / 2) * 2);
  const realY = Math.max(0, Math.floor((box.y * scaleY) / 2) * 2);
  let realW = Math.floor((box.w * scaleX) / 2) * 2;
  let realH = Math.floor((box.h * scaleY) / 2) * 2;

  if (realX + realW > videoPlayer.videoWidth) {
    realW = Math.floor((videoPlayer.videoWidth - realX) / 2) * 2;
  }
  if (realY + realH > videoPlayer.videoHeight) {
    realH = Math.floor((videoPlayer.videoHeight - realY) / 2) * 2;
  }

  if (realW < 2 || realH < 2) {
    cropRect = null;
  } else {
    cropRect = { x: realX, y: realY, w: realW, h: realH };
  }
  updateCropInfoText();
}

function getHandles(box) {
  const { x, y, w, h } = box;
  const mx = x + w / 2;
  const my = y + h / 2;
  return [
    { name: "nw", x: x, y: y, cursor: "nwse-resize" },
    { name: "n", x: mx, y: y, cursor: "ns-resize" },
    { name: "ne", x: x + w, y: y, cursor: "nesw-resize" },
    { name: "e", x: x + w, y: my, cursor: "ew-resize" },
    { name: "se", x: x + w, y: y + h, cursor: "nwse-resize" },
    { name: "s", x: mx, y: y + h, cursor: "ns-resize" },
    { name: "sw", x: x, y: y + h, cursor: "nesw-resize" },
    { name: "w", x: x, y: my, cursor: "ew-resize" }
  ];
}

function hitTest(px, py, box) {
  if (!box) return { mode: "draw", cursor: "crosshair" };
  const handles = getHandles(box);
  for (const h of handles) {
    if (Math.abs(px - h.x) <= HANDLE_HIT && Math.abs(py - h.y) <= HANDLE_HIT) {
      return { mode: h.name, cursor: h.cursor };
    }
  }
  if (px >= box.x && px <= box.x + box.w && py >= box.y && py <= box.y + box.h) {
    return { mode: "move", cursor: "move" };
  }
  return { mode: "draw", cursor: "crosshair" };
}

function getPointerPos(e) {
  const rect = cropOverlay.getBoundingClientRect();
  const src =
    e.touches && e.touches.length
      ? e.touches[0]
      : e.changedTouches && e.changedTouches.length
        ? e.changedTouches[0]
        : e;
  return {
    x: Math.max(0, Math.min(src.clientX - rect.left, cropOverlay.width)),
    y: Math.max(0, Math.min(src.clientY - rect.top, cropOverlay.height))
  };
}

function handleDragStart(e) {
  if (!selectedFile) return;
  cropAppliedPreview = false;
  const pos = getPointerPos(e);
  const activeBox = cropRect ? getDisplayBoxFromCropRect() : null;
  const hit = hitTest(pos.x, pos.y, activeBox);

  dragMode = hit.mode;
  dragStartX = pos.x;
  dragStartY = pos.y;
  origBox = activeBox ? { ...activeBox } : null;
  currentBox = activeBox ? { ...activeBox } : null;
  isDragging = true;
}

function handleDragMove(e) {
  if (!selectedFile) return;
  const pos = getPointerPos(e);

  if (!isDragging) {
    const activeBox = cropRect ? getDisplayBoxFromCropRect() : null;
    const hit = hitTest(pos.x, pos.y, activeBox);
    cropOverlay.style.cursor = hit.cursor;
    return;
  }

  if (e.cancelable) e.preventDefault();
  const cw = cropOverlay.width;
  const ch = cropOverlay.height;
  const dx = pos.x - dragStartX;
  const dy = pos.y - dragStartY;

  if (dragMode === "draw") {
    const x = Math.min(dragStartX, pos.x);
    const y = Math.min(dragStartY, pos.y);
    const w = Math.abs(pos.x - dragStartX);
    const h = Math.abs(pos.y - dragStartY);
    currentBox = { x, y, w, h };
  } else if (dragMode === "move" && origBox) {
    const nx = Math.max(0, Math.min(origBox.x + dx, cw - origBox.w));
    const ny = Math.max(0, Math.min(origBox.y + dy, ch - origBox.h));
    currentBox = { x: nx, y: ny, w: origBox.w, h: origBox.h };
  } else if (origBox) {
    let left = origBox.x;
    let top = origBox.y;
    let right = origBox.x + origBox.w;
    let bottom = origBox.y + origBox.h;
    const minSize = 20;

    if (dragMode.includes("w")) left = Math.max(0, Math.min(origBox.x + dx, right - minSize));
    if (dragMode.includes("e")) right = Math.min(cw, Math.max(origBox.x + origBox.w + dx, left + minSize));
    if (dragMode.includes("n")) top = Math.max(0, Math.min(origBox.y + dy, bottom - minSize));
    if (dragMode.includes("s")) bottom = Math.min(ch, Math.max(origBox.y + origBox.h + dy, top + minSize));

    currentBox = { x: left, y: top, w: right - left, h: bottom - top };
  }

  if (currentBox) {
    drawCropBox(currentBox.x, currentBox.y, currentBox.w, currentBox.h);
  }
}

function handleDragEnd() {
  if (!isDragging) return;
  isDragging = false;
  dragMode = null;

  if (!currentBox || currentBox.w < 10 || currentBox.h < 10) {
    cropCtx.clearRect(0, 0, cropOverlay.width, cropOverlay.height);
    cropRect = null;
    currentBox = null;
    updateCropInfoText();
    return;
  }

  commitDisplayBoxToCropRect(currentBox);
  if (cropRect) {
    const snapped = getDisplayBoxFromCropRect();
    drawCropBox(snapped.x, snapped.y, snapped.w, snapped.h);
    updateCropApplyButton(snapped);
  } else {
    updateCropApplyButton(null);
  }
}

cropOverlay.addEventListener("mousedown", handleDragStart);
window.addEventListener("mousemove", handleDragMove);
window.addEventListener("mouseup", handleDragEnd);

cropOverlay.addEventListener("touchstart", handleDragStart, { passive: true });
window.addEventListener("touchmove", handleDragMove, { passive: false });
window.addEventListener("touchend", handleDragEnd);

function drawCropBox(x, y, w, h) {
  cropCtx.clearRect(0, 0, cropOverlay.width, cropOverlay.height);
  if (cropAppliedPreview) {
    // 비파괴 크롭 미리보기: 선택 영역 바깥을 완전히 가려 삭제된 것처럼 표시
    cropCtx.fillStyle = "#0f172a";
    cropCtx.fillRect(0, 0, cropOverlay.width, cropOverlay.height);
    cropCtx.clearRect(x, y, w, h);
    cropCtx.strokeStyle = "#38bdf8";
    cropCtx.lineWidth = 2;
    cropCtx.strokeRect(x, y, w, h);
    return;
  }
  cropCtx.fillStyle = "rgba(0, 0, 0, 0.5)";
  cropCtx.fillRect(0, 0, cropOverlay.width, cropOverlay.height);
  cropCtx.clearRect(x, y, w, h);

  // 선택 영역 테두리
  cropCtx.strokeStyle = "#38bdf8";
  cropCtx.lineWidth = 2;
  cropCtx.strokeRect(x, y, w, h);

  // 8개 조절점 그리기
  const handles = getHandles({ x, y, w, h });
  const half = HANDLE_SIZE / 2;
  handles.forEach((pt) => {
    cropCtx.fillStyle = "#ffffff";
    cropCtx.fillRect(pt.x - half, pt.y - half, HANDLE_SIZE, HANDLE_SIZE);
    cropCtx.strokeStyle = "#0284c7";
    cropCtx.lineWidth = 2;
    cropCtx.strokeRect(pt.x - half, pt.y - half, HANDLE_SIZE, HANDLE_SIZE);
  });
}

function updateCropInfoText() {
  if (!cropRect) {
    cropInfo.textContent = "선택 영역: 전체 화면 (원본 유지)";
  } else {
    cropInfo.textContent = `선택 영역: X=${cropRect.x}, Y=${cropRect.y}, 가로=${cropRect.w}px, 세로=${cropRect.h}px`;
  }
}

resetCropBtn.addEventListener("click", () => {
  cropRect = null;
  cropAppliedPreview = false;
  currentBox = null;
  cropCtx.clearRect(0, 0, cropOverlay.width, cropOverlay.height);
  updateCropApplyButton(null);
  updateCropInfoText();
});

// =========================================================
// 4. 삭제 구간(앞, 뒤, 중간) 관리
// =========================================================
if (setStartCurrentBtn) {
  setStartCurrentBtn.addEventListener("click", () => {
    if (delStartInput) delStartInput.value = videoPlayer.currentTime.toFixed(2);
  });
}

if (setEndCurrentBtn) {
  setEndCurrentBtn.addEventListener("click", () => {
    if (delEndInput) delEndInput.value = videoPlayer.currentTime.toFixed(2);
  });
}

if (addDeleteRangeBtn) {
  addDeleteRangeBtn.addEventListener("click", () => {
    if (!selectedFile || videoDuration <= 0) {
      alert("먼저 동영상 파일을 불러와 주세요.");
      return;
    }

    const start = parseFloat(delStartInput.value);
    const end = parseFloat(delEndInput.value);

    if (isNaN(start) || isNaN(end) || start < 0 || end > videoDuration || start >= end) {
      alert("올바른 시작 시간과 종료 시간을 입력하세요. (시작 시간은 종료 시간보다 작아야 합니다.)");
      return;
    }

    saveDeleteHistory();
    deleteRanges.push({ start, end });
    renderDeleteList();
  });
}

function renderDeleteList() {
  updateFilmstripOverlays();
  if (!deleteListEl) return;
  deleteListEl.innerHTML = "";
  if (deleteRanges.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty-item";
    empty.textContent = "추가된 삭제 구간이 없습니다.";
    deleteListEl.appendChild(empty);
    return;
  }

  deleteRanges.forEach((range, index) => {
    const li = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `삭제 #${index + 1}: ${range.start.toFixed(2)}초 ~ ${range.end.toFixed(2)}초`;

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn btn-danger";
    removeBtn.style.height = "30px";
    removeBtn.style.padding = "0 12px";
    removeBtn.textContent = "취소";
    removeBtn.onclick = () => {
      deleteRanges.splice(index, 1);
      renderDeleteList();
    };

    li.appendChild(label);
    li.appendChild(removeBtn);
    deleteListEl.appendChild(li);
  });
}

function computeKeepRanges(duration, deletes) {
  if (deletes.length === 0) {
    return [{ start: 0, end: duration }];
  }

  const sorted = [...deletes].sort((a, b) => a.start - b.start);
  const merged = [{ ...sorted[0] }];

  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];
    if (curr.start <= prev.end) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ ...curr });
    }
  }

  const keeps = [];
  let cursor = 0;

  for (const del of merged) {
    if (del.start > cursor) {
      keeps.push({ start: cursor, end: del.start });
    }
    cursor = Math.max(cursor, del.end);
  }

  if (cursor < duration) {
    keeps.push({ start: cursor, end: duration });
  }

  return keeps;
}

// =========================================================
// 5. FFmpeg 실행 (구간 삭제 + 화면 크롭 + MP4/WebM/MOV/GIF 출력)
// =========================================================
const GIF_QUALITY_PRESETS = {
  high: { fps: 15, colors: 256 },
  good: { fps: 12, colors: 128 },
  mid: { fps: 8, colors: 64 }
};

async function runExport(mode, applyToPreview = false) {
  if (!selectedFile || !ffmpeg || !ffmpeg.loaded) return;

  const keepRanges = computeKeepRanges(videoDuration, deleteRanges);
  if (keepRanges.length === 0) {
    alert("영상 전체가 삭제 구간으로 지정되어 남는 구간이 없습니다.");
    return;
  }

  const isGif = mode === "gif";
  activeExportMode = isGif ? "gif" : "video";
  const fmt = videoFormatSelect ? videoFormatSelect.value : "mp4";
  const fmtLabel = fmt.toUpperCase();

  processBtn.disabled = true;
  processGifBtn.disabled = true;
  startElapsedTimer(isGif);
  setActiveProgress(5, "영상을 메모리에 불러오는 중...", true);

  const inputName = "input.mp4";
  const outputName = isGif ? "output.gif" : `output.${fmt}`;

  try {
    const fileData = new Uint8Array(await selectedFile.arrayBuffer());
    await ffmpeg.writeFile(inputName, fileData);

    let muteAudio = isGif ? true : muteAudioCheckbox.checked;

    // 사용자가 오디오 제거를 체크하지 않았을 때, 원본에 오디오 트랙이 있는지 자동 감지
    if (!isGif && !muteAudio) {
      lastLogBuffer = "";
      try {
        await ffmpeg.exec(["-i", inputName]);
      } catch (_) {
        // -i만 주면 출력 파일 없음으로 종료코드 1을 반환하지만 로그에 스트림 정보가 모두 찍힘
      }
      const hasAudio = /Stream\s+#\d+:\d+.*:\s*Audio:/i.test(lastLogBuffer);
      if (!hasAudio) {
        muteAudio = true;
      }
    }

    const cropFilter = cropRect ? `,crop=${cropRect.w}:${cropRect.h}:${cropRect.x}:${cropRect.y}` : "";

    const filterParts = [];
    const concatInputs = [];

    keepRanges.forEach((seg, idx) => {
      filterParts.push(
        `[0:v]trim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},setpts=PTS-STARTPTS${cropFilter}[v${idx}]`
      );
      if (!muteAudio) {
        filterParts.push(
          `[0:a]atrim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},asetpts=PTS-STARTPTS[a${idx}]`
        );
        concatInputs.push(`[v${idx}][a${idx}]`);
      } else {
        concatInputs.push(`[v${idx}]`);
      }
    });

    const concatFilter = muteAudio
      ? `${concatInputs.join("")}concat=n=${keepRanges.length}:v=1:a=0[outv]`
      : `${concatInputs.join("")}concat=n=${keepRanges.length}:v=1:a=1[outv][outa]`;

    filterParts.push(concatFilter);

    let args;
    const canStreamCopy =
      !isGif &&
      !cropRect &&
      keepRanges.length === 1 &&
      (fmt === "mp4" || fmt === "mov");

    if (canStreamCopy) {
      const seg = keepRanges[0];
      args = [
        "-ss", seg.start.toFixed(3),
        "-to", seg.end.toFixed(3),
        "-i", inputName,
        "-c", "copy"
      ];
      if (muteAudio) args.push("-an");
      if (fmt === "mp4") args.push("-movflags", "+faststart");
      if (fmt === "mov") args.push("-f", "mov");
      args.push(outputName);
    } else if (isGif) {
      const scale = parseFloat(gifScaleSelect.value) || 1;
      const preset = GIF_QUALITY_PRESETS[gifQualitySelect.value] || GIF_QUALITY_PRESETS.good;
      const keepDuration = keepRanges.reduce((sum, seg) => sum + Math.max(0, seg.end - seg.start), 0);
      gifTotalFrames = Math.max(1, Math.round(keepDuration * preset.fps));
      gifLogPhase = "encoding";

      const srcW = cropRect ? cropRect.w : videoPlayer.videoWidth;
      const srcH = cropRect ? cropRect.h : videoPlayer.videoHeight;
      const targetW = Math.max(2, Math.floor((srcW * scale) / 2) * 2);
      const targetH = Math.max(2, Math.floor((srcH * scale) / 2) * 2);

      filterParts.push(
        `[outv]fps=${preset.fps},scale=${targetW}:${targetH}:flags=lanczos,split[s0][s1]`
      );
      filterParts.push(
        `[s0]palettegen=max_colors=${preset.colors}:stats_mode=full[p]`
      );
      filterParts.push(
        `[s1][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle[gifout]`
      );
      args = ["-i", inputName, "-filter_complex", filterParts.join(";"), "-map", "[gifout]", "-loop", "0", outputName];
    } else {
      gifLogPhase = "idle";
      args = ["-i", inputName, "-filter_complex", filterParts.join(";"), "-map", "[outv]"];
      if (!muteAudio) {
        args.push("-map", "[outa]");
      }
      if (fmt === "webm") {
        args.push("-c:v", "libvpx", "-b:v", "1M", "-cpu-used", "4");
        if (!muteAudio) args.push("-c:a", "libopus");
        args.push(outputName);
      } else if (fmt === "mov") {
        args.push("-c:v", "libx264", "-preset", "ultrafast", "-f", "mov", outputName);
      } else {
        args.push("-c:v", "libx264", "-preset", "ultrafast", "-movflags", "+faststart", outputName);
      }
    }

    setActiveProgress(10, isGif ? "GIF 변환 중... 10%" : `FFmpeg로 ${fmtLabel} 변환 중...`);
    try {
      await ffmpeg.exec(args);
    } finally {
      gifLogPhase = "idle";
    }

    const outputData = await ffmpeg.readFile(outputName);
    const baseName = selectedFile.name.replace(/\.[^/.]+$/, "");

    if (isGif) {
      const outputBlob = new Blob([outputData.buffer], { type: "image/gif" });
      const outputURL = URL.createObjectURL(outputBlob);
      if (gifPreviewPlaceholder) gifPreviewPlaceholder.style.display = "none";
      resultGif.src = outputURL;
      resultGif.style.display = "block";
      downloadGifLink.href = outputURL;
      downloadGifLink.download = `edited_${baseName}.gif`;
      setDownloadEnabled(downloadGifLink, true);
      setActiveProgress(100, "GIF 변환이 완료되었습니다!");
    } else {
      const mimeType = fmt === "webm" ? "video/webm" : fmt === "mov" ? "video/quicktime" : "video/mp4";
      const outputBlob = new Blob([outputData.buffer], { type: mimeType });
      const outputURL = URL.createObjectURL(outputBlob);
      if (videoPreviewPlaceholder) videoPreviewPlaceholder.style.display = "none";
      resultVideo.src = outputURL;
      resultVideo.style.display = "block";
      downloadVideoLink.href = outputURL;
      downloadVideoLink.download = `edited_${baseName}.${fmt}`;
      downloadVideoLink.textContent = `${fmtLabel} 다운로드`;
      setDownloadEnabled(downloadVideoLink, true);
      setActiveProgress(100, `${fmtLabel} 편집이 완료되었습니다!`);

      if (applyToPreview) {
        selectedFile = new File([outputBlob], `edited_${baseName}.${fmt}`, { type: mimeType });
        if (currentObjectURL) URL.revokeObjectURL(currentObjectURL);
        currentObjectURL = outputURL;
        deleteRanges = [];
        cropRect = null;
        currentBox = null;
        renderDeleteList();
        updateCropInfoText();
        videoPlayer.src = outputURL;
        cropCtx.clearRect(0, 0, cropOverlay.width, cropOverlay.height);
        updateCropApplyButton(null);
      }
    }
  } catch (error) {
    console.error("편집/변환 오류:", error);
    if (lastLogBuffer) {
      console.error("[FFmpeg log tail]", lastLogBuffer.slice(-1000));
    }
    setActiveProgress(
      undefined,
      isGif
        ? "GIF 변환 중 오류가 발생했습니다. (브라우저 콘솔에서 상세 로그 확인)"
        : `${fmtLabel} 변환 오류가 발생했습니다.`
    );
  } finally {
    stopElapsedTimer();
    try {
      await ffmpeg.deleteFile(inputName);
    } catch (_) {}
    try {
      await ffmpeg.deleteFile(outputName);
    } catch (_) {}
    processBtn.disabled = false;
    processGifBtn.disabled = false;
  }
}

processBtn.addEventListener("click", () => runExport("video"));
processGifBtn.addEventListener("click", () => runExport("gif"));
