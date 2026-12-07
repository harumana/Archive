# archive-yt-proxy (Cloudflare Worker)

`archive-web`의 **⚙ 설정 → 나만의 채널**이 쓰는 프록시입니다. 유튜브 Data API 키를 브라우저에 노출하지 않으려고 중간에 둡니다.

- 주소: https://archive-yt-proxy.hrmnt8687.workers.dev
- 사용법: `/?q=@handle` · `/?channelId=UC...` · `/?url=https://www.youtube.com/@handle` (+ `&days=365`, `&maxPages=20`, `/?health=1`)
- 응답: 채널 정보 + 최근 1년 영상(`id`, `title`, `date`·`time`(KST), `startTime`, `duration`, `live` …) + `quotaUsed`
- 무료 할당량: YouTube Data API 10,000 units/일. 채널 1개(1년치) ≈ 7~15 units. 응답은 30분 캐시.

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
3. API 키는 코드에 넣지 말고 시크릿으로: Workers → Settings → Variables and Secrets → `YT_API_KEY` (Secret)

API 키는 Google Cloud 프로젝트 `archive-yt-api`의 YouTube Data API v3 키이고, 키 제한은 "YouTube Data API v3"만 허용으로 걸려 있습니다.
