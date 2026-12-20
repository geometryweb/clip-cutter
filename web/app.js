// 전역 상태 관리
let ffmpeg = null;
let selectedFile = null;
let videoDuration = 0;
let currentObjectURL = null;

// 삭제할 구간 목록: [{ start: 1.0, end: 3.5 }, ...]
let deleteRanges = [];

// 화면 크롭(Crop) 영역 (원본 영상 픽셀 기준, null이면 전체 화면 유지)
let cropRect = null;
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

const delStartInput = document.getElementById("del-start");
const delEndInput = document.getElementById("del-end");
const setStartCurrentBtn = document.getElementById("set-start-current");
const setEndCurrentBtn = document.getElementById("set-end-current");
const addDeleteRangeBtn = document.getElementById("add-delete-range-btn");
const deleteListEl = document.getElementById("delete-list");

const muteAudioCheckbox = document.getElementById("mute-audio");
const processBtn = document.getElementById("process-btn");
const progressBarFill = document.getElementById("progress-bar-fill");
const progressText = document.getElementById("progress-text");
const resultArea = document.getElementById("result-area");
const resultVideo = document.getElementById("result-video");
const downloadLink = document.getElementById("download-link");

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
      <p><strong>Clip Cutter &amp; Cropper</strong>는 브라우저에서 직접 실행되는 무료 동영상 편집 도구입니다.</p>
      <p>1. 본 서비스는 별도의 회원가입이나 서버 업로드 없이 사용자 기기 내에서만 동작합니다.</p>
      <p>2. 편집된 결과물의 저작권 및 법적 책임은 파일을 업로드하고 편집하는 사용자 본인에게 있습니다.</p>
      <p>3. 서비스는 있는 그대로 제공되며, 예기치 않은 브라우저 오류나 파일 손실에 대한 책임을 지지 않습니다.</p>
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
    title: "개발자에게 커피 사주기",
    body: `
      <p style="text-align:center;">도구가 유용하셨다면 따뜻한 커피 한 잔으로 응원해 주세요.</p>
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
  modalTitle.textContent = data.title;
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
      progressText.textContent = "변환 엔진(ffmpeg.wasm) 로딩 중...";
    }

    const vendorBase = "./vendor/ffmpeg";
    await loadExternalScript(`${vendorBase}/ffmpeg.js`);
    await loadExternalScript(`${vendorBase}/util.js`);

    const { FFmpeg } = window.FFmpegWASM;
    const instance = new FFmpeg();

    instance.on("progress", ({ progress }) => {
      const percent = Math.max(0, Math.min(100, Math.round(progress * 100)));
      progressBarFill.style.width = `${percent}%`;
      progressText.textContent = `변환 진행 중... ${percent}%`;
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
    }
    return instance;
  })().catch((error) => {
    console.error("[ffmpeg.wasm load error]", error);
    ffmpegLoadingPromise = null;
    ffmpeg = null;
    setEngineStatus("FFmpeg 로드 실패", "error");
    engineStatus.title = String(error && error.message ? error.message : error);
    progressText.textContent = "FFmpeg 엔진 로드에 실패했습니다. 로컬 서버(python -m http.server 8000)로 실행했는지와 ./vendor/ffmpeg/ 경로를 확인하세요.";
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
// 2. 동영상 파일 불러오기 및 초기화
// =========================================================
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
  cropCtx.clearRect(0, 0, cropOverlay.width, cropOverlay.height);
  videoInfo.textContent = "선택된 파일이 없습니다.";
  cropInfo.textContent = "선택 영역: 전체 화면 (원본 유지)";
  delStartInput.value = "0";
  delEndInput.value = "0";
  resultArea.style.display = "none";
  progressBarFill.style.width = "0%";
  progressText.textContent = "대기 중";
  clearFileBtn.disabled = true;
  processBtn.disabled = true;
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
  resultArea.style.display = "none";
  progressBarFill.style.width = "0%";
  progressText.textContent = "대기 중";
  clearFileBtn.disabled = false;

  videoPlayer.onloadedmetadata = () => {
    videoDuration = videoPlayer.duration;
    videoInfo.textContent = `파일명: ${file.name} | 해상도: ${videoPlayer.videoWidth}x${videoPlayer.videoHeight} | 길이: ${videoDuration.toFixed(2)}초`;
    delEndInput.max = videoDuration.toFixed(2);
    delStartInput.max = videoDuration.toFixed(2);
    syncOverlaySize();

    if (ffmpeg && ffmpeg.loaded) {
      processBtn.disabled = false;
    }
  };
});

function syncOverlaySize() {
  const w = videoPlayer.clientWidth;
  const h = Math.max(0, videoPlayer.clientHeight - 40);
  cropOverlay.width = w;
  cropOverlay.height = h;
  cropOverlay.style.width = `${w}px`;
  cropOverlay.style.height = `${h}px`;

  // 기존 크롭 영역이 있으면 다시 그림
  if (cropRect && videoPlayer.videoWidth > 0 && videoPlayer.videoHeight > 0) {
    const scaleX = videoPlayer.clientWidth / videoPlayer.videoWidth;
    const scaleY = videoPlayer.clientHeight / videoPlayer.videoHeight;
    drawCropBox(cropRect.x * scaleX, cropRect.y * scaleY, cropRect.w * scaleX, cropRect.h * scaleY);
  }
}

window.addEventListener("resize", () => {
  if (selectedFile) {
    syncOverlaySize();
  }
});

// =========================================================
// 3. 마우스 / 터치 드래그로 화면 선택 영역(Crop) 지정
// =========================================================
function getPointerPos(e) {
  const rect = cropOverlay.getBoundingClientRect();
  const clientX = e.touches && e.touches.length ? e.touches[0].clientX : e.changedTouches && e.changedTouches.length ? e.changedTouches[0].clientX : e.clientX;
  const clientY = e.touches && e.touches.length ? e.touches[0].clientY : e.changedTouches && e.changedTouches.length ? e.changedTouches[0].clientY : e.clientY;
  return {
    x: Math.max(0, Math.min(clientX - rect.left, cropOverlay.width)),
    y: Math.max(0, Math.min(clientY - rect.top, cropOverlay.height))
  };
}

function handleDragStart(e) {
  if (!selectedFile) return;
  const pos = getPointerPos(e);
  dragStartX = pos.x;
  dragStartY = pos.y;
  isDragging = true;
}

function handleDragMove(e) {
  if (!isDragging) return;
  if (e.cancelable) e.preventDefault();
  const pos = getPointerPos(e);
  const x = Math.min(dragStartX, pos.x);
  const y = Math.min(dragStartY, pos.y);
  const w = Math.abs(pos.x - dragStartX);
  const h = Math.abs(pos.y - dragStartY);
  drawCropBox(x, y, w, h);
}

function handleDragEnd(e) {
  if (!isDragging) return;
  isDragging = false;
  const pos = getPointerPos(e);

  const displayX = Math.min(dragStartX, pos.x);
  const displayY = Math.min(dragStartY, pos.y);
  const displayW = Math.abs(pos.x - dragStartX);
  const displayH = Math.abs(pos.y - dragStartY);

  if (displayW < 10 || displayH < 10) {
    cropCtx.clearRect(0, 0, cropOverlay.width, cropOverlay.height);
    cropRect = null;
    updateCropInfoText();
    return;
  }

  const scaleX = videoPlayer.videoWidth / videoPlayer.clientWidth;
  const scaleY = videoPlayer.videoHeight / videoPlayer.clientHeight;

  // H.264(MP4) 인코딩 오류 방지를 위해 가로/세로는 짝수로 보정
  const realX = Math.max(0, Math.floor((displayX * scaleX) / 2) * 2);
  const realY = Math.max(0, Math.floor((displayY * scaleY) / 2) * 2);
  let realW = Math.floor((displayW * scaleX) / 2) * 2;
  let realH = Math.floor((displayH * scaleY) / 2) * 2;

  if (realX + realW > videoPlayer.videoWidth) {
    realW = Math.floor((videoPlayer.videoWidth - realX) / 2) * 2;
  }
  if (realY + realH > videoPlayer.videoHeight) {
    realH = Math.floor((videoPlayer.videoHeight - realY) / 2) * 2;
  }

  if (realW < 2 || realH < 2) {
    cropRect = null;
    cropCtx.clearRect(0, 0, cropOverlay.width, cropOverlay.height);
  } else {
    cropRect = { x: realX, y: realY, w: realW, h: realH };
  }
  updateCropInfoText();
}

cropOverlay.addEventListener("mousedown", handleDragStart);
cropOverlay.addEventListener("mousemove", handleDragMove);
cropOverlay.addEventListener("mouseup", handleDragEnd);
cropOverlay.addEventListener("mouseleave", handleDragEnd);

cropOverlay.addEventListener("touchstart", handleDragStart, { passive: true });
cropOverlay.addEventListener("touchmove", handleDragMove, { passive: false });
cropOverlay.addEventListener("touchend", handleDragEnd);

function drawCropBox(x, y, w, h) {
  cropCtx.clearRect(0, 0, cropOverlay.width, cropOverlay.height);
  cropCtx.fillStyle = "rgba(0, 0, 0, 0.5)";
  cropCtx.fillRect(0, 0, cropOverlay.width, cropOverlay.height);
  cropCtx.clearRect(x, y, w, h);
  cropCtx.strokeStyle = "#38bdf8";
  cropCtx.lineWidth = 2;
  cropCtx.strokeRect(x, y, w, h);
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
  cropCtx.clearRect(0, 0, cropOverlay.width, cropOverlay.height);
  updateCropInfoText();
});

// =========================================================
// 4. 삭제 구간(앞, 뒤, 중간) 관리
// =========================================================
setStartCurrentBtn.addEventListener("click", () => {
  delStartInput.value = videoPlayer.currentTime.toFixed(2);
});

setEndCurrentBtn.addEventListener("click", () => {
  delEndInput.value = videoPlayer.currentTime.toFixed(2);
});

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

  deleteRanges.push({ start, end });
  renderDeleteList();
});

function renderDeleteList() {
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
// 5. FFmpeg 실행 (구간 삭제 + 화면 크롭 동시 처리)
// =========================================================
processBtn.addEventListener("click", async () => {
  if (!selectedFile || !ffmpeg || !ffmpeg.loaded) return;

  const keepRanges = computeKeepRanges(videoDuration, deleteRanges);
  if (keepRanges.length === 0) {
    alert("영상 전체가 삭제 구간으로 지정되어 남는 구간이 없습니다.");
    return;
  }

  processBtn.disabled = true;
  progressBarFill.style.width = "0%";
  progressText.textContent = "영상을 메모리에 불러오는 중...";
  resultArea.style.display = "none";

  const inputName = "input.mp4";
  const outputName = "output.mp4";

  try {
    const fileData = new Uint8Array(await selectedFile.arrayBuffer());
    await ffmpeg.writeFile(inputName, fileData);

    const muteAudio = muteAudioCheckbox.checked;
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

    const args = ["-i", inputName, "-filter_complex", filterParts.join(";"), "-map", "[outv]"];

    if (!muteAudio) {
      args.push("-map", "[outa]");
    }

    args.push("-c:v", "libx264", "-preset", "ultrafast", "-movflags", "+faststart", outputName);

    progressText.textContent = "FFmpeg로 영상 편집 중...";
    await ffmpeg.exec(args);

    const outputData = await ffmpeg.readFile(outputName);
    const outputBlob = new Blob([outputData.buffer], { type: "video/mp4" });
    const outputURL = URL.createObjectURL(outputBlob);

    resultVideo.src = outputURL;
    downloadLink.href = outputURL;
    downloadLink.download = `edited_${selectedFile.name.replace(/\.[^/.]+$/, "")}.mp4`;
    resultArea.style.display = "block";
    progressBarFill.style.width = "100%";
    progressText.textContent = "편집이 완료되었습니다!";
  } catch (error) {
    console.error("편집 오류:", error);
    progressText.textContent = "오류가 발생했습니다. 오디오가 없는 영상이라면 '오디오(소리) 제거하기'를 체크해 주세요.";
  } finally {
    try {
      await ffmpeg.deleteFile(inputName);
    } catch (_) {}
    try {
      await ffmpeg.deleteFile(outputName);
    } catch (_) {}
    processBtn.disabled = false;
  }
});
