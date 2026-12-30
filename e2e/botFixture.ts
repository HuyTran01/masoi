// A finished match with what the bots said and thought, for the result screen's tests only. The spoken lines are from a
// real match (30/12, 22:27); the private thoughts are written for the test.
import type { BotThought, BotMinds } from '../src/game/botMind.ts';
import type { MatchStory } from '../src/game/matchStory.ts';
import type { Player, RoleId } from '../src/types/game.ts';

export const ME = 'me';

const TABLE: Array<[string, RoleId, boolean]> = [
  // name, role, alive at the end
  ['Cyan', 'villager', true],
  ['Đức Huy', 'villager', true],
  ['Thảo My', 'seer', false],
  ['Minh Hoàng', 'bodyguard', true],
  ['Tuấn Kiệt', 'witch', true],
  ['Bảo Châu', 'wolf_pup', false],
  ['Quỳnh Anh', 'hunter', false],
  ['Kim Ngân', 'werewolf', false],
  ['Hữu Phước', 'villager', true],
  ['Gia Bảo', 'villager', false],
  ['Lan Anh', 'werewolf', false],
  ['Minh Khôi', 'villager', true],
];

const who = (name: string) => (name === 'Cyan' ? ME : `bot_${TABLE.findIndex((t) => t[0] === name)}`);

export function fixturePlayers(size: 8 | 12 = 8): Player[] {
  return TABLE.slice(0, size).map(([name, roleId, isAlive]) => ({
    id: who(name),
    name,
    avatar: '🙂',
    roleId,
    isAlive,
    isBot: name !== 'Cyan',
    isHost: name === 'Cyan',
  }));
}

type Row = [string, number, BotThought['when'], string, string?, string?];
/** [who, day, when, thought, about, said] in match order. */
const ROWS: Row[] = [
  ['Kim Ngân', 1, 'night', 'Cyan ngồi im nhìn khó đoán, để ổng sống thêm đêm nữa rồi tính. Cắn Thảo My trước.', 'Cyan'],
  ['Bảo Châu', 1, 'night', 'Chị Ngân chọn ai thì t theo, miễn đừng lộ.', 'Kim Ngân'],
  ['Gia Bảo', 1, 'dawn', 'Chết người rồi, em chưa biết nghi ai hết trơn á.', undefined, 'Tiếc cho Thảo My quá. Giờ mới sáng nên mình chưa có căn cứ nghi ai, mọi người nói thêm đi rồi mình soi sau.'],
  ['Kim Ngân', 1, 'dawn', 'Đẩy sang Cyan cho cả làng nhìn đi chỗ khác, ổng ít nói dễ dí.', 'Cyan', 'Tiếc cho Thảo My quá. Mình thấy Cyan từ đầu tới giờ chưa nói câu nào, hơi lạ đó, Cyan vào góp ý đi.'],
  ['Minh Hoàng', 1, 'dawn', 'Ngân dồn Cyan lẹ quá, mà dồn lẹ là có mùi.', 'Kim Ngân', 'Mình thấy Kim Ngân với Tuấn Kiệt dồn Cyan khá nhanh mà chưa có lý do cụ thể. Theo mình nên nghe Cyan nói trước đã rồi mới soi.'],
  ['Tuấn Kiệt', 1, 'dawn', 'Chọc Cyan một phát xem ổng có nhảy dựng lên không =))', 'Cyan', 'Mình đồng ý với Kim Ngân, Cyan, Hữu Phước với Bảo Châu chưa nói câu nào. Mấy bạn vào góp ý đi cho dễ soi.'],
  ['Đức Huy', 1, 'dawn', 'Ông Hoàng bênh người ta lẹ ghê, để ý ổng.', 'Minh Hoàng', 'Minh Hoàng nói vậy cũng được, nhưng bạn bênh Cyan khá nhanh đó nha, mình sẽ để ý thêm.'],
  ['Tuấn Kiệt', 1, 'vote', 'Chưa có gì chắc, vote đại Cyan cho ổng chịu mở miệng.', 'Cyan'],
  ['Kim Ngân', 1, 'vote', 'Ngon, ba đứa theo mình rồi. Cyan mà chết thì tối nay khỏi tốn công cắn.', 'Cyan', 'Không hẳn là ít nói đâu, nhưng ít nói mà chưa có lập luận rõ thì mình cũng khó yên tâm. Cyan giải thích thêm đi.'],
  ['Gia Bảo', 1, 'revote', 'Anh Cyan nói nghe tội quá, thôi em rút.', 'Cyan', 'Đúng đó, ít nói đâu có phải tội. Mình nghĩ vote nên dựa vào lập luận cụ thể, không phải cảm giác về người ta.'],
  ['Lan Anh', 1, 'vote', 'Cyan cãi hăng quá, giữ lại để nó cãi giùm mình.', 'Cyan', 'Thôi mình bỏ trống cho chắc.'],
  ['Kim Ngân', 2, 'night', 'Để ổng sống thêm đêm nữa, tối cắn Quỳnh Anh cho chắc, bả linh cảm ghê quá.', 'Quỳnh Anh'],
  ['Kim Ngân', 2, 'dawn', 'Làm bộ xót Quỳnh Anh cho giống dân, rồi lái qua Hữu Phước.', 'Hữu Phước', 'Tiếc cho Quỳnh Anh quá. Mà Hữu Phước với Tuấn Kiệt từ đầu tới giờ chưa nói câu nào, mình thấy hơi lạ, hai bạn nói gì đi.'],
  ['Hữu Phước', 2, 'vote', 'Ngân nói láo, mình nói từ hôm qua mà. Treo bả.', 'Kim Ngân', 'Cyan bảo 3 người vote mình là khả nghi, nhưng chính Cyan cũng vote Đức Huy trước.'],
  ['Đức Huy', 2, 'vote', 'Cyan x2 phiếu mà không chịu nói, bực thiệt chứ.', 'Cyan', 'Cyan giờ có x2 phiếu mà vẫn chưa giải thích vì sao vote mình, nguy hiểm đó.'],
  ['Minh Khôi', 2, 'vote', 'Loại trừ ra chỉ còn Ngân khớp với hai đêm vừa rồi.', 'Kim Ngân', 'Chưa đủ để treo đâu.'],
];

