# Architecture (current)

## High-level flow
- **Renderer (React + Tailwind)**: 드래그앤드롭/첨부로 큐 생성, 옵션 팝업(FFmpeg 옵션/메타 복사/caffeinate), 진행률+ETA, 로그 팝업, 메타데이터 상세/비교 UI, 큐 재정렬/삭제/중단.
- **Main (Electron)**: 큐 스케줄러, IPC 핸들러, config manager, caffeinate 관리, ffmpeg 실행/취소, exiftool 후처리·검증, 로그 파일 저장.
- **Workers**: `child_process.spawn` 기반 ffmpeg/exiftool. stdout/stderr에서 progress 파싱, 실패 시 stderr tail 포함 에러 전달.
- **로컬 스토어**: `<userData>/config.json`. 도구 경로, 동시 작업 수, 마지막 인코딩 옵션을 저장한다. 기본값은 `src/common/defaults.ts` 한 곳에 둔다. 작업 목록은 `<userData>/queue.json`에 따로 저장한다.

```
Renderer (React/Tailwind)
    │ IPC: queue add/cancel/delete/reorder, log/metadata/diff, options
    ▼
Main (Electron)
  ├─ Queue Scheduler (auto-run, per-job cancel, reorder queued)
  │    ├─ Encode Planner (ffprobe 분석 + 시험 인코딩으로 명령 선택)
  │    ├─ ffmpeg Runner (nice/threads/preset/crf/x265-params/tag hvc1)
  │    │     └─ progress parser + ETA (ffprobe duration + speed)
  │    └─ Postprocess: exiftool copy + timestamp copy + verify/diff
  ├─ Config Manager (JSON)
  ├─ Log writer (<userData>/logs/all.log + per-job *.log)
  └─ Power guard (powerSaveBlocker + macOS caffeinate, 작업 중에만)
```

### Data path (현재 구현)
0) Renderer가 드롭한 경로를 `queue:resolveInputs`로 보내면 Main이 폴더를 펼치고 넣을 영상만 고른다(`inputResolver.ts`). 결과물이 옆에 있는 원본(`converted`)과 이미 기다리는 원본(`in-queue`)은 뺀다. 결과물은 원본 이름 + 지금 postfix로 찾는다. 결과물을 만든 postfix는 `config.json`의 `usedPostfixes`에 남겨서, postfix를 바꿔도 전에 만든 결과물(`old-output`)을 다시 변환하지 않는다. 한 번에 2,000개까지 넣고, 넘은 영상(`over-limit`)은 개수를 화면에 알린다.
1) Renderer가 파일을 큐에 추가하면 Main이 출력 경로(postfix 유지) 계산 후 `queued`로 적재.
2) 스케줄러가 자동으로 다음 `queued`를 `analyzing`으로 승격. canceling이면 중단 후 `canceled`.
   - 명령을 고르면 `running`이 된다. 맞는 명령이 없으면 인코딩하지 않고 원본을 유지한 채 `done`으로 끝낸다. 규칙은 아래 "명령 자동 선택"에 있다.
3) ffmpeg 실행 중 progress/ETA/log 이벤트를 IPC로 push, 로그는 파일에도 append.
   - 쓴 크기가 원본의 95%(`src/common/sizeLimit.ts`)를 넘으면 ffmpeg를 멈춘다. 임시 파일을 지우고 원본을 유지한 채 `done`으로 끝낸다(`result.kind = "kept-original"`).
4) ffmpeg 성공 시 `postprocess` → exiftool 메타 전체 복사 + 촬영일로 파일시각 덮어쓰기 → `verifying`.
5) 검증 완료 시 `done`, 오류 시 `failed`. Renderer는 상태/로그/메타 팝업으로 표시·비교.

### IPC 슬라이스 (구현 기준)
- `queue:add`, `queue:cancel`, `queue:retry`, `queue:pause`, `queue:resume`, `queue:isPaused`, `queue:delete`, `queue:reorder`, `queue:getLog`, `queue:getMetadata`, `queue:reveal`(작업 id만 받는다)
- Streams: `job:status`, `job:progress`, `job:log`, `queue:paused`
- 옵션은 renderer에서 관리하여 job에 embed; caffeinate 실행 여부도 옵션에 포함. main은 IPC로 받은 값을 `src/main/ipc/validate.ts`로 검사하고, 범위를 벗어나면 기본값으로 바꾼다. 출력 경로는 renderer에서 받지 않는다.

## Folder layout (현행)
- `src/common`: 공유 타입 (`Job`, `ProgressSnapshot` 등)
- `src/main`: Electron main, IPC, queue 스케줄러, ffmpeg/exiftool 래퍼, config manager
- `src/main/ffmpeg`: runner, progress parser, ETA 계산, ffprobe 분석, 명령 자동 선택
- `src/main/exif`: 메타 복사/타임스탬프 덮기/검증
- `src/main/config`: JSON 설정
- `src/renderer`: React UI, DropZone/QueueList/OptionsLayer/Metadata/Logs 등
- `<userData>/logs`: `all.log` + per-job 로그
- `src/common/ipc.ts`: IPC 채널 이름과 요청·이벤트 타입
- `src/main/tools`: ffmpeg·ffprobe·exiftool 위치 찾기. Finder에서 연 앱은 터미널의 PATH를 받지 못한다
- `scripts/build-mac.mjs`, `scripts/smoke-mac.mjs`: 설치용 앱 만들기와 실행 확인
- `src/main/notify`: 모두 끝났는지와 전체 진행률(BatchTracker). 알림과 Dock 표시는 `index.ts`가 맡는다
- `src/main/power`: 잠자기 방지(PowerGuard)
- `src/testing`: 테스트에서만 쓰는 도우미
- `docs`: 아키텍처/상태 정의

