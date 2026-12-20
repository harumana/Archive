/* 아카이브 · YouTube 채널 1년치 프록시 (Cloudflare Worker, 무료 플랜)
 *
 * 쓰는 법
 *   GET /?q=@handle                     핸들로 조회
 *   GET /?q=UCxxxxxxxxxxxxxxxxxxxxxx    채널 ID로 조회
 *   GET /?url=https://www.youtube.com/@handle   유튜브 주소로 조회
 *   옵션: &days=3650 (기본 전체 기간, 최대 3650)  &maxPages=18 (기본 900개, 최대 24)  &pageToken=... (이어받기)
 *   GET /?health=1                      키가 살아있는지 확인(할당량 1)
 *
 * X(트위터) 트윗 한 건
 *   GET /x/tweet?url=https://x.com/{user}/status/{id}
 *   GET /x/tweet?id={id}
 *   → { ok, id, url, author, handle, avatar, date(KST), text, photos[], photoFull[], videoThumb, quote|null }
 *   api.fxtwitter.com 을 서버에서 대신 호출한다(키 필요 없음, 10분 캐시).
 *
 * 생방·예정
 *   GET /holodex/live?org=Nijisanji&hours=24&limit=250
 *   → { ok, org, hours, source:'holodex'|'nijisanji', counts, live[], upcoming[] }
 *   Holodex가 4.5초 안에 응답하지 않거나 오류면 니지산지 공식 스케줄(nijisanji.jp/streams)로 자동 폴백.
 *
 * 영상 상태·길이 (일정 연동 LIVE)
 *   GET /video?id=VMwvWlmcRKY  ·  GET /video?ids=a,b  (50개까지, 60초 캐시)
 *   → { ok, fetchedAt, videos:[{ id, title, chId, chName, status, liveStatus, isLive,
 *        start, scheduledStartTime, actualStartTime, actualEndTime, durationSec }], missing[] }
 *   YouTube Data API videos (snippet,contentDetails,liveStreamingDetails). 생방 중 durationSec 0.
 *
 * 환경 변수(Secret): YT_API_KEY  — YouTube Data API v3 키 (코드에 하드코딩 금지)
 * 선택 변수: ALLOW_ORIGIN (기본 *), CACHE_TTL (초, 기본 1800)
 */

const YT = 'https://www.googleapis.com/youtube/v3';
const DEFAULT_DAYS = 3650;
const DEFAULT_MAX_PAGES = 18;   // 한 번에 18페이지 = 900개 (무료 플랜 subrequest 한도 50 안)

/* ── Holodex (지금 생방 · 24시간 내 예정) ─────────────────── */
const HOLODEX = 'https://holodex.net/api/v2';
const HOLODEX_TTL = 90;         // 초 — 생방 목록은 90초면 충분하다
const HOLODEX_DEFAULT_LIMIT = 50;

/* ── 영상 한 건의 상태·길이 (일정에 걸린 외부 영상 LIVE 판정) ── */
const VIDEO_TTL = 60;           // 초 — 생방 상태는 1분이면 충분하다

/* ── 니지산지 공식 스케줄 (홀덱스 폴백) ─────────────────────
 * https://www.nijisanji.jp/streams 의 <script id="__NEXT_DATA__"> 안
 * props.pageProps.streams 를 읽어 /holodex/live 와 같은 모양으로 돌려준다.
 * 홀덱스가 타임아웃·오류·빈 응답이면 대기 없이 바로 이쪽으로 넘어간다. */
const NIJISANJI_STREAMS = 'https://www.nijisanji.jp/streams';
const HOLODEX_TIMEOUT_MS = 4500;   // 홀덱스 한 번 시도 상한 — 넘으면 바로 폴백
const HOLODEX_DOWN_TTL = 300;      // 홀덱스 실패를 기억하는 시간(초) — 그동안은 바로 폴백
const NIJISANJI_TIMEOUT_MS = 9000;

/* 니지산지 공식 채널 id(ULID) → [YouTube 채널 ID, 지부]
   archive-web data/nijisanji-livers.json(2026-12-10) 의 이름·별칭과 대조해 만든 표.
   공식 스케줄에는 YouTube 채널 ID가 없어서 이 표로 잇는다. 모르는 채널은 chId ''로 나가고
   앱의 제목 매칭(live-title)이 받아 준다. */
