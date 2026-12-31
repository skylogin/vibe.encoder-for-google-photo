# Encoder for Google Photo

Electron 기반 HEVC/HDR10 인코더로, 아이폰 14/16 Pro 영상의 HDR 메타·EXIF/GPS를 100% 보존하며 Google Photos 업로드 호환을 목표로 합니다. FFmpeg(libx265) + exiftool을 감싼 데스크톱 앱이며, macOS 우선 개발 중입니다.

Electron 45를 씁니다. macOS 12 이상이 필요합니다.

## 주요 기능
- FFmpeg 인코딩: `libx265`, `-preset veryslow`, `-crf 24`, `yuv420p10le`, 원본 색 정보(아이폰 HLG, HDR10 PQ, SDR)를 ffprobe로 읽어 그대로 기록, `-tag:v hvc1`, 오디오 copy, `-map 0 -map_metadata 0 -movflags use_metadata_tags`
- 명령 자동 선택(기본): 영상마다 비트레이트를 보고 짧게 시험 인코딩해서, 20% 이상 줄어들 명령을 고른다. 그런 명령이 없으면 인코딩하지 않고 원본을 유지한다. 옵션에서 최소 절약 비율을 바꾸거나 수동으로 돌릴 수 있다
- 속도 선택: 용량 우선(`veryslow`, 기본) 또는 속도 우선(`slow`). 공개 영상 4개에서 `slow`가 2.2~4.6배 빨랐고 결과물은 1~9% 컸다. VMAF 차이는 0.2 안이었다
- 전문가 옵션: `x265-params` 커스텀, threads(0=자동), nice, 출력 postfix(기본 `_ffp`), caffeinate 옵션
- 인코더 선택: libx265(기본) 또는 VideoToolbox 하드웨어 인코더(macOS, 빠름, 품질 1~100)
- 메타데이터 보존: 인코딩 후 exiftool 한 번 실행으로 `-TagsFromFile <src> -All:All` + 생성/수정시각을 촬영일로 덮기
- 파일 안전: 출력은 `<이름>.encoding.<확장자>` 임시 파일에 쓴 뒤 이름을 바꾼다. 원본이나 같은 이름의 기존 파일은 덮어쓰거나 지우지 않고 ` (1)` 같은 번호를 붙인다
- 큐/스케줄러: 자동 실행, canceling→canceled 처리, 완료/실패/취소 후 다음 대기 자동 시작, 드래그 재정렬, per-job 로그/상세/비교 팝업
- 절약 용량: 끝난 영상마다 `170.0MB → 118.4MB (51.6MB, 30% 절약)`처럼 보이고, 목록 위에 합계가 보인다. Finder와 같은 1000 단위를 쓴다
- 중복 변환 방지: 결과물(`_ffp`)이 옆에 있는 원본과 이미 목록에 있는 원본은 넣지 않는다. 같은 폴더를 다시 넣어도 새 영상만 들어간다. 결과물이 있는 원본은 안내 옆의 버튼으로 다시 변환할 수 있다
- 완료 알림: 앱을 보고 있지 않을 때 모든 영상이 끝나면 macOS 알림으로 줄인 용량과 실패 개수를 알린다. Dock 아이콘에는 전체 진행률이 보인다
- 전체 남은 시간: 끝난 영상과 지금 영상의 속도로 대기 중인 영상까지 어림한다
- 목록 정리: 완료하거나 취소한 항목을 한 번에 지운다. 영상 파일과 실패한 항목은 남긴다. 영상마다 결과물(없으면 원본)의 위치를 Finder에서 열 수 있다
- 일시정지/재시도: 일시정지하면 진행 중인 영상은 끝까지 하고 다음 영상을 시작하지 않는다. 앱을 껐다 켜도 멈춘 상태를 유지한다. 실패하거나 취소한 영상은 다시 시도 버튼으로 대기 목록 끝에 넣는다
- 목록 복원: 대기 중인 작업과 실패한 작업을 `<userData>/queue.json`에 저장하고 다음 실행 때 되살린다. 인코딩하던 영상은 처음부터 다시 한다. 앱은 하나만 뜬다
- 진행률/ETA: `-progress` 블록 단위로 읽는다(조각 경계 처리). ffprobe duration + ffmpeg speed 기반, 완료/취소 시 ETA 숨김
- 로그: 실시간 IPC + `<userData>/logs/all.log`, `<userData>/logs/<job>.log`(비동기 스트림), 팝업은 열 때 파일을 한 번 읽고 이후 실시간 줄을 덧붙인다
- 설정: `<userData>/config.json`. 옵션 팝업에서 바꾼 값을 저장하고 다음 실행 때 불러온다. ffmpeg·ffprobe·exiftool 경로도 여기서 바꾼다(예시: `.encoder-for-google-photo/config.example.json`). `ENCODER_CONFIG_DIR`로 설정 폴더를 바꿀 수 있다
  - `<userData>` 위치: macOS `~/Library/Application Support/<앱 이름>`, Windows `%APPDATA%\<앱 이름>`
