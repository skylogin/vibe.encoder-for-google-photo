# Queue / job state transitions (current)

```
              enqueue
           ┌──────────┐
           │  queued  │◄─────────┐ reorder/keep
           └────┬─────┘          │
                │ auto start     │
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
- 스케줄러는 자동으로 `queued`를 `running`으로 승격하며, 완료/실패/취소 후 다음 대기 작업을 즉시 시작한다.
- `canceling` 동안은 삭제/취소 버튼 비활성화, ffmpeg 또는 exiftool 종료 후 이 작업의 임시 파일(`.encoding`)만 삭제 → `canceled`.
- `verifying`에서 주요 메타가 빠지면 로그에 경고만 남기고 `done`으로 끝낸다.
- `queued` 취소는 파일을 건드리지 않는다.
- ETA는 ffprobe duration + ffmpeg speed로 계산하며, 완료/취소 후에는 0/숨김 처리.
- 로그는 실시간 IPC + `<userData>/logs/all.log`, `<userData>/logs/<job>.log`로 기록되고, UI 팝업에서 라인번호와 최신 줄을 확인할 수 있다.