const NIJI_CHANNELS = {
  '01G8WAJR7HC8QFZJXYMTGEVVX3': ['UCspv01oxUFf_MTSipURRhkA', 'JP'],
  '01G8WAJR7KFC4ZRE755DFHA2YA': ['UCSFCh5NL4qXrAy9u-u2lX3g', 'JP'],
  '01G8WAJR7N27MMCJTDTC7TVTFM': ['UC_GCs6GARLxEHxy1w40d6VQ', 'JP'],
  '01G8WAJR7P581V8PE42D5AH9VJ': ['UCoztvTULBYd3WmStqYeoHcA', 'JP'],
  '01G8WAJR7R1MYK0RB8D0JA01W8': ['UC6oDys1BGgBsIC3WhG1BovQ', 'JP'],
  '01G8WAJR7TGD8QQ21BX5HMQX2D': ['UC48jH1ul-6HOrcSSfoR02fQ', 'JP'],
  '01G8WAJR7XZSP0PA4XH681M5WQ': ['UCYKP16oMX9KKPbrNgo_Kgag', 'JP'],
  '01G8WAJR7ZY3QJP5G7EBFRAP6V': ['UC1zFJrfEKvCixhsjNSb1toQ', 'JP'],
  '01G8WAJR800V49EJ1TE81Q6YD6': ['UChUJbHiTVeGrSkTdBzVfNCQ', 'JP'],
  '01G8WAJR8459EK2KX444RJ92RC': ['UCjlmCrq4TP1I4xguOtJ-31w', 'JP'],
  '01G8WAJR884BB1WV98FJYXT8RQ': ['UCbc8fwhdUNlqi-J99ISYu4A', 'JP'],
  '01G8WAJR8ADZW1MJ76B5YH3SQF': ['UCXU7YYxy_iQd3ulXyO-zC2w', 'JP'],
  '01G8WAJR8CZXF8H0GBY9H5XH6E': ['UCv1fFr156jc65EMiLbaLImw', 'JP'],
  '01G8WAJR8Q88SMWAYX553V6J8Q': ['UCtAvQ5U0aXyKwm2i4GqFgJg', 'JP'],
  '01G8WAJR8TQ4S41CHDHVAYR0BQ': ['UC0g1AE0DOjBYnLhkgoRWN1w', 'JP'],
  '01G8WAJS0XJBMSCN21MMJ0D17A': ['UCfQVs_KuXeNAlGa3fb8rlnQ', 'JP'],
  '01G8WAJS103DGGHJGQV42RZ36D': ['UC_4tXjqecqox5Uc05ncxpxg', 'JP'],
  '01G8WAJS13YAKYSCCXFFMT30QD': ['UCeK9HFcRZoTrvqcUCtccMoQ', 'JP'],
  '01G8WAJS14QX4DVPTPQWNSHEK0': ['UCo7TRj3cS-f_1D9ZDmuTsjw', 'JP'],
  '01G8WAJS1GTRQK5N1DY7V4ED3Y': ['UCsFn_ueskBkMCEyzCEqAOvg', 'JP'],
  '01G8WAJS224K0TV0H81KY1803K': ['UC9EjSJ8pvxtvPdxLOElv73w', 'JP'],
  '01G8WAJS235CD22AAZ7DFWTGX3': ['UCV5ZZlLjk5MKGg3L0n0vbzw', 'JP'],
  '01G8WAJS2GVDM48TWQZR1E4B2B': ['UCXRlIK3Cw_TJIQC5kSJJQMg', 'JP'],
  '01G8WAJS2H7WVBGFMNXY6GXKPY': ['UCZ1xuCK1kNmn5RzPYIZop3w', 'JP'],
  '01G8WAJSTWDYTZWPZN401SGJ64': ['UCHX7YpFG8rVwhsHCx34xt7w', 'JP'],
  '01G8WAJSTY5VCFAKQADSWKDZWH': ['UCtnO2N4kPTXmyvedjGWdx3Q', 'JP'],
  '01G8WAJSTZGZB3FB9C18TX6D7Y': ['UCIytNcoz4pWzXfLda0DoULQ', 'JP'],
  '01G8WAJSV12V5H4V4VTXH8WV47': ['UCfipDDn7wY-C-SoUChgxCQQ', 'JP'],
  '01G8WAJSV2CQ37ZWS80YEZGW1E': ['UCUc8GZfFxtmk7ZwSO7ccQ0g', 'JP'],
  '01G8WAJSV5D94NETNDR4EV94F1': ['UCGYAYLDE7TZiiC8U6teciDQ', 'JP'],
  '01G8WAJSV7DMW3QJCWN17PZ454': ['UCL34fAoFim9oHLbVzMKFavQ', 'JP'],
  '01G8WAJSV81GHM7YYJT7KJKN18': ['UCdpUojq0KWZCN9bxXnZwz5w', 'JP'],
  '01G8WAJSVJ8H74K2GSCQ9GRNZX': ['UCIG9rDtgR45VCZmYnd-4DUw', 'JP'],
  '01G8WAJSVSYJN8C8P2Y80KRKXB': ['UC8C1LLhBhf_E2IBPLSDJXlQ', 'JP'],
  '01G8WAJSVWH41F4CWKMS8JWVPZ': ['UCwrjITPwG4q71HzihV2C7Nw', 'JP'],
  '01G8WAJSVXQ8GX3DWDG8EYG3Z4': ['UC9V3Y3_uzU5e-usObb6IE1w', 'JP'],
  '01G8WAJSVZX9Q82EBPK0FQR02A': ['UCllKI7VjyANuS1RXatizfLQ', 'JP'],
  '01G8WAJSW2EDPRY2GNMF6SW9XT': ['UCb6ObE-XGCctO3WrjRZC-cw', 'JP'],
  '01G8WAJSWAV634NTXW2PZCNFB1': ['UCS-XXTgVkotkbkDnGEprXpg', 'JP'],
  '01G8WAJTQW0KE7E574QB1G16F9': ['UCmZ1Rbthn-6Jm_qOGjYsh5A', 'JP'],
  '01G8WAJTQYZ5E72EZBFAKBEWV9': ['UCGw7lrT-rVZCWHfdG9Frcgg', 'JP'],
  '01G8WAJTR3F3VWR2FJX6MAAPG2': ['UC_82HBGtvwN1hcGeOGHzUBQ', 'JP'],
  '01G8WAJTR4H7ZT9C7GJ8PBZA1N': ['UCkngxfPbmGyGl_RIq4FA3MQ', 'JP'],
  '01G8WAJTRBGQS66D1R3ABP2817': ['UCRqBKoKuX30ruKAq05pCeRQ', 'JP'],
  '01G8WAJTRQGE9DVPN746Q8DT17': ['UC8Snw5i4eOJXEQqURAK17hQ', 'JP'],
  '01G8WAJTS67CS4G1X6RJKMWVX9': ['UCMzVa7B8UEdrvUGsPmSgyjA', 'JP'],
  '01G8WAJTS7BBZTAJAJ6J686B4W': ['UCUtKkGKef8BYMs3h-3zQm9A', 'KR'],
  '01G8WAJTSCTJFCPGWT3Z82SHNR': ['UCClwIqTUn5LDpFucHyaAhHg', 'KR'],
  '01G8WAJVFC0PNQ6V79JN7B6Z3V': ['UC7hffDQLKIEG-_zoAQkMIvg', 'KR'],
  '01G8WAJVFDN6YA2D1NJC5MC5M0': ['UCnzZmBOSrQf2wDBbnsDajVw', 'KR'],
  '01G8WAJW71EZZWTDYYSF3Q4FB8': ['UCu-J8uIXuLZh16gG-cT1naw', 'EN'],
  '01G8WAJW75KFFZEGGMTAR595QC': ['UCIeSUTOTkF9Hs7q3SGcO-Ow', 'EN'],
  '01G8WAJW76E325QT7ZG8MA47Y5': ['UCeGendL8CO5RkffB6IFwHow', 'KR'],
  '01G8WAJW7F85DNVVBYHCH9CJX1': ['UCgmFrRcyH7d1zR9sIVQhFow', 'JP'],
  '01G8WAJW7J2CMSSJ5AZHJN56T3': ['UCRm6lqtdxs_Qo6HeL-SRQ-w', 'JP'],
  '01G8WAJW7MMNN9540MSFTVPMXE': ['UC-6rZgmxZSIbq786j3RD5ow', 'JP'],
  '01G8WAJWZJ4R84HNWFTKWFEZGJ': ['UCrhhJPNsOqzNIkUfTABoSpg', 'KR'],
  '01G8WAJWZKY0RNKKDRZ36DAA70': ['UCX88Pe54pxbJDSGIyGrzNdg', 'KR'],
  '01G8WAJWZWRWH65PNPS42V7MKS': ['UCckdfYDGrjojJM28n5SHYrA', 'EN'],
  '01G8WAJWZYY7FWK2SZBSQ6Q9EW': ['UCG0rzBZV_QMP4MtWg6IjhEA', 'EN'],
  '01G8WAJX04C3JJCMN72RV90A5E': ['UCuuAb_72QzK0M1USPMEl1yw', 'EN'],
  '01G8WAJX077C7Q27YWDYGRG0MR': ['UCQ1zGxHrfEmmW4CPpBx9-qw', 'EN'],
  '01G8WAJX0CC4EERH3N3892EWDP': ['UCe22Bcwd_GCpTjLxn83zl7A', 'JP'],
  '01G8WAJX0FCZTMFCT2Z8QXPE6H': ['UCgIfLpQvelloDi8I0Ycbwpg', 'JP'],
  '01G91FC67W6SX0H6XGD755823F': ['UCwaS8_S7kMiKA3izlTWHbQg', 'EN'],
  '01G91FC68CKC686MAWNVPCG0JM': ['UCN68LoM3khS4gdBMiWJO8WA', 'EN'],
  '01G91FC68HSV6DPXZD4BXRQV3C': ['UCKu59gTZ_rdEmerdx5rV4Yg', 'EN'],
  '01G91FC68NJ0D1CZQW245BW1YE': ['UCFgXWZOUZA2oYHNr6qDmsTQ', 'EN'],
  '01G91FC68VYEECR6E8436Z5A85': ['UC4l9gz3q65lTBFfFtW5LLeA', 'JP'],
  '01G91FC68Z670XC65FV80R56K4': ['UCC7rRD6P7RQcx0hKv9RQP4w', 'JP'],
  '01G91FC694C7XWS13DYN72MC1Q': ['UC5dJFf4m-mEcoyJRfhBljoA', 'JP'],
  '01GHAYG7HPMZC2ZQVJ1T68R3C0': ['UCX7YkU9nEeaoZbkVLVajcMg', 'JP'],
  '01GKJSEBF00HX5796AQ86DEM05': ['UCO8WcDsF5znr-qsXlzZNpqg', 'EN'],
  '01GKJSEBF3Y7Y9MWMWWRRVFHDX': ['UChKXd7oqD18qiIYBoRIHTlw', 'EN'],
  '01GPWBQTN1B3693QX8ER687CXQ': ['UCtLfA_qUqCJtjXJM2ZR_keg', 'JP'],
  '01GPWBQTN5PD347FAY62XN8Z0V': ['UCivwPlOp0ojnMPZj5pNOPPA', 'JP'],
  '01GPWBQTN9QYEQKNWRH1JANRBK': ['UCWRPqA0ehhWV4Hnp27PJCkQ', 'JP'],
  '01GPWBQTNFX48WX683YMX73PHC': ['UCUP8TmlO7NNra88AMqGU_vQ', 'JP'],
  '01GPWBQTNKFBFB7ZJYJMPJ7EY0': ['UCiA-trSZfB0i92V_-dyDqBw', 'JP'],
  '01GWR7RP4AFNX8SSNVDEZ72EYQ': ['UCambvP8yxNDot4FzQc9cgiw', 'JP'],
  '01GWR7RP4D1E9Z0604Y4CJ8GWX': ['UC1vawzfbCnRpHT9SJ5pHlHw', 'JP'],
  '01GWR7RP4GBQEQQVNA5XCD6V0E': ['UCy8P3o5XlMpJGQY4WugzdNA', 'JP'],
  '01GYXR7B1WM8B7PKDN3FGCA0H8': ['UCz89MGFBrAqwJ5xMr5weSuA', 'JP'],
  '01GYXR7B1YT2YDPXZZDRKRFK7F': ['UC6WFKwYptsxVue56Lx218vg', 'JP'],
  '01GYXR7B2HQKN75XMK2SXBAS4A': ['UChdY64fJb14Nfnbs8EGdQig', 'JP'],
  '01H3G6DPE92AHKYMVZJNW6RNS6': ['UCKpKC3M5fkcEvtOr06dmYlA', 'EN'],
  '01H3G6DPEDMCV72B1GM1GFJDRH': ['UCpYf6C9QsP_BRf97vLuXlIA', 'EN'],
  '01H3G6DPEJ012FB8FAM633KTMY': ['UCK9l6rTwU3hiSZijIMq51Gw', 'EN'],
  '01HFQXJKKP85SMP4VYDW46K3B5': ['UCFtyinR2ZdvKK_Xgy07qXUg', 'JP'],
  '01HFQXJKKV5XFWB7AQS5E7X1PY': ['UCnbJ8LTbHrsRgqkxwJXCU8w', 'JP'],
  '01HFQXJKM0SKFRA8HTJ1EXC4EY': ['UC7_MFM9b8hp5kuTSpa8WyOQ', 'JP'],
  '01HRRYT59FTFFVPXEBDRYD3EJA': ['UC8SJPcLpIM3x8RdBJFfiluw', 'JP'],
  '01HYC7QPFYEB8ZKRWZ5WMZPRXJ': ['UCQYwIUCLqFoin7lHKmePjJw', 'EN'],
  '01HYC7QPG3GM2KVPRVQJ8SZZFG': ['UCIzZDiilcPv0wim_MbuizFA', 'EN'],
  '01J0QW5BFX324FPM0W0CXKD6JV': ['UCyJOgJhgfoVRpFjsBCUmuvg', 'JP'],
  '01J0QW5BG6QXPA6J8Z7KKR8EEH': ['UCkhViRjLUKgIcVpar9JiNrw', 'JP'],
  '01J0QW5BGF59K1TSZ6CHA8ENRF': ['UCzNXpqpdvlibmNc1JpM1o4g', 'JP'],
  '01J0QW5BGWF7XCV4R68NERW764': ['UCzsCWYuvPUky3-DKzphYbEw', 'JP'],
  '01J0QW5BHB36AQW3DB3XFGRMQX': ['UCiJ_Um3KbfF19NzkDYLzZVQ', 'JP'],
  '01J55G0WCD5PMQAY66WJW9459Q': ['UCpjypWF_wNRs9_TrjjWngpQ', 'JP'],
  '01J55G0WCRH0M3P8BPD58PSMTX': ['UCw-kTlPnZYSHhlGMFJ17Znw', 'JP'],
  '01J55G0WCXJPDGW97PYD00FC9V': ['UC0xry7czPasj1wPxR8L0MZg', 'JP'],
  '01J55G0WD2Y1MPTVPJGSH6K1HM': ['UCtC3B1n4XMiJmrDtu1Ni5qw', 'JP'],
  '01J6CCJAKP4A0FG6H1796JPS68': ['UCNRh9kkByBTYLo0IJupnAug', 'JP'],
  '01J6CCJAKYVKCSMDD5J7B5QJTW': ['UCwi4P78SVunSYAGrvC9aKcw', 'JP'],
  '01JP69YHDS10D6F48ME1G9N579': ['UCEFOogmvTTcCaO8Qe0I8-tg', 'EN'],
  '01JP69YHDVGWFYGSFVVDECJRV7': ['UCCugV2RWXqJMjVVQl_Yh4TQ', 'EN'],
  '01JP69YHDYYNEDNBHFX4H370G9': ['UClMYGvekJOb51eBOCK-d4Dw', 'EN'],
  '01K2KXFY6MEBWYTJ6RCCQ9XC7R': ['UCBjcx01rZwPDuUPzWLTsZVA', 'JP'],
  '01K2KXFYBRPP6JXHBK9DACQSWX': ['UCaAu0DXNSPXCZPg6iHVwRVw', 'JP'],
  '01K2KXFYP8XQZY8EQP25NXG87Y': ['UCIq2HwA2iBOso7ar4VuU-TA', 'JP'],
  '01K5BBDKSXG9EHKHWVJ2Q624B7': ['UCHVSA2OScyef9W7OwPGgJ9w', 'JP'],
  '01K5BBDKT06PYR7XRM1A4E3BYX': ['UCcYrL_GQe8X8K2ARhw_Syww', 'JP'],
  '01K5BBDKT369X464SB6P2806Z2': ['UCcswLVd6KGBf5mIdzeO83bA', 'JP'],
  '01KCK6S0VTQV71Q21XGYFB2EPY': ['UC_a1ZYZ8ZTXpjg9xUY9sj8w', 'JP'],
  '01KG4FVDPPWQ4ASE5406SCM715': ['UCGLS7BOgNa6c03r7VYacblw', 'JP'],
  '01KG4FVDPQYBQ8RFT6K2ZNRBTA': ['UCam_xf14FPFsRshFTj4wkHw', 'JP'],
  '01KPJFMWC44W2Q5BBFDQ5B37SD': ['UC_4QF0dL-9XI9VajsNkMtmQ', 'JP'],
  '01KPJFMWCHTXXJE849ZKZZH9GV': ['UC9HYkiQZ1_b3J_F8gc12eaA', 'JP'],
  '01KPJFMWCQEDXC3T1KCV7TEFH4': ['UC5Qv2tPOI38OcnqOdUKkn7Q', 'JP'],
  '01KPJFMWCXFRBDKGANZGEF7K68': ['UCGGIGlgxXoVu1ZzbQ2XBxqQ', 'JP'],
  '01KPJFMWD39J2EM4MZ4SQK5DGB': ['UCzcuYIyP-1YcXC96t9J5yWQ', 'JP'],
  '01KPJFMWD9JNZHB4G91GWQXTP0': ['UCFimqykDM5g9a5KxlW_e7ZQ', 'JP'],
  '01KXMB087MYHGW7SSENBE0AJDW': ['UCGGIGlgxXoVu1ZzbQ2XBxqQ', 'JP'],
  '01KXMRQSXKZ9301K78FTCF6BW9': ['UCV5ZZlLjk5MKGg3L0n0vbzw', 'JP'],
  '01KXMRQT1ADG73B92SSMNKACFP': ['UCIG9rDtgR45VCZmYnd-4DUw', 'JP'],
  '01KXMSWDWRSQBYGPM24XQMHRZ2': ['UCIzZDiilcPv0wim_MbuizFA', 'EN'],
  '01KY1YKT3YNPSEKFSEAEER4SCE': ['UCa1HO5wU6csVDePt9EPYqmA', 'JP'],
  '01KY1YKT43AYDCCE861JJVDPZN': ['UCIxiVz8JLYTMXexmLh92S6A', 'JP'],
  '01M117DXMSMQDDX3HAY5WBG2P4': ['UCM1pPyAoHMn56Dyk8HBhdSg', 'JP'],
  '01M117DXN3XR2J6NVAQPFR3QMM': ['UCxTIuegV_Vqx11ctdeezPRQ', 'JP'],
  '01M8E3RVR69B090S92DGQ32XTT': ['UCOlST3jJKEG3RIf_MYha58Q', 'JP'],
};

