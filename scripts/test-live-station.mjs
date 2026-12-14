/**
 * Stations on a unit channel that holds one of my livers (live strip / `Favorites`).
 *
 * Run: npm test  (node scripts/test-live-station.mjs)
 *
 * The rule: a unit channel switched off leaves the strip and `Favorites` — but a
 * `… Station` stream on a unit that one of my livers belongs to is still my
 * favourite broadcasting (`ChroNoiR Station` for 카나에, `VOLTACTION Station` for
 * 카나토), so it stays under `Favorites`. A unit none of my livers is in keeps its
 * station at the bottom of `All Streams`.
 */
import { isMineStation, stationYtIds, unitsWithMyLivers } from '../src/core/live-station.js';

let pass = 0;
const fail = [];

function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

/* The channels as `data/channels.json` carries them (youtube ids unedited, so the
   sets built here are the ones the app builds). */
const CHANNELS = [
  {id: 'mana', ytChannelId: 'UCqXxS-9x9Ha_UiH6hG4kh5Q'},
  {id: 'haru', ytChannelId: 'UCo2N7C-Z91waaR6lF3LL_jw'},
  {id: 'taiga', ytChannelId: 'UCxTIuegV_Vqx11ctdeezPRQ'},
  {id: 'kanae', ytChannelId: 'UCspv01oxUFf_MTSipURRhkA'},
  {id: 'kanato', ytChannelId: 'UCC7rRD6P7RQcx0hKv9RQP4w'},
  {id: 'seraph', ytChannelId: 'UC5dJFf4m-mEcoyJRfhBljoA'},
  {id: 'isumi', ytChannelId: 'UCHVSA2OScyef9W7OwPGgJ9w'},
  {id: 'reo', ytChannelId: 'UCcYrL_GQe8X8K2ARhw_Syww'},
  {id: 'yuno', ytChannelId: 'UCo96eJdTpPOrxHFztYajbtg'},
  {id: 'kuzuha', ytChannelId: 'UCSFCh5NL4qXrAy9u-u2lX3g'},
  {id: 'ryuichiro', ytChannelId: 'UCzHiiP2r1zyTr8A1-6HtQtw'},
  {id: 'oriens', ytChannelId: 'UCwNNw9kUM-Bo0n2ktXOPB7Q'},
  {id: 'rofmao', ytChannelId: 'UCwi4P78SVunSYAGrvC9aKcw'},
  {id: 'vdlz', ytChannelId: 'UCh-GyPNxvjTsza0ptjnkh1w'},
  {id: 'rhyzygy', ytChannelId: 'UCM1pPyAoHMn56Dyk8HBhdSg'},
  {id: 'chronoir', ytChannelId: 'UCz6vnIbgiqFT9xUcD6Bp65Q'},
  {id: 'voltaction', ytChannelId: 'UCNRh9kkByBTYLo0IJupnAug'},
  {id: 'seitokai', ytChannelId: 'UCHRCp0CSacVnTVS2Z4x9xYg'},
  {id: 'speciale', ytChannelId: 'UCZzBZtqCowlyG4ZXr6R_pIw'},
  {id: 'skm', ytChannelId: 'UCiphSlsDcJJQ7mDqR9Q3SdA'},
  {id: 'splare', ytChannelId: 'UC0nC50_Q8qvLbtFe6FtXpuw'},
];

const list = set => Array.from(set).sort().join(',');

/* ── 내 최애가 들어 있는 유닛 ───────────────────────── */
ok(list(unitsWithMyLivers(['kanae'], CHANNELS)) === 'chronoir,seitokai', 'kanae → chronoir · seitokai', list(unitsWithMyLivers(['kanae'], CHANNELS)));
ok(list(unitsWithMyLivers(['kanato'], CHANNELS)) === 'voltaction', 'kanato → voltaction');
ok(list(unitsWithMyLivers(['seraph'], CHANNELS)) === 'voltaction', 'seraph → voltaction');
ok(list(unitsWithMyLivers(['mana'], CHANNELS)) === 'oriens', 'mana → oriens');
ok(list(unitsWithMyLivers(['haru'], CHANNELS)) === 'rofmao,vdlz', 'haru → rofmao · vdlz', list(unitsWithMyLivers(['haru'], CHANNELS)));
ok(list(unitsWithMyLivers(['taiga'], CHANNELS)) === 'rhyzygy', 'taiga → rhyzygy');
ok(list(unitsWithMyLivers(['ryuichiro'], CHANNELS)) === 'rhyzygy', 'ryuichiro → rhyzygy');
ok(list(unitsWithMyLivers(['kuzuha'], CHANNELS)) === 'chronoir', 'kuzuha → chronoir');
ok(list(unitsWithMyLivers(['isumi', 'reo', 'yuno'], CHANNELS)) === 'splare', 'すぷれあ 세 명 → splare');
ok(list(unitsWithMyLivers(['sunny'], CHANNELS)) === '', '유닛 없는 최애는 없음');
ok(list(unitsWithMyLivers(['kanae', 'kanato'], CHANNELS)) === 'chronoir,seitokai,voltaction', '여러 최애의 유닛을 모두', list(unitsWithMyLivers(['kanae', 'kanato'], CHANNELS)));
ok(list(unitsWithMyLivers([], CHANNELS)) === '', '최애가 없으면 빈 집합');
ok(list(unitsWithMyLivers(null, CHANNELS)) === '', 'null 목록은 빈 집합');
ok(list(unitsWithMyLivers(['kanae'], null)) === 'chronoir,seitokai', '채널 목록 없이도 UNIT_MEMBERS 로 판별');
ok(list(unitsWithMyLivers(['chronoir'], CHANNELS)) === '', '유닛 자체를 켜 둔 것은 UNIT_MEMBERS 에 없음');

