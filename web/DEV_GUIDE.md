# Clip Cutter & Cropper 개발 지침서

## 1. 프로젝트 개요
* **목적:** 티스토리·네이버 블로그 강좌 및 GIF 변환 전처리용 경량 웹 동영상 편집기
* **핵심 기능:**
  1. 동영상의 앞, 뒤, 중간 등 원하지 않는 구간을 여러 개 지정하여 삭제
  2. 동영상 화면 위에서 마우스 드래그로 선택 영역을 지정해 바깥쪽 제거(Crop)
  3. 100% 브라우저 내부 처리(Client-side)로 서버 비용 및 영상 유출 걱정 없음
* **배포 환경:** GitHub + Render Static Site (정적 웹사이트)

---

## 2. 권장 폴더 구조
```text
project-root/
├── index.html          # 메인 화면 구조
├── app.js              # 드래그 크롭, 삭제 구간 계산, FFmpeg 실행 로직
├── style.css           # (추후 생성) UI 스타일시트
├── DEV_GUIDE.md        # 개발 지침서
└── ffmpeg/             # 깃허브에 직접 포함하는 FFmpeg WASM 엔진 파일
    ├── ffmpeg.js       # @ffmpeg/ffmpeg UMD 빌드 파일
    ├── ffmpeg-core.js  # @ffmpeg/core 싱글스레드 JS
    └── ffmpeg-core.wasm # @ffmpeg/core 싱글스레드 WASM