- 잠자기 방지: 인코딩하는 동안만 켠다. caffeinate는 macOS에서만 쓴다. Windows에서는 nice를 쓰지 않는다
- 메타 확인: 메타 복사 뒤 촬영일·기기·GPS가 결과물에 있는지 본다. 빠지면 로그에 경고를 남기고 결과물은 유지한다
- HDR 정보 확인: HDR10 밝기 정보와 아이폰 HLG의 주변 밝기 정보가 결과물에 남는지 본다. 오래된 ffmpeg(6.1에서 확인)는 이 정보를 버리므로, 앞부분 0.5초를 먼저 인코딩해 보고 남지 않으면 원본을 유지한다. Dolby Vision 정보가 빠지면 목록에 알린다
- 결과 보호: 인코딩 전에 exiftool과 디스크 여유 공간을 확인한다. 메타 복사가 실패해도 인코딩 결과는 남기고 경고한다
- 용량 확인: 결과물이 원본의 95%를 넘으면 인코딩을 멈추고 새 파일을 만들지 않는다. 목록에는 `원본 유지`로 보인다
- 취소: 메타 복사(exiftool) 중에 취소해도 exiftool을 멈추고 `canceled`로 끝낸다
- UI: React + Tailwind, 드래그앤드롭/첨부, 옵션 레이어, 메타데이터 상세/비교

## 설치용 앱 (macOS)
저장소를 받은 Mac에서 직접 만든다. 만든 앱에는 그 Mac의 칩(Apple Silicon 또는 Intel)에 맞는 실행 파일이 들어간다.

```bash
brew install ffmpeg exiftool
yarn install
yarn dist:mac   # release/ 폴더에 .dmg가 나온다
```

`.dmg`를 열고 앱을 응용 프로그램 폴더로 옮긴다. ffmpeg와 exiftool은 앱에 들어 있지 않다. Homebrew나 MacPorts로 설치하면 앱이 찾고, 찾지 못하면 화면에 설치 방법을 보인다.

Apple 인증서로 서명하지 않은 앱이다.
- 직접 만든 Mac에서는 그대로 열린다.
- 다른 Mac으로 보내면 macOS가 막는다. 한 번 열어 본 뒤 **시스템 설정 > 개인정보 보호 및 보안**에서 **그래도 열기**를 눌러야 한다.
- 경고 없이 나눠 주려면 Apple Developer 계정으로 서명하고 공증해야 한다. `scripts/build-mac.mjs`의 서명 부분을 바꾼다.

## 문서
- `docs/architecture.md`: 전체 흐름, 폴더 구조, 기본 옵션, caffeinate/메타 흐름
- `docs/queue-states.md`: 상태 전이, canceling/canceled 처리, ETA/로그 노트

## 개발 환경 (Node 22.x)
```bash
nvm use 22
yarn install   # 또는 npm install
yarn dev       # renderer+main+electron 동시 실행
```

## 검사
- `yarn typecheck` : main·renderer 타입 검사
- `yarn lint` : ESLint(typescript-eslint, react-hooks)
- `yarn test` : Vitest 단위 테스트
- `yarn verify` : 위 세 개를 순서대로 실행(`yarn check`는 yarn 내장 명령이라 쓰지 않는다)
- `yarn smoke:mac <영상> <폴더>` : 만든 앱을 Finder에서 연 것처럼 띄워 영상 하나를 인코딩하고 화면을 저장한다(macOS)
- CI: `.github/workflows/ci.yml`. 위 검사와 설치용 앱 만들기, 앱 실행을 확인한다. GitHub 러너 `macos-latest`에서만 실행한다. 공개 저장소이므로 self-hosted 러너를 붙이지 않는다.

## 빌드/런 (개발)
- `npm run build:main` : main 번들(tsc)
- `npm run dev:renderer` : Vite dev 서버
- `npm run start:electron` : Electron 실행
- `yarn dev` : 위 세 개를 동시에 실행. 지난번에 만든 화면(`dist/renderer`)을 먼저 지워서, 코드를 새로 받은 뒤에도 예전 화면이 뜨지 않는다

## 참고
- FFmpeg/ffprobe/exiftool은 별도 설치 필요. PATH를 먼저 보고, macOS에서는 Homebrew와 MacPorts 위치도 찾는다. 다른 곳에 있으면 `config.json`에 경로를 적는다. HDR 영상은 최신 ffmpeg가 필요하다(9.0.2에서 확인).
- macOS 우선; Windows/Linux 포팅을 고려해 모듈화.
