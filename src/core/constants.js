/**
 * Static application constants: channel catalogs, presets, labels, and storage keys.
 * Nothing in here reads or writes runtime state.
 */

export const APP_VERSION = 'v2.4.9';

export const APP_VER = appVerNumOf(APP_VERSION);

export const KIND_LABEL = {mengen:'멘겐', concert:'콘서트', goods:'굿즈/보이스', event:'이벤트', memo:'스크랩', etc:'일정'};

export const KIND_COLOR = {mengen:'#f59e0b', concert:'#ec4899', goods:'#8b5cf6', event:'#10b981', memo:'#9aa3b2', etc:'#64C8F0'};

export const CAT_LABEL = {song:'노래', talk:'잡담', game:'게임', collab:'콜라보', mengen:'멘겐'};

export const PERSONAL_IDS = ['mana', 'haru', 'taiga', 'sunny', 'kanae', 'kanato', 'seraph', 'facs', 'skiphix', 'sakakiness'];

export const PROXY_BASE = 'https://archive-yt-proxy.hrmnt8687.workers.dev';

export const PRESET_KEY = 'bg_preset';

export const PRESET_JJOO = 'jjoo';

export const PRESET_OGU = 'ogu';

export const JJOO_CHANNEL_IDS = ['mana', 'haru', 'taiga', 'sunny', 'kanae', 'kanato', 'seraph', 'facs', 'skiphix', 'voltaction', 'chronoir', 'rofmao', 'oriens', 'rhyzygy', 'vdlz', 'speciale', 'skm', 'splare', 'seitokai', 'collab'];

export const OGU_CHANNEL_IDS = ['isumi', 'ryuichiro', 'taiga', 'reo', 'yuno', 'facs', 'kuzuha', 'rhyzygy', 'splare', 'chronoir'];

export const OGU_PERSONAL_IDS = ['isumi', 'ryuichiro', 'taiga', 'reo', 'yuno', 'facs', 'kuzuha'];

export const OGU_DEFAULT_FAV = ['isumi', 'ryuichiro', 'taiga', 'reo', 'yuno', 'facs', 'kuzuha', 'rhyzygy', 'splare', 'chronoir'];

export const CATALOG_LIVER_IDS = new Set(PERSONAL_IDS.concat(OGU_PERSONAL_IDS));

/* data/channels.json 안의 유닛·콜라보 채널 id — 유튜브 채널 ID 가 같은 커스텀 채널은
   라이버가 아니라 이 유닛 채널로 통일한다. `facs`(FAC2RS)는 개인 채널처럼 다뤄 여기 넣지 않는다. */
export const CATALOG_UNIT_IDS = new Set(['voltaction', 'chronoir', 'rofmao', 'oriens', 'rhyzygy', 'vdlz', 'speciale', 'skm', 'splare', 'seitokai', 'collab']);

/* 두 프리셋의 기본 채널(JJOO·OGU 유닛 포함)과 개인 라이버 id 전체 — 다른 프리셋의
   프리셋 라이버를 커스텀 유튜브 채널(yt_…)로 다시 추가했을 때 그 기본 카탈로그
   문서(data/channels/<id>.json)를 공유하는 범위. */
export const PRESET_CATALOG_IDS = new Set(JJOO_CHANNEL_IDS.concat(OGU_CHANNEL_IDS, PERSONAL_IDS, OGU_PERSONAL_IDS));

export const DEFAULT_FAV = ['mana', 'haru', 'taiga', 'sunny', 'kanae'];

export const UNIT_MEMBERS = {
    mana: ['mana', 'oriens'], haru: ['haru', 'rofmao', 'vdlz'], taiga: ['taiga', 'rhyzygy'],
    kanae: ['kanae', 'chronoir', 'seitokai'], kanato: ['kanato', 'voltaction'], seraph: ['seraph', 'voltaction'],
    sunny: ['sunny'], facs: ['facs'], skiphix: ['skiphix'],
    isumi: ['isumi', 'splare'], reo: ['reo', 'splare'], yuno: ['yuno', 'splare'],
    ryuichiro: ['ryuichiro', 'rhyzygy'], kuzuha: ['kuzuha', 'chronoir']
  };

export const ANNIS = [
    {ch:'mana', md:'06-29', label:'히바치 마나 생일', icon:'🎂'},
    {ch:'mana', md:'03-30', year:2023, label:'히바치 마나 데뷔', icon:'🎉', isDebut:true},
    {ch:'haru', md:'10-25', label:'카이다 하루 생일', icon:'🎂'},
    {ch:'haru', md:'04-02', year:2020, label:'카이다 하루 데뷔', icon:'🎉', isDebut:true},
    {ch:'taiga', md:'11-22', label:'카미나가 타이가 생일', icon:'🎂'},
    {ch:'taiga', md:'08-27', year:2026, label:'카미나가 타이가 데뷔', icon:'🎉', isDebut:true},
    {ch:'sunny', md:'04-06', label:'써니 브리스코 생일', icon:'🎂'},
    {ch:'sunny', md:'02-22', year:2022, label:'써니 브리스코 데뷔', icon:'🎉', isDebut:true},
    {ch:'kanae', md:'07-07', label:'카나에 생일', icon:'🎂'},
    {ch:'kanae', md:'05-02', year:2018, label:'카나에 데뷔', icon:'🎉', isDebut:true},
    {ch:'kanato', md:'03-25', label:'후우라 카나토 생일', icon:'🎂'},
    {ch:'kanato', md:'07-13', year:2022, label:'후우라 카나토 데뷔', icon:'🎉', isDebut:true},
    {ch:'seraph', md:'05-12', label:'세라프 다즐가든 생일', icon:'🎂'},
    {ch:'seraph', md:'07-13', year:2022, label:'세라프 다즐가든 데뷔', icon:'🎉', isDebut:true},
    {ch:'facs', md:'11-27', year:2026, label:'FAC2RS 데뷔', icon:'🎉', isDebut:true}
  ];

