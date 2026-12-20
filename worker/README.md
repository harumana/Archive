# archive-yt-proxy (Cloudflare Worker)

`archive-web`의 **⚙ 설정 → 나만의 채널**이 쓰는 프록시입니다. 유튜브 Data API 키를 브라우저에 노출하지 않으려고 중간에 둡니다.

- 주소: https://archive-yt-proxy.hrmnt8687.workers.dev
- 사용법: `/?q=@handle` · `/?channelId=UC...` · `/?url=https://www.youtube.com/@handle` (+ `&days=3650`, `&maxPages=18`, `&pageToken=...`, `/?health=1`)
- 영상 상태·길이: `/video?id=<영상ID>` 또는 `/video?ids=<ID1>,<ID2>` (한 번에 50개, 60초 캐시) — YouTube Data API `videos`로 `status`(`live`/`upcoming`/`past`), `liveStatus`, `start`, `actualStartTime`, `actualEndTime`, `durationSec`을 돌려줍니다. 생방 중에는 `durationSec`가 0(`P0D`), 종료 후 실제 길이. `archive-web`의 일정 연동 LIVE(`data/schedules.json`의 `durationSec`·`isLive`)와 `scripts/fetch_schedule_videos.py`가 씁니다.
- 생방: `/holodex/live?org=Nijisanji&hours=24&limit=50` — Holodex를 4.5초까지만 기다리고, 타임아웃·오류·빈 응답이면 **니지산지 공식 스케줄(`https://www.nijisanji.jp/streams`)로 자동 폴백**합니다. 응답의 `source`(`holodex`|`nijisanji`), 헤더 `X-Archive-Live-Source`로 어느 쪽인지 알 수 있고, 홀덱스 실패 뒤 5분 동안은 기다리지 않고 바로 폴백합니다. 공식 스케줄의 `__NEXT_DATA__` → `props.pageProps.streams`에서 YouTube 방송만 골라 같은 스키마(`id`, `title`, `chId`, `chName`, `views: 0`, `start`, `actual: ""`, `status`, `type: "stream"`, `branch`, `photo`, `org: "Nijisanji"`, `source: "nijisanji"`)로 돌려줍니다. 공식 스케줄에는 YouTube 채널 ID가 없어 `worker.js`의 `NIJI_CHANNELS`(니지산지 채널 ULID → [YouTube 채널 ID, 지부]) 표로 잇습니다 — 새 라이버가 나오면 이 표에 한 줄 추가(모르는 채널은 `chId: ""`로 나가고 앱의 제목 매칭이 받아 줌).
- X(트위터) 한 건: `/x/tweet?url=https://x.com/{user}/status/{id}` 또는 `/x/tweet?id={id}` — `api.fxtwitter.com` 을 서버에서 대신 호출해 `{ok, id, url, author, handle, avatar, date(KST), text, photos[], photoFull[], videoThumb, quote}` 로 정리합니다(키 불필요, 10분 캐시). 앱의 `새 스크랩`·`링크 저장`에 X 링크를 붙이면 본문·사진·날짜가 자동으로 채워집니다. — Holodex API(`X-APIKEY`)를 서버에서 대신 호출해 **지금 생방**과 **24시간 안에 시작하는 예정**만 돌려줍니다(90초 캐시). 키는 시크릿 `HOLODEX_API_KEY`.
- 응답: 채널 정보 + 영상(`id`, `title`, `date`·`time`(KST), `startTime`, `duration`, `live` …) + `quotaUsed` + `nextPageToken`
- **일정 연동 LIVE(`/video`)**: 2026-12-20 v2.2.59에서 추가. `data/schedules.json`에 유튜브 링크가 걸린 외부 채널 게스트 출연·녹화 공개를 상단 `LIVE` 줄에 띄우려고 만든 조회입니다. `part=snippet,contentDetails,liveStreamingDetails` 한 번 호출(1 unit). 응답 `{ ok, fetchedAt, videos:[…], missing:[…] }`, `videos[]`는 `{ id, title, chId, chName, status, liveStatus, isLive, start, scheduledStartTime, actualStartTime, actualEndTime, durationSec, durationIso }`. 60초 `caches.default` 캐시.
- **전체 기간 기본(`days=3650`)**: 한 번 호출에 18페이지(900개)까지 주고 `nextPageToken`으로 이어받습니다. 앱이 자동으로 끝까지 이어 붙입니다.
  (무료 플랜은 실행 1회당 subrequest 50개 한도라 한 번에 다 받지 않습니다. 18페이지면 1+18+18=37개)
- 무료 할당량: YouTube Data API 10,000 units/일. 900개당 약 37 units → 3,600개 채널도 약 150 units. 응답은 30분 캐시.
- **멤버십 전용(`UUMO…`)도 함께 반환** (2026-12-09~): 채널 ID 앞 `UC`를 `UUMO`로 바꾼 재생목록을 첫 호출(이어받기 전)에 최대 4페이지 더 읽어 중복만 빼고 합칩니다. 응답의 `umo: {playlist,tried,included,source,count,error}`, 영상마다 `member`·`mengen`·`src:"mo"`가 붙습니다. 재생목록이 없거나 권한이 없으면 재생목록 RSS(최근 15개)로 보완하고, 그래도 안 되면 그냥 건너뜁니다.

## 다시 배포할 때

1. `worker/worker.js` 내용을 수정
2. 대시보드 → Workers & Pages → `archive-yt-proxy` → **Edit code** 에 붙여넣고 Deploy
   또는 API (계정 `687b08b87a49d69e5e52db9cb85a3cd2`, 토큰은 금고 `CLOUDFLARE_DEPLOY_TOKEN` — `keep_bindings`로 기존 시크릿 `HOLODEX_API_KEY`·`YT_API_KEY`를 유지):
   ```bash
   curl -X PUT "https://api.cloudflare.com/client/v4/accounts/687b08b87a49d69e5e52db9cb85a3cd2/workers/scripts/archive-yt-proxy" \
     -H "Authorization: Bearer $CLOUDFLARE_DEPLOY_TOKEN" \
     -F 'metadata={"main_module":"worker.js","compatibility_date":"2026-12-01","keep_bindings":["secret_text"]};type=application/json' \
     -F 'worker.js=@worker/worker.js;filename=worker.js;type=application/javascript+module'
   ```
3. API 키는 코드에 넣지 말고 시크릿으로: Workers → Settings → Variables and Secrets → `YT_API_KEY` · `HOLODEX_API_KEY` (Secret)

API 키는 Google Cloud 프로젝트 `archive-yt-api`의 YouTube Data API v3 키이고, 키 제한은 "YouTube Data API v3"만 허용으로 걸려 있습니다.
