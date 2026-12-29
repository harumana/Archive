/**
 * Live Now > Favorites 에서 잡힌 외부 채널 커버·콜라보(예정/진행 중)를
 * 달력에도 임시로 보여 주기 위한 작은 저장소.
 *
 * 10분 수집기의 Holodex /collabs 멘션 반영이 늦어 아직 달력에 없다가,
 * live.js 가 Holodex /holodex/live 응답에서 즐겨찾기 채널 이름이 제목에 걸린
 * 외부 영상을 찾아 여기 채운다. library.js allItems() 가 같은 id 가 달력에
 * 이미 있으면 이 항목을 건너뛰므로, 수집기가 나중에 채워도 중복이 생기지 않는다.
 */

let items = [];

export function setCalendarExtLiveItems(list){
  const next = Array.isArray(list) ? list : [];
  const sig = next.map(x => [x && x.id, x && x.ch, x && x.date, x && x.time, x && x.title].join('\u0001')).join('\u0002');
  const prev = items.map(x => [x && x.id, x && x.ch, x && x.date, x && x.time, x && x.title].join('\u0001')).join('\u0002');
  items = next;
  return sig !== prev;
}

export function getCalendarExtLiveItems(){
  return items;
}
