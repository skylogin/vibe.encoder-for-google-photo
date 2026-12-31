# Queue / job state transitions (current)

```
              enqueue
           ┌──────────┐
           │  queued  │◄─────────┐ reorder/keep
           └────┬─────┘          │
                │ auto start     │
                ▼                │
           ┌──────────┐          │
           │ analyzing│──────────┤ cancel -> canceling
           └────┬─────┘          │ (맞는 명령이 없으면 done, 원본 유지)
                │ 명령 선택      │
                ▼                │
           ┌──────────┐          │
           │ running  │──────────┤
           └────┬─────┘          │ cancel -> canceling
                │ success        │
                ▼                │
        ┌──────────────┐         │
        │ postprocess  │         │ (exif copy + timestamps)
        └──────┬───────┘         │
               │ success         │
               ▼                 │
        ┌──────────────┐         │
        │  verifying   │         │ (metadata diff)
        └──────┬───────┘         │
               │                 │
        ┌──────┴───────┐         │
        ▼              ▼         │
   ┌──────────┐   ┌────────┐     │
   │   done   │   │ failed │◄────┘ retry(requeue)
   └──────────┘   └────────┘
          ▲
          │ cancel during run/postprocess/verify
          ▼
     ┌──────────┐
     │ canceling│
     └────┬─────┘
          │ finished kill/cleanup
          ▼
     ┌──────────┐
     │ canceled │
     └──────────┘
```

Notes
- 스케줄러는 자동으로 `queued`를 `analyzing`으로 승격하며, 완료/실패/취소 후 다음 대기 작업을 즉시 시작한다.
- `canceling` 동안은 삭제/취소 버튼 비활성화, ffmpeg 또는 exiftool 종료 후 이 작업의 임시 파일(`.encoding`)만 삭제 → `canceled`.
- `analyzing`에서는 원본을 읽고 짧게 시험해서 명령을 고른다. 고른 명령과 이유는 `job.plan`에 남는다. 20%(`minSavingPercent`) 이상 줄일 명령이 없으면 인코딩하지 않고 `kept-original`로 끝낸다.
- HDR 영상은 `analyzing`에서 앞부분을 짧게 인코딩해 HDR 정보가 남는지 보고, `running`이 끝나면 결과물에서 다시 본다. 남지 않으면 `kept-original`로 끝낸다.
- 수동 모드에서도 `analyzing`을 거치지만 시험 인코딩은 하지 않는다.
- `analyzing` 처음에 exiftool을 실행할 수 있는지 본다. 없으면 인코딩하지 않고 `failed`로 끝낸다. 디스크 여유 공간이 원본보다 작으면 경고만 남긴다.
- `running` 중에 쓴 크기가 원본의 95%를 넘거나, 끝난 결과물이 그보다 크면 임시 파일을 지우고 새 파일 없이 `done`으로 끝낸다. `result.kind`가 `kept-original`이고 `outputPath`는 빈 값이다. 메타 복사 뒤에도 한 번 더 확인한다.
- `postprocess`에서 메타 복사가 실패하면 인코딩 결과를 남기고 경고와 함께 `done`으로 끝낸다.
- `verifying`에서 주요 메타가 빠지면 로그에 경고만 남기고 `done`으로 끝낸다. 파일 시각이 촬영일로 바뀌지 않아도 경고한다.
- exiftool은 SIGINT로 멈춘다. 그래야 exiftool이 쓰던 `_exiftool_tmp` 파일을 스스로 지운다.
- 화면 창이 닫혀도 작업은 계속된다. 화면 이벤트의 오류는 작업 상태에 영향을 주지 않는다.
- 일시정지(`pause`)는 새 작업을 시작하지 않는 것이다. 진행 중인 작업은 끝까지 한다. 다시 시작하기 전까지 풀리지 않고, `queue.json`에도 저장한다.
- 재시도(`retry`)는 `failed`와 `canceled`에서만 된다. 같은 id와 옵션으로 대기 목록 끝에 넣고, 지난 결과(경고, 명령, 크기)를 지운다. 로그는 이어서 쌓는다.
- `queued` 취소는 파일을 건드리지 않는다.
- ETA는 ffprobe duration + ffmpeg speed로 계산하며, 완료/취소 후에는 0/숨김 처리.
- 로그는 실시간 IPC + `<userData>/logs/all.log`, `<userData>/logs/<job>.log`로 기록되고, UI 팝업에서 라인번호와 최신 줄을 확인할 수 있다.

## 앱을 껐다 켤 때
- 목록이 바뀌면 `queue.json`에 저장한다(`queueStore.ts`). 0.2초 동안 모았다가 한 번에 쓴다.
- `queued`와 `failed`는 그대로 되살린다. `done`과 `canceled`는 저장하지 않는다.
- 진행 중이던 작업은 `queued`로 되살리고 `interrupted`를 붙인다. 처음부터 다시 인코딩한다.
- 앱이 갑자기 꺼졌으면 `.encoding` 파일이 남는다. 저장해 둔 경로의 파일만 지운다. 원본 옆에 있고 이름이 `.encoding`인지 다시 확인한다.
- 원본이 옮겨졌으면 차례가 왔을 때 `failed`로 끝난다.
- 저장된 값은 화면에서 온 값처럼 검사한다. 파일이 깨졌으면 `queue.json.broken`으로 남긴다.
- 앱은 하나만 뜬다. 둘이 같은 목록을 되살리면 서로의 임시 파일을 지울 수 있다.
