# 아카이브 — 최애 방송 편성표

니지산지 최애들의 유튜브 방송을 달력·잔디·시리즈로 모아 보고, 본 방송 체크·찜·★·한줄 후기를 남기는 개인 아카이브.

## 설치 (아이폰)

사파리에서 https://harumana.github.io/Archive/ 를 열고 **공유 → 홈 화면에 추가** 하면 앱처럼 쓸 수 있어요.

> GitHub Pages 설정: 저장소 Settings → Pages → Source **Deploy from a branch** → Branch **main** / **/(root)** → Save.

## 구조

```
index.html / style.css / app.js   웹앱 본체 (PWA)
manifest.webmanifest, sw.js       홈 화면 추가 · 오프라인 캐시
icons/                            앱 아이콘
data/
  channels.json                   채널 메타(id, name, ja, emoji, color, unit, ytChannelId, core)
  channels/{id}.json              채널별 방송 배열
  guests/{id}.json                개인 채널별 '게스트로 나온 다른 채널 방송'
  manifest.json                   마지막 갱신 시각 + 채널별 건수
scripts/
  build_data.py                   기존 미니앱 data.js → data/ 분리 생성
  fetch_rss.py                    유튜브 RSS로 새 영상 추가 (Actions에서 실행)
worker/                           Cloudflare Worker 프록시 (나만의 채널용, worker/README.md)

(자동 갱신 워크플로는 `.github/workflows/update-rss.yml` — Pickle GitHub App에 Workflows 권한이 없어
처음에 함께 올리지 못했습니다. 깃허브 웹에서 새 파일로 추가하거나 App 권한을 주면 매일 KST 07:00/22:00에 자동 실행됩니다.
원본 파일: 이 저장소와 함께 전달된 `update-rss.yml`.)
```

## 데이터 갱신

```bash
python3 scripts/fetch_rss.py            # 새 영상 추가
python3 scripts/fetch_rss.py --dry-run  # 확인만
python3 scripts/build_data.py --src ../broadcast-guide   # 미니앱 원본에서 다시 만들 때
```

- 채널을 늘리려면 `data/channels.json`에 항목(id, name, ytChannelId …)을 추가하고 `data/channels/{id}.json`(빈 배열)을 만들면, 다음 RSS 실행부터 자동으로 수집됩니다.
- RSS에는 영상 길이가 없어 `duration`은 비고, 공개 시각은 `pub`에 남깁니다(표시용 `time`은 비움).

## 나만의 채널 (친구 채널 추가)

`⚙ 설정 → 나만의 채널`에 유튜브 핸들(`@name`)이나 채널 주소를 넣으면 **처음 영상부터 전체 기간**이 달력에 추가됩니다.

- 추가한 채널·방송은 **localStorage에만** 저장 (`bg_custom_ch`, `ytch_<채널ID>`) — 저장소·깃허브·공유 링크로 나가지 않습니다.
- 유튜브 API 키는 브라우저에 두지 않고 Cloudflare Worker(`archive-yt-proxy`)가 대신 호출합니다. 소스는 `worker/`.
- **최초 추가**는 전체 기간을 받아옵니다. 이후 새로고침(당겨서 새로고침·`↻`)은 **최신 1페이지(50개)만 조회해 새 영상만 덧붙입니다**(증분, 채널당 3 units). `전체` 버튼은 처음부터 다시 받습니다.
- 12시간 지난 채널은 앱을 열 때 백그라운드로 증분 갱신합니다.
- 채널 색은 추가할 때 **아바타 대표 색**을 워커 이미지 프록시(`?img=`)로 받아 캔버스에서 추출하고, 실패하면 채널ID 기반 팔레트로 지정합니다. `✎`에서 색·이름을 직접 바꿀 수 있고, 색은 드라이브 백업에도 저장됩니다.
- `✎`로 표시 이름(별칭)·색·**유닛 설정**을 바꿀 수 있습니다. 이름·색·유닛 여부·연결 멤버는 `bg_custom_ch`에 저장되고 드라이브 백업에도 함께 담깁니다.
- 유닛·공식 합방 채널로 지정하고 멤버를 연결하면, 그 멤버를 볼 때 유닛 채널 방송도 함께 나옵니다.
- 추가한 채널 영상도 제목 기준으로 노래·잡담·게임·콜라보·멘겐 자동 분류가 붙습니다(유닛 채널은 콜라보).
- 백업 JSON에는 채널 정의만 담기고, 다른 기기에서 복원하면 방송 목록은 자동으로 다시 받아 옵니다.


## 처음 접속 · 기본 채널

- `https://harumana.github.io/Archive/` 기본 접속은 **빈 화면**입니다(친구에게 내 최애가 보이지 않게).
- 기본 카탈로그(니지산지 8명)는 `?preset=jjoo` 로 한 번 열거나 `⚙ 설정 → 기본 채널 불러오기` 로 켭니다. 이미 기록(체크·메모 등)이 있는 기기는 자동으로 켜집니다.
- 공유 링크(`?ch=mana,haru`)로 들어오면 그 채널들의 기본 카탈로그가 함께 켜집니다.

## 구글 드라이브 동기화

`⚙ 설정 → 구글 드라이브 동기화 → 구글 계정으로 연결` 하면 내 드라이브에 `archive-backup.json` 한 파일로 저장합니다.

- 저장 대상: 채널 목록·별칭, 시청 체크, 찜, ★, 한줄 후기, 하이라이트, 직접 추가한 일정, 설정(`bg_*`)
- 저장하지 않는 것: 영상 목록 캐시(`ytch_*`) — 기기에서 다시 받아옵니다
- 연결할 때 **드라이브 내용을 먼저 내려받아 로컬에 합친 뒤** 올립니다. 같은 키는 로컬 값이 우선이고, 로컬 기록은 지우지 않습니다.
- 이후 체크·메모·채널 변경은 4초 디바운스로 자동 저장. OAuth 토큰은 `sessionStorage`에만 두고 1시간 뒤 만료됩니다.
- OAuth 클라이언트는 NIJI VOICE와 같은 것(`913725697175-…`)을 씁니다. 승인 화면 테스트 사용자에 없으면 "액세스 차단"이 뜨니, 그때는 GCP `niji-voice-516000`의 OAuth 테스트 사용자에 추가해야 합니다.

## 제스처

- **당겨서 새로고침**: 맨 위에서 아래로 당기면 인디케이터가 내려오고, 64px 넘게 당겨 놓으면 ① SW 업데이트 확인 ② 기본 채널 JSON 다시 읽기 ③ **프록시로 기본 8명의 최근 30일 실시간 조회·병합**(JSON에 없는 영상만 추가, 기존 번역·요약 유지) ④ 나만의 채널(5분 지난 것) ⑤ 드라이브 동기화를 차례로 실행합니다. (시트가 열려 있으면 동작하지 않음)
  - 실시간 보충분은 `ytlive_<채널ID>`에 저장돼 다음 방문에도 남습니다. 채널당 2~3 units(8명 ≈ 20 units).
- **좌우 스와이프**: 달력/연간 잔디 위에서 가로로 50px 이상, 세로보다 1.6배 이상 움직일 때만 이전/다음 달(연)로 넘어갑니다.

## 기록 저장 (localStorage)

`watched_`, `todo_`, `star_`, `memo_`, `ts_`, `custom_ev_`, `bg_` 키를 씁니다. 예전 미니앱에서 내보낸 `archive-backup-*.json`을 그대로 복원할 수 있습니다(⚙ → 내 기록 백업·복원).
