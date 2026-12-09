# archive-yt-proxy (Cloudflare Worker)

`archive-web`의 **⚙ 설정 → 나만의 채널**이 쓰는 프록시입니다. 유튜브 Data API 키를 브라우저에 노출하지 않으려고 중간에 둡니다.

- 주소: https://archive-yt-proxy.hrmnt8687.workers.dev
- 사용법: `/?q=@handle` · `/?channelId=UC...` · `/?url=https://www.youtube.com/@handle` (+ `&days=3650`, `&maxPages=18`, `&pageToken=...`, `/?health=1`)
- 생방: `/holodex/live?org=Nijisanji&hours=24&limit=50`
- X(트위터) 한 건: `/x/tweet?url=https://x.com/{user}/status/{id}` 또는 `/x/tweet?id={id}` — `api.fxtwitter.com` 을 서버에서 대신 호출해 `{ok, id, url, author, handle, avatar, date(KST), text, photos[], photoFull[], videoThumb, quote}` 로 정리합니다(키 불필요, 10분 캐시). 앱의 `새 스크랩`·`링크 저장`에 X 링크를 붙이면 본문·사진·날짜가 자동으로 채워집니다. — Holodex API(`X-APIKEY`)를 서버에서 대신 호출해 **지금 생방**과 **24시간 안에 시작하는 예정**만 돌려줍니다(90초 캐시). 키는 시크릿 `HOLODEX_API_KEY`.
- 응답: 채널 정보 + 영상(`id`, `title`, `date`·`time`(KST), `startTime`, `duration`, `live` …) + `quotaUsed` + `nextPageToken`
- **전체 기간 기본(`days=3650`)**: 한 번 호출에 18페이지(900개)까지 주고 `nextPageToken`으로 이어받습니다. 앱이 자동으로 끝까지 이어 붙입니다.
  (무료 플랜은 실행 1회당 subrequest 50개 한도라 한 번에 다 받지 않습니다. 18페이지면 1+18+18=37개)
- 무료 할당량: YouTube Data API 10,000 units/일. 900개당 약 37 units → 3,600개 채널도 약 150 units. 응답은 30분 캐시.
- **멤버십 전용(`UUMO…`)도 함께 반환** (2026-12-09~): 채널 ID 앞 `UC`를 `UUMO`로 바꾼 재생목록을 첫 호출(이어받기 전)에 최대 4페이지 더 읽어 중복만 빼고 합칩니다. 응답의 `umo: {playlist,tried,included,source,count,error}`, 영상마다 `member`·`mengen`·`src:"mo"`가 붙습니다. 재생목록이 없거나 권한이 없으면 재생목록 RSS(최근 15개)로 보완하고, 그래도 안 되면 그냥 건너뜁니다.

## 다시 배포할 때

1. `worker/worker.js` 내용을 수정
2. 대시보드 → Workers & Pages → `archive-yt-proxy` → **Edit code** 에 붙여넣고 Deploy
   또는 API:
   ```bash
   curl -X PUT "https://api.cloudflare.com/client/v4/accounts/$ACCOUNT_ID/workers/scripts/archive-yt-proxy" \
     -H "Authorization: Bearer $CF_API_TOKEN" \
     -F 'metadata={"main_module":"worker.js","compatibility_date":"2026-12-01"};type=application/json' \
     -F 'worker.js=@worker/worker.js;filename=worker.js;type=application/javascript+module'
   ```
3. API 키는 코드에 넣지 말고 시크릿으로: Workers → Settings → Variables and Secrets → `YT_API_KEY` · `HOLODEX_API_KEY` (Secret)

API 키는 Google Cloud 프로젝트 `archive-yt-api`의 YouTube Data API v3 키이고, 키 제한은 "YouTube Data API v3"만 허용으로 걸려 있습니다.