class UserError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function corsHeaders(env) {
  return {
    'Access-Control-Allow-Origin': (env && env.ALLOW_ORIGIN) || '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

function json(body, status, env, extra) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(env),
      ...(extra || {}),
    },
  });
}

function fail(err, env) {
  const status = err && err.status ? err.status : 500;
  return json({
    ok: false,
    error: {
      code: (err && err.code) || 'internal_error',
      message: (err && err.message) || '알 수 없는 오류',
    },
  }, status, env);
}

/* ── 입력 해석 ───────────────────────────────────────────── */

function parseTarget(params) {
  const q = (params.get('q') || '').trim();
  const cid = (params.get('channelId') || '').trim();
  const url = (params.get('url') || '').trim();
  let raw = cid || q || url;
  if (!raw) throw new UserError(400, 'missing_query', 'q=@handle 또는 channelId=UC... 또는 url=... 중 하나가 필요합니다.');

  // 유튜브 주소면 경로만 뽑는다
  if (/^https?:\/\//i.test(raw)) {
    let u;
    try { u = new URL(raw); } catch (e) { throw new UserError(400, 'bad_url', '주소를 읽을 수 없습니다.'); }
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    if (!/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(host)) {
      throw new UserError(400, 'not_youtube', '유튜브 주소가 아닙니다.');
    }
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] === 'channel' && parts[1]) return { kind: 'id', value: parts[1] };
    if (parts[0] && parts[0].startsWith('@')) return { kind: 'handle', value: parts[0] };
    if (parts[0] === 'c' && parts[1]) return { kind: 'legacy', value: parts[1] };
    if (parts[0] === 'user' && parts[1]) return { kind: 'legacy', value: parts[1] };
    // /watch?v=... 처럼 채널을 알 수 없는 주소
    throw new UserError(400, 'no_channel_in_url', '이 주소에는 채널 정보가 없습니다. 채널 홈 주소(@핸들)를 넣어주세요.');
  }

  if (/^UC[\w-]{22}$/.test(raw)) return { kind: 'id', value: raw };
  if (raw.startsWith('@')) return { kind: 'handle', value: raw };
  // @ 없이 온 핸들도 그대로 시도(핸들 → 채널 ID 순)
  if (/^[\w.\-]{3,60}$/.test(raw)) return { kind: 'handle', value: raw };
  throw new UserError(400, 'bad_query', '채널 핸들(@name)이나 채널 ID(UC...)로 넣어주세요.');
}