/* 내가 직접 만든 유닛은 채널 레코드의 members 로 판별한다. */
const custom = [{id: 'c_myunit', ytChannelId: 'UCcustom0000000000000000', members: ['kanae', 'haru'], custom: true, isUnit: true}];
ok(list(unitsWithMyLivers(['kanae'], CHANNELS.concat(custom))) === 'c_myunit,chronoir,seitokai', '내 유닛의 members 에 든 최애도 포함', list(unitsWithMyLivers(['kanae'], CHANNELS.concat(custom))));
ok(list(unitsWithMyLivers(['mana'], CHANNELS.concat(custom))) === 'oriens', '내 유닛에 없는 최애는 그대로');

/* ── 방송 채널 ID 집합 ─────────────────────────────── */
const kanaeIds = stationYtIds(['kanae'], CHANNELS);
ok(kanaeIds instanceof Set && kanaeIds.has('UCz6vnIbgiqFT9xUcD6Bp65Q'), 'chronoir 유튜브 ID 포함');
ok(kanaeIds.has('UCHRCp0CSacVnTVS2Z4x9xYg'), 'seitokai 유튜브 ID 포함');
ok(!kanaeIds.has('UCNRh9kkByBTYLo0IJupnAug'), '내 최애 없는 voltaction 은 제외');
ok(!kanaeIds.has('UCspv01oxUFf_MTSipURRhkA'), '최애 개인 채널은 여기 넣지 않음(Favorites 는 채널로 이미 잡음)');
ok(stationYtIds(['sunny'], CHANNELS).size === 0, '유닛 없는 최애는 빈 집합');
ok(stationYtIds([], CHANNELS).size === 0, '최애가 없으면 빈 집합');
/* 유닛이 카탈로그에 없으면(지운 채널) 조용히 빠진다. */
ok(stationYtIds(['kanae'], CHANNELS.filter(c => c.id !== 'seitokai')).size === 1, '카탈로그에 없는 유닛은 빠짐');

/* ── 상시 방송 판정 ─────────────────────────────────── */
const isStation = x => /station|ステーション/i.test(String(x.title || ''));
const chronoirStation = {id: 'F8X6VTVYtSk', chId: 'UCz6vnIbgiqFT9xUcD6Bp65Q', chName: 'ChroNoiR', title: 'ChroNoiR Station', status: 'live'};
const voltactionStation = {id: '0FFhf9pQh7c', chId: 'UCNRh9kkByBTYLo0IJupnAug', chName: 'VOLTACTION', title: 'VOLTACTION Station', status: 'live'};
const specialeStation = {id: 'sp1', chId: 'UCZzBZtqCowlyG4ZXr6R_pIw', chName: 'Speciale', title: 'Speciale Station', status: 'live'};
const chronoirSpecial = {id: 'cs1', chId: 'UCz6vnIbgiqFT9xUcD6Bp65Q', chName: 'ChroNoiR', title: '【3D】ChroNoiR 신곡'};

ok(isMineStation(chronoirStation, kanaeIds, isStation) === true, '카나에의 ChroNoiR Station 은 Favorites');
ok(isMineStation(chronoirStation, stationYtIds(['kanato'], CHANNELS), isStation) === false, '내 최애가 없는 유닛의 Station 은 아님');
ok(isMineStation(voltactionStation, stationYtIds(['kanato'], CHANNELS), isStation) === true, '카나토의 VOLTACTION Station 은 Favorites');
ok(isMineStation(voltactionStation, kanaeIds, isStation) === false, '카나에에겐 VOLTACTION Station 은 아님');
ok(isMineStation(specialeStation, stationYtIds(['kanae', 'kanato'], CHANNELS), isStation) === false, '스페샬레 Station 은 All Streams 맨 아래 그대로');
ok(isMineStation(chronoirSpecial, kanaeIds, isStation) === false, '상시가 아닌 유닛 방송은 Favorites 로 안 올림(All Streams 유지)');
ok(isMineStation(chronoirStation, kanaeIds, null) === true, 'isStation 없이는 채널만 보고 판정');
ok(isMineStation(null, kanaeIds, isStation) === false, '항목 없는 자리는 아님');
ok(isMineStation({id: 'x'}, kanaeIds, isStation) === false, '채널 ID 없는 항목은 아님');
ok(isMineStation(chronoirStation, null, isStation) === false, '집합이 없으면 아님');
ok(isMineStation(chronoirStation, stationYtIds(['kanae'], CHANNELS.filter(c => c.id !== 'chronoir')), isStation) === false, '카탈로그에 유닛 채널이 없으면 판정할 ID 가 없어 All Streams 에 남음');

if (fail.length) {
  console.error(`✗ ${fail.length} failed, ${pass} passed`);
  fail.forEach(f => console.error('  FAIL ' + f));
  process.exit(1);
}
console.log(`✓ live stations: ${pass} passed`);
