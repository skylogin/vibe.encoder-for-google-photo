# Architecture (current)

## High-level flow
- **Renderer (React + Tailwind)**: 드래그앤드롭/첨부로 큐 생성, 옵션 팝업(FFmpeg 옵션/메타 복사/caffeinate), 진행률+ETA, 로그 팝업, 메타데이터 상세/비교 UI, 큐 재정렬/삭제/중단.
- **Main (Electron)**: 큐 스케줄러, IPC 핸들러, config manager, caffeinate 관리, ffmpeg 실행/취소, exiftool 후처리·검증, 로그 파일 저장.
- **Workers**: `child_process.spawn` 기반 ffmpeg/exiftool. stdout/stderr에서 progress 파싱, 실패 시 stderr tail 포함 에러 전달.
- **로컬 스토어**: `<userData>/config.json`. 도구 경로, 동시 작업 수, 마지막 인코딩 옵션을 저장한다. 기본값은 `src/common/defaults.ts` 한 곳에 둔다.

```
Renderer (React/Tailwind)
    │ IPC: queue add/cancel/delete/reorder, log/metadata/diff, options
    ▼
Main (Electron)
  ├─ Queue Scheduler (auto-run, per-job cancel, reorder queued)
  │    ├─ ffmpeg Runner (nice/threads/preset/crf/x265-params/tag hvc1)
  │    │     └─ progress parser + ETA (ffprobe duration + speed)
  │    └─ Postprocess: exiftool copy + timestamp copy + verify/diff
  ├─ Config Manager (JSON)
  ├─ Log writer (<userData>/logs/all.log + per-job *.log)
  └─ Power guard (powerSaveBlocker + macOS caffeinate, 작업 중에만)
```

### Data path (현재 구현)
1) Renderer가 파일을 큐에 추가하면 Main이 출력 경로(postfix 유지) 계산 후 `queued`로 적재.
2) 스케줄러가 자동으로 다음 `queued`를 `running`으로 승격. canceling이면 중단 후 `canceled`.
3) ffmpeg 실행 중 progress/ETA/log 이벤트를 IPC로 push, 로그는 파일에도 append.
   - 쓴 크기가 원본의 95%(`src/common/sizeLimit.ts`)를 넘으면 ffmpeg를 멈춘다. 임시 파일을 지우고 원본을 유지한 채 `done`으로 끝낸다(`result.kind = "kept-original"`).
4) ffmpeg 성공 시 `postprocess` → exiftool 메타 전체 복사 + 촬영일로 파일시각 덮어쓰기 → `verifying`.
5) 검증 완료 시 `done`, 오류 시 `failed`. Renderer는 상태/로그/메타 팝업으로 표시·비교.

### IPC 슬라이스 (구현 기준)
- `queue:add`, `queue:cancel`, `queue:delete`, `queue:reorder`, `queue:getLog`, `queue:getMetadata`
- Streams: `job:status`, `job:progress`, `job:log`
- 옵션은 renderer에서 관리하여 job에 embed; caffeinate 실행 여부도 옵션에 포함. main은 IPC로 받은 값을 `src/main/ipc/validate.ts`로 검사하고, 범위를 벗어나면 기본값으로 바꾼다. 출력 경로는 renderer에서 받지 않는다.

## Folder layout (현행)
- `src/common`: 공유 타입 (`Job`, `ProgressSnapshot` 등)
- `src/main`: Electron main, IPC, queue 스케줄러, ffmpeg/exiftool 래퍼, config manager
- `src/main/ffmpeg`: runner, progress parser, ETA 계산, ffprobe duration 추출
- `src/main/exif`: 메타 복사/타임스탬프 덮기/검증
- `src/main/config`: JSON 설정
- `src/renderer`: React UI, DropZone/QueueList/OptionsLayer/Metadata/Logs 등
- `<userData>/logs`: `all.log` + per-job 로그
- `src/common/ipc.ts`: IPC 채널 이름과 요청·이벤트 타입
- `src/main/power`: 잠자기 방지(PowerGuard)
- `docs`: 아키텍처/상태 정의

## Queue / job states (현행)
- 메인 플로우: `queued → running → postprocess → verifying → done`
- 실패: 어떤 단계든 `failed`
- 취소: `queued/running/postprocess/verifying → canceling → canceled`
- 자동 진행: 완료/실패/취소 후 다음 `queued`를 즉시 `running` (사용자 시작 버튼 없음)
- 진행 중 ETA: ffprobe duration과 ffmpeg speed로 계산, 완료/취소 시 ETA 0/숨김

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