/* ── YouTube 호출 ────────────────────────────────────────── */

async function ytGet(env, path, params) {
  const key = env && env.YT_API_KEY;
  if (!key) throw new UserError(500, 'no_api_key', '서버에 YT_API_KEY 가 설정되지 않았습니다.');
  const usp = new URLSearchParams(params);
  const res = await fetch(`${YT}/${path}?${usp.toString()}`, {
    headers: { 'x-goog-api-key': key, 'Accept': 'application/json' },
  });
  let data = null;
  try { data = await res.json(); } catch (e) { /* 아래에서 처리 */ }
  if (!res.ok) {
    const e = (data && data.error) || {};
    const reason = (e.errors && e.errors[0] && e.errors[0].reason) || e.status || `http_${res.status}`;
    let msg = e.message || `YouTube API 오류 (${res.status})`;
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
      msg = '오늘의 YouTube API 무료 할당량을 다 썼습니다. 내일(태평양시간 자정) 다시 시도해 주세요.';
    } else if (reason === 'keyInvalid' || reason === 'badRequest' && /API key/i.test(msg)) {
      msg = 'API 키가 올바르지 않습니다. 서버의 YT_API_KEY 를 확인해 주세요.';
    } else if (reason === 'ipRefererBlocked' || reason === 'forbidden') {
      msg = 'API 키 제한 때문에 이 서버에서 호출할 수 없습니다. 키 제한을 "없음" 또는 YouTube Data API v3 로 두고 IP 제한은 비워 주세요.';
    }
    throw new UserError(res.status === 404 ? 404 : (res.status === 403 ? 429 : 502), reason, msg);
  }
  return data || {};
}

async function resolveChannel(env, target) {
  const part = 'snippet,contentDetails';
  let data = null;

  if (target.kind === 'id') {
    data = await ytGet(env, 'channels', { part, id: target.value, maxResults: 1 });
  } else if (target.kind === 'handle') {
    const handle = target.value.startsWith('@') ? target.value : '@' + target.value;
    data = await ytGet(env, 'channels', { part, forHandle: handle, maxResults: 1 });
    if (!(data.items && data.items.length)) {
      data = await ytGet(env, 'channels', { part, forUsername: handle.replace(/^@/, ''), maxResults: 1 });
    }
    if (!(data.items && data.items.length)) {
      // 마지막 수단: 검색(100 units). 핸들 대소문자·특수문자 차이를 흡수한다.
      const s = await ytGet(env, 'search', {
        part: 'snippet', type: 'channel', q: handle, maxResults: 1,
      });
      const cid = s.items && s.items[0] && s.items[0].id && s.items[0].id.channelId;
      if (cid) data = await ytGet(env, 'channels', { part, id: cid, maxResults: 1 });
    }
  } else {
    // /c/이름, /user/이름 (옛 주소)
    data = await ytGet(env, 'channels', { part, forUsername: target.value, maxResults: 1 });
    if (!(data.items && data.items.length)) {
      const s = await ytGet(env, 'search', { part: 'snippet', type: 'channel', q: target.value, maxResults: 1 });
      const cid = s.items && s.items[0] && s.items[0].id && s.items[0].id.channelId;
      if (cid) data = await ytGet(env, 'channels', { part, id: cid, maxResults: 1 });
    }
  }

  const ch = data && data.items && data.items[0];
  if (!ch) throw new UserError(404, 'channel_not_found', '채널을 찾지 못했습니다. 핸들이나 주소를 확인해 주세요.');
  const uploads = (ch.contentDetails && ch.contentDetails.relatedPlaylists && ch.contentDetails.relatedPlaylists.uploads) || '';
  if (!uploads) throw new UserError(404, 'no_uploads', '이 채널의 업로드 목록을 열 수 없습니다.');
  return {
    id: ch.id,
    title: (ch.snippet && ch.snippet.title) || '',
    handle: (ch.snippet && ch.snippet.customUrl) || '',
    description: (ch.snippet && ch.snippet.description) || '',
    thumbnail: (ch.snippet && ch.snippet.thumbnails && (ch.snippet.thumbnails.medium || ch.snippet.thumbnails.default) || {}).url || '',
    uploads,
  };
}