## Queue / job states (현행)
- 메인 플로우: `queued → analyzing → running → postprocess → verifying → done`
- 실패: 어떤 단계든 `failed`
- 취소: `queued/analyzing/running/postprocess/verifying → canceling → canceled`
- 자동 진행: 완료/실패/취소 후 다음 `queued`를 즉시 시작 (사용자 시작 버튼 없음)
- 전체 남은 시간: `src/common/timeEstimate.ts`가 1byte에 걸린 시간을 구해 남은 영상의 크기에 곱한다. 해상도나 비트레이트가 많이 다른 영상이 섞이면 어긋날 수 있다
- 진행 중 ETA: ffprobe duration과 ffmpeg speed로 계산, 완료/취소 시 ETA 0/숨김

## 명령 자동 선택 (`encodeOptions.mode = "auto"`)
판단은 순수 함수로 두고, ffmpeg 실행은 밖에서 넣는다. 그래서 ffmpeg 없이 규칙을 테스트할 수 있다.

1. `mediaProbe.ts`가 코덱, 비트레이트, 해상도, fps, 색 정보를 읽는다.
2. `sourceClassifier.ts`가 픽셀당 비트(bpp)를 구한다. HEVC는 1.5를 곱해 H.264와 맞춘다. 0.3 이상이면 시험 없이 지금 설정으로 인코딩한다. libx265와 CRF 24 이상에서만 잰 기준이라, 그 밖에는 항상 시험한다.
3. `encodeCandidates.ts`가 후보를 화질이 높은 순서로 만든다.
   - libx265: 지금 설정 → 절약 params(`aq-mode=2:aq-strength=1.0:psy-rdoq=0`) → 절약 params와 CRF +2(최대 26)
   - VideoToolbox: 지금 품질 → 품질 -10(최소 55)
   - HDR 영상은 첫 후보만 시험한다. 나머지는 SDR에서만 쟀다.
4. `sizePredictor.ts`가 2초 구간 5개(15초 이하는 전체)의 시험 결과로 전체 크기를 추정한다. medium보다 느린 preset은 medium으로 시험하고 1.15를 곱한다(`slow`와 `veryslow`에서 쟀다).
5. `encodePlanner.ts`가 예상 크기(영상+오디오)가 원본의 `100 - minSavingPercent`% 이하인 첫 후보를 고른다. 없으면 원본을 유지한다. 시험이 실패하면 지금 설정으로 인코딩한다.

시험 인코딩은 `-f framecrc`로 프레임 크기만 읽으므로 임시 파일을 만들지 않는다. 기준값은 공개 샘플로 잰 것이고, VideoToolbox와 아이폰 원본에서는 아직 재지 않았다.

## HDR 정보 보존
HLG, HDR10, Dolby Vision 영상만 확인한다. 수동 모드에서도 같다.

1. `hdrMetadata.ts`가 파일 상자(`mp4Boxes.ts`)와 첫 프레임(ffprobe)에서 마스터링 밝기, 최대 밝기, 주변 밝기(`amve`), Dolby Vision 설정을 읽는다. ffprobe 6.1은 `amve`를 보여 주지 않아서 파일을 직접 읽는다.
2. 밝기 정보가 있으면 앞부분 0.5초를 `ultrafast`로 인코딩해 정보가 남는지 본다. 남지 않으면 원본을 유지하고, 무엇을 바꾸면 되는지 알린다.
3. 전체 인코딩이 끝나면 결과물에서 한 번 더 확인한다. 빠졌으면 원본을 유지한다.
4. Dolby Vision 정보가 빠지면 결과물은 남기고 경고한다. 기본 화면이 없는 영상(프로필 5)은 색이 틀어지므로 인코딩하지 않는다.

## 기본 FFmpeg/Exif 옵션 (UI 기본값)
- `-c:v libx265 -preset veryslow -crf 24 -pix_fmt yuv420p10le`
- `-x265-params "bframes=8:ref=6:rc-lookahead=60:aq-mode=3:aq-strength=1.2:psy-rd=2.0:psy-rdoq=1.0:rd=4.0"`
- 색 정보: ffprobe로 원본의 `color_primaries`/`color_transfer`/`color_space`를 읽어 그대로 `-color_primaries`/`-color_trc`/`-colorspace`로 넘긴다(아이폰 HDR은 HLG=`arib-std-b67`). 원본에 값이 없으면 넣지 않는다. `-tag:v hvc1`
- 오디오: `-c:a copy`
- 메타데이터: `-map 0 -map_metadata 0 -movflags use_metadata_tags`
- 스레드/우선순위: `-threads <ui>`, `nice <ui>`
- 출력명: 원본 확장자 유지 + postfix(`_ffp` 기본). main이 최종 경로를 정한다. 원본·기존 파일·다른 작업 경로와 겹치면 ` (n)`을 붙인다
- 임시 파일: `<최종이름>.encoding.<확장자>`에 쓰고 메타 복사 후 최종 이름으로 바꾼다. 취소·실패 시 임시 파일만 지운다
- 메타 복사: `exiftool -TagsFromFile <src> -All:All` + 생성/수정시각을 촬영일로 덮기(한 번 실행)
- 전원 유지: 작업이 시작되면 powerSaveBlocker를 켜고 마지막 작업이 끝나면 끈다. 옵션이 true이고 macOS일 때만 `caffeinate -dims -w <앱 pid>`도 함께 실행한다

## 참고/추가 예정
- 동시성 설정, cpulimit 연동 검토
- 메타 diff UI 확장, Google Photos 호환성 체크 추가
- SQLite 설정/히스토리 백엔드 옵션化