export function fixtureThoughts(size: 8 | 12 = 8): BotThought[] {
  const seats = new Set(TABLE.slice(0, size).map((t) => t[0]));
  return ROWS.filter((r) => seats.has(r[0])).map(([name, day, when, think, about, said], at) => ({
    playerId: who(name),
    day,
    when,
    think,
    at: at + 1,
    ...(about && seats.has(about) ? { aboutId: who(about) } : {}),
    ...(said ? { said } : {}),
  }));
}

export function fixtureStory(size: 8 | 12 = 8): MatchStory {
  const roles = fixturePlayers(size).map((p) => p.roleId);
  const seat = (name: string) => TABLE.findIndex((t) => t[0] === name);
  return {
    v: 1,
    ch: [
      { k: 'night', r: 1, roles, ev: [{ t: 'bite', to: seat('Thảo My'), out: 'dead' }] },
      { k: 'day', r: 1, roles, ev: [{ t: 'spared', tie: false }], votes: [[seat('Tuấn Kiệt'), 0], [seat('Kim Ngân'), 0], [0, seat('Đức Huy')], [seat('Gia Bảo'), -1]] },
      { k: 'night', r: 2, roles, ev: [{ t: 'bite', to: seat('Quỳnh Anh'), out: 'dead' }] },
      { k: 'day', r: 2, roles, ev: [{ t: 'lynch', to: seat('Kim Ngân'), votes: 4 }], votes: [[0, seat('Kim Ngân')], [seat('Hữu Phước') < size ? seat('Hữu Phước') : 1, seat('Kim Ngân')], [seat('Đức Huy'), 0], [seat('Minh Hoàng'), seat('Kim Ngân')]] },
    ],
  };
}

/** What the tab keeps after a Solo match: enough to show its result screen again. */
export function fixtureFinishedSolo(size: 8 | 12, meId = ME) {
  const botMinds: BotMinds = { seq: 100, minds: {}, thoughts: fixtureThoughts(size) };
  return swap(
    {
      players: fixturePlayers(size),
      gameResult: { winner: 'villagers', reason: '', rounds: 2, eloDelta: null, eloNote: 'solo' as const, won: true, survivors: 4 },
      story: fixtureStory(size),
      botMinds,
      timeline: [],
    },
    meId
  );
}

/** The player's id is this browser's own, known only at run time. */
function swap<T>(value: T, meId: string): T {
  return JSON.parse(JSON.stringify(value).replaceAll(`"${ME}"`, JSON.stringify(meId)));
}