/* ── 시간·길이 정리 ───────────────────────────────────────── */

function kst(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  // 한국은 연중 UTC+9 고정(서머타임 없음) — Intl 없이 계산해 어디서나 같은 결과
  const k = new Date(d.getTime() + 9 * 3600 * 1000);
  const p = n => String(n).padStart(2, '0');
  const date = `${k.getUTCFullYear()}-${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())}`;
  const time = `${p(k.getUTCHours())}:${p(k.getUTCMinutes())}`;
  const secs = `${time}:${p(k.getUTCSeconds())}`;
  return { date, time, iso: `${date}T${secs}+09:00` };
}

function isoDurationToSec(d) {
  if (!d) return 0;
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(d);
  if (!m) return 0;
  return (Number(m[1] || 0) * 86400) + (Number(m[2] || 0) * 3600) + (Number(m[3] || 0) * 60) + Math.round(Number(m[4] || 0));
}

function secToHms(sec) {
  if (!sec || sec < 0) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/* ── Holodex 정리 ─────────────────────────────────────────── */

function hxBranch(suborg) {
  const s = suborg || '';
  if (/EN(\s|$)/.test(s)) return 'EN';
  if (/KR(\s|$)/.test(s)) return 'KR';
  return 'JP';
}

function hxItem(v) {
  const ch = v.channel || {};
  return {
    id: v.id || '',
    title: String(v.title || '').trim(),
    chId: ch.id || v.channel_id || '',
    chName: String(ch.name || '').replace(/【[^】]*】/g, '').trim(),
    views: Math.max(0, Number(v.live_viewers) || 0),
    start: v.start_scheduled || '',       // 예정 시각(UTC ISO)
    actual: v.start_actual || '',         // 실제 시작(UTC ISO)
    status: v.status || '',
    type: v.type || '',
    branch: hxBranch(ch.suborg),
    photo: ch.photo || '',
    org: ch.org || '',
  };
}

async function fetchWithTimeout(url, options, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...(options || {}), signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function hxGet(env, path, params) {
  const key = env && env.HOLODEX_API_KEY;
  if (!key) throw new UserError(500, 'no_api_key', '서버에 HOLODEX_API_KEY 가 설정되지 않았습니다.');
  const usp = new URLSearchParams(params);
  let res;
  try {
    res = await fetchWithTimeout(`${HOLODEX}/${path}?${usp.toString()}`, {
      headers: { 'X-APIKEY': key, 'Accept': 'application/json' },
    }, HOLODEX_TIMEOUT_MS);
  } catch (e) {
    throw new UserError(504, 'holodex_timeout', 'Holodex 응답이 없습니다.');
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* 아래에서 처리 */ }
  if (!res.ok) {
    const msg = (data && (data.message || data.error)) || `Holodex API 오류 (${res.status})`;
    throw new UserError(res.status === 429 ? 429 : 502, 'holodex_error', String(msg));
  }
  return Array.isArray(data) ? data : [];
}

/* 니지산지 공식 스케줄을 읽어 홀덱스와 같은 모양(live·upcoming)으로 만든다. */
function nijiVideoId(url) {
  const m = /(?:youtube\.com\/(?:watch\?[^#]*?\bv=|live\/|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(String(url || ''));
  return m ? m[1] : '';
}

async function fetchNijisanjiLive(hours) {
  let res;
  try {
    res = await fetchWithTimeout(NIJISANJI_STREAMS, {
      headers: { 'Accept': 'text/html,application/xhtml+xml', 'User-Agent': 'Mozilla/5.0 (compatible; archive-web/1.0)' },
    }, NIJISANJI_TIMEOUT_MS);
  } catch (e) {
    throw new UserError(504, 'nijisanji_timeout', '니지산지 공식 스케줄에 연결하지 못했습니다.');
  }
  if (!res.ok) throw new UserError(502, 'nijisanji_error', `니지산지 공식 스케줄 오류 (${res.status})`);
  const html = await res.text();
  const m = /<script[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new UserError(502, 'nijisanji_parse', '니지산지 공식 스케줄 형식을 읽지 못했습니다.');
  let data = null;
  try { data = JSON.parse(m[1]); } catch (e) { throw new UserError(502, 'nijisanji_parse', '니지산지 공식 스케줄을 해석하지 못했습니다.'); }
  const streams = data && data.props && data.props.pageProps && data.props.pageProps.streams;
  if (!Array.isArray(streams)) throw new UserError(502, 'nijisanji_parse', '니지산지 공식 스케줄에 방송 목록이 없습니다.');

  const now = Date.now();
  const until = now + hours * 3600 * 1000;
  const live = [], upcoming = [];
  const seen = new Set();
  for (const s of streams) {
    if (!s || s.platform !== 'youtube') continue;   // 트위치 방송은 앱이 열 수 없다
    const id = nijiVideoId(s.url);
    if (!id || seen.has(id)) continue;
    const startMs = Date.parse(s['start-at'] || '');
    if (!Number.isFinite(startMs)) continue;
    const endMs = Date.parse(s['end-at'] || '');
    const onAir = s.status === 'on_air';
    if (onAir) {
      if (Number.isFinite(endMs) && endMs < now - 5 * 60 * 1000) continue;   // 끝난 방송
    } else {
      if (startMs <= now - 10 * 60 * 1000 || startMs > until) continue;
      if (Number.isFinite(endMs) && endMs < now) continue;
    }
    seen.add(id);
    const ch = s.channel || {};
    const name = String(ch.name || '');
    const mapping = NIJI_CHANNELS[ch.id];
    const item = {
      id,
      title: String(s.title || '').trim(),
      chId: mapping ? mapping[0] : '',
      chName: name.replace(/【[^】]*】/g, '').trim() || name.trim(),
      views: 0,                                  // 공식 스케줄에는 시청자 수가 없다
      start: new Date(startMs).toISOString(),
      actual: '',
      status: onAir ? 'live' : 'upcoming',
      type: 'stream',
      branch: mapping ? mapping[1] : (/NIJISANJI\s*EN/i.test(name) ? 'EN' : 'JP'),
      photo: ch['thumbnail-url'] || '',
      org: 'Nijisanji',
      source: 'nijisanji',
    };
    if (onAir) live.push(item); else upcoming.push(item);
  }
  live.sort((a, b) => String(a.start).localeCompare(String(b.start)));
  upcoming.sort((a, b) => String(a.start).localeCompare(String(b.start)));
  return { live, upcoming };
}

/* /holodex/live?org=Nijisanji&hours=24&limit=50
   → 지금 생방 + 지정 시간(기본 24시간) 안에 시작하는 예정만, 90초 캐시.
   1순위 Holodex(4.5초 안에 응답 없으면 바로 넘어감), 2순위 니지산지 공식 스케줄. */
async function handleHolodex(params, env) {
  const org = (params.get('org') || 'Nijisanji').trim();
  const hours = Math.min(72, Math.max(1, Number(params.get('hours')) || 24));
  const limit = Math.min(100, Math.max(1, Number(params.get('limit')) || HOLODEX_DEFAULT_LIMIT));

  const url = new URL(`https://archive-yt-proxy/holodex/live?org=${encodeURIComponent(org)}&hours=${hours}&limit=${limit}`);
  const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
  const cacheKey = new Request(url.toString(), { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const res = new Response(hit.body, hit);
      res.headers.set('X-Archive-Cache', 'HIT');
      Object.entries(corsHeaders(env)).forEach(([k, v]) => res.headers.set(k, v));
      return res;
    }
  }

  const now = Date.now();
  const until = now + hours * 3600 * 1000;

  // 홀덱스가 최근에 실패한 기억이 있으면 다시 기다리지 않고 바로 폴백
  const downKey = new Request('https://archive-yt-proxy/__holodex_down__');
  let holodexDown = false;
  if (cache) { try { holodexDown = !!(await cache.match(downKey)); } catch (e) { /* 무시 */ } }

  let hx = null;
  if (!holodexDown) {
    try {
      const [liveRaw, upRaw] = await Promise.all([
        hxGet(env, 'live', { org, limit: String(limit) }),
        hxGet(env, 'live', { org, status: 'upcoming', limit: String(Math.max(limit, 50)) }),
      ]);

      const live = liveRaw
        .map(hxItem)
        .filter(v => v.id && v.status === 'live' && v.type !== 'placeholder')
        .sort((a, b) => b.views - a.views);

      const upcoming = upRaw
        .map(hxItem)
        .filter(v => {
          if (!v.id || v.status !== 'upcoming' || v.type === 'placeholder') return false;
          const t = Date.parse(v.start);
          return Number.isFinite(t) && t > now - 10 * 60 * 1000 && t <= until;   // 24시간 뒤 프리챗·예정표는 뺀다
        })
        .sort((a, b) => String(a.start).localeCompare(String(b.start)));

      if (live.length || upcoming.length) hx = { live, upcoming };
    } catch (e) {
      hx = null;
      if (cache) {
        try { await cache.put(downKey, new Response('down', { headers: { 'Cache-Control': `max-age=${HOLODEX_DOWN_TTL}` } })); } catch (e2) { /* 무시 */ }
      }
    }
  }

  let body;
  if (hx) {
    body = {
      ok: true,
      org,
      hours,
      source: 'holodex',
      fetchedAt: new Date(now).toISOString(),
      counts: { live: hx.live.length, upcoming: hx.upcoming.length },
      live: hx.live,
      upcoming: hx.upcoming,
    };
  } else {
    if (org.toLowerCase() !== 'nijisanji') {
      throw new UserError(502, 'holodex_unavailable', 'Holodex에 연결하지 못했고 이 org 의 폴백은 없습니다.');
    }
    const fb = await fetchNijisanjiLive(hours);
    body = {
      ok: true,
      org,
      hours,
      source: 'nijisanji',
      fetchedAt: new Date(now).toISOString(),
      counts: { live: fb.live.length, upcoming: fb.upcoming.length },
      live: fb.live,
      upcoming: fb.upcoming,
    };
  }
  const res = json(body, 200, env, {
    'Cache-Control': `public, max-age=${HOLODEX_TTL}`,
    'X-Archive-Live-Source': body.source,
  });
  if (cache) { try { await cache.put(cacheKey, res.clone()); } catch (e) { /* 캐시 실패는 무시 */ } }
  return res;
}

/* /video?id=VMwvWlmcRKY 또는 /video?ids=a,b
   → 일정(schedules.json)에 걸린 유튜브 영상이 지금 생방·프리미어인지, 끝났으면
   실제 길이(durationSec)가 얼마인지 YouTube Data API(videos)로 확인한다.
   60초 캐시. 한 번에 50개까지. */
function videoIdsOf(params){
  const raw = `${params.get('ids') || ''},${params.get('id') || ''}`;
  const out = [];
  raw.split(',').map(s => s.trim()).filter(Boolean).forEach(id => {
    if (/^[A-Za-z0-9_-]{11}$/.test(id) && !out.includes(id)) out.push(id);
  });
  return out.slice(0, 50);
}

async function handleVideo(params, env){
  const ids = videoIdsOf(params);
  if (!ids.length) throw new UserError(400, 'missing_video', 'id=... 또는 ids=a,b (11자 유튜브 영상 ID) 가 필요합니다.');
  const sorted = ids.slice().sort();
  const cacheUrl = `https://archive-yt-proxy/video?ids=${sorted.join(',')}`;
  const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
  const cacheKey = new Request(cacheUrl, { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const res = new Response(hit.body, hit);
      res.headers.set('X-Archive-Cache', 'HIT');
      Object.entries(corsHeaders(env)).forEach(([k, v]) => res.headers.set(k, v));
      return res;
    }
  }

  const r = await ytGet(env, 'videos', { part: 'snippet,contentDetails,liveStreamingDetails', id: ids.join(',') });
  const byId = new Map();
  (r.items || []).forEach(v => {
    const sn = v.snippet || {};
    const cd = v.contentDetails || {};
    const ls = v.liveStreamingDetails || {};
    const liveStatus = sn.liveBroadcastContent || 'none';   // live | upcoming | none
    byId.set(v.id, {
      id: v.id,
      title: String(sn.title || '').trim(),
      chId: sn.channelId || '',
      chName: String(sn.channelTitle || '').trim(),
      status: liveStatus === 'live' ? 'live' : (liveStatus === 'upcoming' ? 'upcoming' : 'past'),
      liveStatus,
      isLive: liveStatus === 'live',
      start: ls.actualStartTime || ls.scheduledStartTime || '',
      scheduledStartTime: ls.scheduledStartTime || '',
      actualStartTime: ls.actualStartTime || '',
      actualEndTime: ls.actualEndTime || '',
      durationSec: isoDurationToSec(cd.duration),
      durationIso: cd.duration || '',
    });
  });
  const videos = ids.map(id => byId.get(id)).filter(Boolean);
  const missing = ids.filter(id => !byId.has(id));
  const body = { ok: true, fetchedAt: new Date().toISOString(), videos, missing };
  const res = json(body, 200, env, { 'Cache-Control': `public, max-age=${VIDEO_TTL}` });
  if (cache) { try { await cache.put(cacheKey, res.clone()); } catch (e) { /* 캐시 실패는 무시 */ } }
  return res;
}

/* ── X(트위터) 트윗 한 건 ──────────────────────────────── */
const FXT = 'https://api.fxtwitter.com';
const X_TTL = 600;              // 초 — 트윗 본문은 잘 안 바뀐다

function xTweetId(params) {
  const raw = (params.get('id') || params.get('url') || params.get('tweet') || '').trim();
  if (!raw) throw new UserError(400, 'missing_tweet', 'id=... 또는 url=https://x.com/.../status/... 중 하나가 필요합니다.');
  if (/^\d{6,25}$/.test(raw)) return raw;
  let u;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw); } catch (e) { throw new UserError(400, 'bad_url', '트윗 주소를 읽을 수 없습니다.'); }
  const host = u.hostname.replace(/^www\./i, '').toLowerCase();
  if (!/(^|\.)(x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com)$/.test(host)) {
    throw new UserError(400, 'not_x', 'X(트위터) 주소가 아닙니다.');
  }
  const m = u.pathname.match(/\/status(?:es)?\/(\d{6,25})/);
  if (!m) throw new UserError(400, 'no_tweet_id', '이 주소에는 트윗 번호가 없습니다.');
  return m[1];
}

/* 트위터 이미지 주소 크기만 바꾼다 (?name=small|medium|large|orig) */
function xImg(url, size) {
  if (!url) return '';
  try {
    const u = new URL(url);
    u.searchParams.set('name', size);
    return u.toString();
  } catch (e) { return url; }
}

function xPhotosOf(m) {
  const list = (m && (m.photos || m.all)) || [];
  return list.filter(x => x && x.type === 'photo' && x.url).map(x => x.url);
}

function xQuoteOf(q) {
  if (!q || !q.id) return null;
  const a = q.author || {};
  const photos = xPhotosOf(q.media).map(u => xImg(u, 'small'));
  return {
    id: String(q.id),
    url: q.url || '',
    author: String(a.name || '').trim(),
    handle: String(a.screen_name || '').trim(),
    text: String(q.text || '').trim(),
    photo: photos[0] || '',
  };
}

async function handleXTweet(params, env) {
  const id = xTweetId(params);
  const url = new URL(`https://archive-yt-proxy/x/tweet?id=${id}`);
  const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
  const cacheKey = new Request(url.toString(), { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const res = new Response(hit.body, hit);
      res.headers.set('X-Archive-Cache', 'HIT');
      Object.entries(corsHeaders(env)).forEach(([k, v]) => res.headers.set(k, v));
      return res;
    }
  }

  let r = null;
  try {
    r = await fetch(`${FXT}/i/status/${id}`, { headers: { 'Accept': 'application/json', 'User-Agent': 'archive-web/1.0' } });
  } catch (e) {
    throw new UserError(502, 'x_fetch_failed', '트윗을 가져오지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
  let data = null;
  try { data = await r.json(); } catch (e) { /* 아래에서 처리 */ }
  if (!r.ok || !data || !data.tweet) {
    const st = (data && data.code) || r.status;
    if (st === 404) throw new UserError(404, 'tweet_not_found', '트윗을 찾지 못했습니다. 삭제·비공개 트윗일 수 있어요.');
    throw new UserError(502, 'x_api_error', `트윗을 가져오지 못했습니다. (${st || r.status})`);
  }

  const t = data.tweet;
  const a = t.author || {};
  const media = t.media || null;
  const k = kst(new Date((t.created_timestamp || 0) * 1000).toISOString());
  const photos = xPhotosOf(media);
  const videos = (media && media.videos) || [];
  const vid = videos[0] || null;

  const body = {
    ok: true,
    id: String(t.id || id),
    url: t.url || `https://x.com/i/status/${id}`,
    author: String(a.name || '').trim(),
    handle: String(a.screen_name || '').trim(),
    avatar: String(a.avatar_url || ''),
    date: k ? k.date : '',
    time: k ? k.time : '',
    datetime: k ? k.iso : '',
    text: String(t.text || '').trim(),
    lang: t.lang || '',
    photos: photos.map(u => xImg(u, 'large')),
    photoFull: photos.map(u => xImg(u, 'orig')),
    videoThumb: vid ? String(vid.thumbnail_url || '') : '',
    videoUrl: vid ? String(vid.url || '') : '',
    hasMedia: !!(photos.length || vid),
    quote: xQuoteOf(t.quote),
    fetchedAt: new Date().toISOString(),
  };

  const res = json(body, 200, env, { 'Cache-Control': `public, max-age=${X_TTL}` });
  if (cache) { try { await cache.put(cacheKey, res.clone()); } catch (e) { /* 캐시 실패는 무시 */ } }
  return res;
}

/* ── 본체 ────────────────────────────────────────────────── */

async function handleRequest(request, env) {
  const url = new URL(request.url);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(env) });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return json({ ok: false, error: { code: 'method_not_allowed', message: 'GET 만 지원합니다.' } }, 405, env, { Allow: 'GET, OPTIONS' });
  }

  const params = url.searchParams;

  // X(트위터) 트윗 한 건 — fxtwitter를 서버에서 대신 부른다
  if (/\/x\/tweet\/?$/.test(url.pathname) || params.get('tweet') || params.get('tw')) {
    try {
      return await handleXTweet(params, env);
    } catch (e) {
      return fail(e, env);
    }
  }

  // Holodex 생방·예정 — 키는 서버 시크릿(HOLODEX_API_KEY)으로만 쓴다
  if (/\/holodex\/live\/?$/.test(url.pathname)) {
    try {
      return await handleHolodex(params, env);
    } catch (e) {
      return fail(e, env);
    }
  }

  // 일정에 걸린 유튜브 영상의 생방 상태·길이 — 키는 서버 시크릿(YT_API_KEY)으로만
  if (/\/video\/?$/.test(url.pathname)) {
    try {
      return await handleVideo(params, env);
    } catch (e) {
      return fail(e, env);
    }
  }

  // 상태 확인: 키가 살아있는지만 본다(1 unit)
  if (params.get('health') === '1') {
    try {
      const d = await ytGet(env, 'channels', { part: 'id', id: 'UCqXxS-9x9Ha_UiH6hG4kh5Q', maxResults: 1 });
      return json({ ok: true, apiKey: 'working', sampleChannel: (d.items && d.items[0] && d.items[0].id) || null }, 200, env);
    } catch (e) {
      return fail(e, env);
    }
  }

  // 이미지 프록시: ?img=<유튜브 아바타 URL> — 캔버스로 대표 색을 뽑을 수 있게 CORS 붙여 그대로 돌려준다
  if (params.get('img')) {
    const raw = params.get('img');
    let u;
    try { u = new URL(raw); } catch (e) { return fail(new UserError(400, 'bad_img', '이미지 주소가 올바르지 않습니다.'), env); }
    if (!/^(yt3\.ggpht\.com|yt3\.googleusercontent\.com|lh3\.googleusercontent\.com)$/i.test(u.hostname)) {
      return fail(new UserError(400, 'img_host', '허용되지 않은 이미지 호스트입니다.'), env);
    }
    const r = await fetch(u.toString(), { cf: { cacheTtl: 86400, cacheEverything: true } });
    if (!r.ok) return fail(new UserError(r.status === 404 ? 404 : 502, 'img_fetch', '이미지를 가져오지 못했습니다.'), env);
    const ct = r.headers.get('content-type') || 'image/jpeg';
    if (!/^image\//i.test(ct)) return fail(new UserError(400, 'img_type', '이미지가 아닙니다.'), env);
    return new Response(r.body, {
      headers: { 'Content-Type': ct, 'Cache-Control': 'public, max-age=86400', ...corsHeaders(env) },
    });
  }

  if (!params.get('q') && !params.get('channelId') && !params.get('url')) {
    return json({
      ok: true,
      name: 'archive-yt-proxy',
      usage: {
        handle: '/?q=@KaminagaTaiga',
        channelId: '/?channelId=UCxTIuegV_Vqx11ctdeezPRQ',
        url: '/?url=https://www.youtube.com/@KaminagaTaiga',
        options: { days: `${DEFAULT_DAYS} (기본 = 전체 기간, 최대 3650)`, maxPages: `${DEFAULT_MAX_PAGES} (기본, 1페이지=50개, 최대 24)`, pageToken: '이어받기 토큰(응답의 nextPageToken)' },
        health: '/?health=1',
      },
    }, 200, env);
  }

  const ttl = Math.max(0, Number(env && env.CACHE_TTL ? env.CACHE_TTL : 1800));
  const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
  const cacheKey = new Request(url.toString(), { method: 'GET' });
  if (ttl > 0 && cache) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const res = new Response(hit.body, hit);
      res.headers.set('X-Archive-Cache', 'HIT');
      Object.entries(corsHeaders(env)).forEach(([k, v]) => res.headers.set(k, v));
      return res;
    }
  }

  try {
    const target = parseTarget(params);
    const days = Math.min(3650, Math.max(1, Number(params.get('days')) || DEFAULT_DAYS));
    const maxPages = Math.min(24, Math.max(1, Number(params.get('maxPages')) || DEFAULT_MAX_PAGES));
    const startToken = (params.get('pageToken') || '').trim();

    const channel = await resolveChannel(env, target);
    const now = new Date();
    const from = new Date(now.getTime() - days * 86400000);

    // 1) 업로드 재생목록을 최근 것부터 훑는다 (1 unit / 페이지)
    const found = [];
    const seenIds = new Set();
    let pageToken = startToken;
    let pages = 0;
    let truncated = false;
    let tooOld = false;

    // 재생목록 한 항목을 found 에 넣는다. 이미 있으면 건너뛰고, 기간보다 오래됐으면 'old'.
    const collect = (sn, cd, member) => {
      const vid = cd && cd.videoId;
      if (!vid || seenIds.has(vid)) return '';
      const s = sn || {};
      const title = s.title || '';
      if (title === 'Private video' || title === 'Deleted video') return '';
      const published = (cd && cd.videoPublishedAt) || s.publishedAt || '';
      const d = new Date(published);
      if (!isNaN(d.getTime()) && d < from) return 'old';
      seenIds.add(vid);
      found.push({
        id: vid,
        title,
        publishedAt: published,
        thumb: (s.thumbnails && (s.thumbnails.medium || s.thumbnails.high || s.thumbnails.default) || {}).url || '',
        member: !!member,
      });
      return 'ok';
    };

    while (pages < maxPages) {
      const pl = await ytGet(env, 'playlistItems', {
        part: 'snippet,contentDetails',
        playlistId: channel.uploads,
        maxResults: '50',
        ...(pageToken ? { pageToken } : {}),
      });
      pages++;
      const items = pl.items || [];
      for (const it of items) {
        if (collect(it.snippet, it.contentDetails, false) === 'old') { tooOld = true; break; }
      }
      pageToken = pl.nextPageToken || '';
      if (tooOld || !pageToken) break;
      if (pages >= maxPages && pageToken) truncated = true;
    }

    /* 1b) 멤버십 전용 재생목록(UUMO...)도 함께 읽는다.
       이어받기(pageToken) 호출에서는 건너뛰어 같은 영상이 겹치지 않게 한다.
       재생목록이 없거나 권한이 없으면 API 오류를 삼키고, 그때는 재생목록 RSS(최근 15개)로 보완한다. */
    const umoPlaylist = /^UC[\w-]{22}$/.test(channel.id) ? 'UUMO' + channel.id.slice(2) : '';
    const umo = { playlist: umoPlaylist, tried: false, included: false, source: '', count: 0, error: '' };
    if (umoPlaylist && !startToken) {
      umo.tried = true;
      const uMax = Math.min(4, maxPages);   // subrequest 한도(무료 50) 안에서 4페이지(200개)까지
      try {
        let uTok = '';
        let uPages = 0;
        let uStop = false;
        while (uPages < uMax && !uStop) {
          const pl = await ytGet(env, 'playlistItems', {
            part: 'snippet,contentDetails',
            playlistId: umoPlaylist,
            maxResults: '50',
            ...(uTok ? { pageToken: uTok } : {}),
          });
          uPages++;
          for (const it of (pl.items || [])) {
            if (collect(it.snippet, it.contentDetails, true) === 'old') { uStop = true; break; }
          }
          uTok = pl.nextPageToken || '';
          if (!uTok) break;
        }
        pages += uPages;
        umo.included = true;
        umo.source = 'api';
      } catch (e) {
        umo.error = (e && e.code) || 'error';
        try {
          const feed = await fetch(`https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(umoPlaylist)}`, {
            headers: { 'Accept': 'application/xml,text/xml' },
          });
          if (feed.ok) {
            const xml = await feed.text();
            for (const ent of xml.split('<entry>').slice(1)) {
              const vid = xmlTag(ent, 'yt:videoId');
              if (!vid) continue;
              const title = decodeXml(xmlTag(ent, 'title'));
              const published = xmlTag(ent, 'published');
              const thumb = (ent.match(/<media:thumbnail[^>]*url="([^"]+)"/) || [])[1] || '';
              collect({ title, publishedAt: published, thumbnails: { medium: { url: thumb } } }, { videoId: vid, videoPublishedAt: published }, true);
            }
            umo.included = true;
            umo.source = 'rss';
          }
        } catch (e2) { /* RSS 도 실패하면 없는 셈 친다 */ }
      }
      umo.count = found.filter(v => v.member).length;
    }

    // 2) 영상 길이·실제 방송 시작 시각 (1 unit / 50개) — 멤버십 전용 영상은 API 상세를 건너뛴다
    const detail = new Map();
    for (const ids of chunk(found.filter(v => !v.member).map(v => v.id), 50)) {
      const r = await ytGet(env, 'videos', {
        part: 'contentDetails,liveStreamingDetails,snippet',
        id: ids.join(','),
        maxResults: '50',
      });
      (r.items || []).forEach(v => detail.set(v.id, v));
    }

    const videos = found.map(v => {
      const d = detail.get(v.id) || {};
      const cd = d.contentDetails || {};
      const live = d.liveStreamingDetails || {};
      const sn = d.snippet || {};
      const liveKind = sn.liveBroadcastContent || ''; // live | upcoming | none
      const startRaw = live.actualStartTime || live.scheduledStartTime || null;
      const startK = kst(startRaw);
      const pubK = kst(v.publishedAt);
      const sec = isoDurationToSec(cd.duration);
      return {
        id: v.id,
        title: v.title,
        member: !!v.member,
        mengen: !!v.member,
        src: v.member ? 'mo' : '',
        thumb: v.thumb || (sn.thumbnails && sn.thumbnails.medium && sn.thumbnails.medium.url) || '',
        publishedAt: v.publishedAt,
        publishedDate: pubK ? pubK.date : '',
        publishedTime: pubK ? pubK.time : '',
        startTime: startK ? startK.iso : '',
        date: startK ? startK.date : (pubK ? pubK.date : ''),
        time: startK ? startK.time : '',
        duration: secToHms(sec),
        durationSec: sec,
        durationIso: cd.duration || '',
        live: liveKind === 'live',
        upcoming: liveKind === 'upcoming',
        liveStatus: liveKind || 'none',
        embeddable: cd.embeddable !== false,
      };
    }).sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));

    const body = {
      ok: true,
      channel: {
        id: channel.id,
        title: channel.title,
        handle: channel.handle,
        thumbnail: channel.thumbnail,
      },
      range: { days, from: from.toISOString(), to: now.toISOString() },
      count: videos.length,
      truncated,
      pages,
      nextPageToken: truncated ? pageToken : '',
      umo,
      quotaUsed: 1 /*channels*/ + pages /*playlistItems*/ + Math.ceil(found.filter(v => !v.member).length / 50) /*videos*/,
      fetchedAt: now.toISOString(),
      videos,
    };

    const res = json(body, 200, env, ttl > 0 ? { 'Cache-Control': `public, max-age=${ttl}` } : {});
    if (ttl > 0 && cache) {
      try { await cache.put(cacheKey, res.clone()); } catch (e) { /* 캐시 실패는 무시 */ }
    }
    return res;
  } catch (e) {
    return fail(e, env);
  }
}

function xmlTag(xml, name) {
  const m = new RegExp('<' + name + '[^>]*>([\\s\\S]*?)</' + name + '>').exec(xml || '');
  return m ? m[1] : '';
}

function decodeXml(s) {
  return String(s == null ? '' : s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}

export default {
  async fetch(request, env, ctx) {
    return handleRequest(request, env);
  },
};

export { handleRequest, handleHolodex, handleVideo, handleXTweet, xTweetId, parseTarget, isoDurationToSec, secToHms, kst, hxBranch, fetchNijisanjiLive, nijiVideoId, videoIdsOf };