export const SHORT_NAMES = {
    mana:'緋八マナ', haru:'甲斐田晴', taiga:'神永タイガ', sunny:'Sonny Brisko',
    kanae:'叶', kanato:'風楽奏斗', seraph:'セラフ・ダズルガーデン', facs:'FAC2RS',
    isumi:'城瀬いすみ', ryuichiro:'山田龍一郎', reo:'皇れお', yuno:'篠宮ゆの', kuzuha:'葛葉',
    sakakiness:'榊ネス',
    voltaction:'VOLTACTION', chronoir:'ChroNoiR', rofmao:'ROF-MAO',
    oriens:'Oriens', rhyzygy:'RhyZyGy', vdlz:'VΔLZ',
    speciale:'Speciale', skm:'3SKM', splare:'すぷれあ', collab:'콜라보'
  };

export const TAB_NAMES = {
    mana:'마나', haru:'하루', taiga:'타이가', sunny:'써니',
    kanae:'카나에', kanato:'카나토', seraph:'세라프', facs:'FAC2RS',
    isumi:'이스미', ryuichiro:'야마다', reo:'레오', yuno:'유노', kuzuha:'쿠즈하',
    sakakiness:'네스'
  };

/* 멀티뷰 목록 행·상세 시트 멤버 칩의 짧은 이름 (v2.4.4) — 성을 떼고 이름만.
   TAB_NAMES(마나·하루·타이가·카나토·세라프·야마다·카나에·레오·이스미…)가 먼저이고,
   TAB_NAMES 밖의 멀티뷰 참여 멤버(개인 시점·게스트)만 여기에 적는다. */
export const MV_SHORT_NAMES = {
    senri_ayumu:'아유무', yuuhi_riri:'리리', watarai_hibari:'히바리', shikinagi_akira:'아키라',
    inami_rai:'라이', kitami_yusei:'키타미', kaminari_qpi:'큐피', onigaya_ten:'텐',
    ibrahim:'이브라힘', shiina_yuika:'유이카', naraka:'나라카',
    nagisatrout:'나기사', nagisa_trout:'나기사', tsubasa:'츠바사', hanakago_tsubasa:'츠바사',
    sumeragi_reo:'레오', akagiwen:'웬', nagaokei:'나가오', tsukaharadaichi_y4t4:'다이치', rayon_y4t4:'레용'
  };

/* 메카(시리즈·세트리스트) 이름표 — 방송 제목의 일본어 이름을 짧은 한국어 이름으로
   부른다. 콜라보 출연 배지도 같은 짧은 이름을 쓴다(라이버 사전 koShort 다음 순위). */
export const MECHA_KO = {
    '緋八マナ': '마나', '星導ショウ': '쇼', '伊波ライ': '라이', '佐伯イッテツ': '잇테츠',
    '赤城ウェン': '웬', '宇佐美リト': '리토', '叢雲カゲツ': '카게츠', '小柳ロウ': '로우',
    '甲斐田晴': '하루', '神永タイガ': '타이가', '山田龍一郎': '야마다', 'Sonny Brisko': '써니',
    '風楽奏斗': '카나토', 'セラフ・ダズルガーデン': '세라프', '渡会雲雀': '히바리', '四季凪アキラ': '아키라',
    '不破湊': '후와', '加賀美ハヤト': '하야토', '剣持刀也': '켄모치', '弦月藤士郎': '토지로', '長尾景': '나가오',
    '北見遊征': '키타미', '魁星': '카이세이', '榊ネス': '사카키',
    '七瀬すず菜': '스즈나', '早乙女ベリー': '베리', '雲母たまこ': '타마코', '酒寄颯馬': '사쿠라이',
    '渚トラウト': '나기사', '城瀬いすみ': '이스미', '皇れお': '레오', '篠宮ゆの': '유노',
    '花籠つばさ': '츠바사', 'すぷれあ': '스프레아',
    'リュール・ファクトゥール': '뤼에르', 'ロビュスト・ファクトゥール': '로뷔스트',
    '叶': '카나에', '葛葉': '쿠즈하'
  };

export function appVerNumOf(v){
    if (v == null) return 0;
    if (typeof v === 'number') return isFinite(v) ? Math.floor(v) : 0;

    const sem = String(v).match(/(\d+)\.(\d+)\.(\d+)/);
    if (sem) return Number(sem[1]) * 10000 + Number(sem[2]) * 100 + Number(sem[3]);
    const m = String(v).match(/(\d+)/);
    return m ? Number(m[1]) : 0;
  }
