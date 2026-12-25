// "Ông đồ cho chữ": which word each player is given at the end of a match, and the one true sentence under it.
// Built on the player's own device from the same story the scroll is told from. Pure: no UI, no server.
// ANTI-LEAK: needs a finished match's story, which only exists on a device once the match is over.
import { cleanName, dealtRoles, type MatchStory, type StoryChapter, type StoryEvent, type StoryPlayer } from '../../game/matchStory.ts';
import { ROLES } from '../../game/roles.ts';
import type { Language, RoleId } from '../../types/game.ts';

export type Mood = 'happy' | 'sad' | 'smug' | 'sleepy' | 'scared';

/** The big word (always Vietnamese, as it is brushed), its English meaning and the puppet's face. */
export const WORDS = {
  TOAI: { text: 'Toại', en: 'Wish granted', mood: 'happy' },
  HOA: { text: 'Hóa', en: 'Turned', mood: 'smug' },
  TINH_YEU: { text: 'Tình', en: 'Love', mood: 'sad' },
  OAN: { text: 'Oan', en: 'Wronged', mood: 'sad' },
  TRAT: { text: 'Trật', en: 'Missed', mood: 'scared' },
  DOC: { text: 'Độc', en: 'Deadly dose', mood: 'smug' },
  TRUNG: { text: 'Trúng', en: 'Bullseye', mood: 'happy' },
  CUU: { text: 'Cứu', en: 'Saviour', mood: 'happy' },
  KHIEN: { text: 'Khiên', en: 'Shield', mood: 'happy' },
  LUON: { text: 'Lươn', en: 'Slippery as an eel', mood: 'smug' },
  PHAN: { text: 'Phản', en: 'Turncoat', mood: 'smug' },
  // Not "Ngủ": shrunk, its thin hook drops and reads as an insult.
  KHO: { text: 'Khò', en: 'Snoring', mood: 'sleepy' },
  TINH: { text: 'Tinh', en: 'Sharp-eyed', mood: 'smug' },
  LI: { text: 'Lì', en: 'Too tough to die', mood: 'smug' },
  PHUC: { text: 'Phúc', en: 'Blessed', mood: 'happy' },
  LO: { text: 'Lộ', en: 'Found out', mood: 'scared' },
  HUT: { text: 'Hụt', en: 'Near miss', mood: 'sad' },
  DUYEN: { text: 'Duyên', en: 'Matchmaker', mood: 'happy' },
  HUE: { text: 'Huề', en: 'Even', mood: 'sleepy' },
  THO: { text: 'Thọ', en: 'Long life', mood: 'happy' },
  NHO: { text: 'Nhớ', en: 'Missed by all', mood: 'sad' },
  VUI: { text: 'Vui', en: 'Good company', mood: 'happy' },
} as const satisfies Record<string, { text: string; en: string; mood: Mood }>;

export type GiftKey = keyof typeof WORDS;

/** What the sentence may speak of: everything in it is read off this. */
export interface GiftFact {
  /** The night or day it happened. */
  k?: 'night' | 'day';
  r?: number;
  /** The other player of that moment. */
  other?: number;
  /** The third one of that moment. */
  third?: number;
  /** Slips against the hanged, or how often a voter named a wolf. */
  count?: number;
  /** Which wording of the word fits what happened. */
  how?: string;
}

export interface Gift {
  key: GiftKey;
  word: string;
  meaning: string;
  line: string;
  name: string;
  role: string;
  mood: Mood;
  fact: GiftFact;
}

/** One wording per line: [Vietnamese, English]. {n} me, {o} and {p} the others, {t}/{d} which night or day, {c} a count. */
export const LINES: Record<string, Array<[string, string]>> = {
  TOAI: [
    ['Ngày {d}, làng treo {n}. Đúng ý rồi còn gì!', 'Day {d}: the village hanged {n}. Exactly as planned!'],
    ['{n} chỉ chờ sợi dây. Ngày {d} toại nguyện.', '{n} was only waiting for the rope. Day {d} delivered.'],
    ['Cả làng tưởng mình khôn, {n} cười từ ngày {d}.', 'The village thought itself clever; {n} has been laughing since day {d}.'],
  ],
  HOA: [
    ['Đêm {d}, Sói cắn {n}. Sáng dậy mọc thêm cái đuôi.', 'Night {d}: the wolves bit {n}, who woke up with a tail.'],
    ['{n} bị cắn đêm {d} rồi nhập bầy luôn.', '{n} was bitten on night {d} and joined the pack.'],
    ['Từ đêm {d}, {n} ngắm trăng thấy thèm hú.', 'Since night {d}, {n} has felt like howling at the moon.'],
  ],
  TINH_YEU_GRIEF: [
    ['{t} {d}, {o} đi trước, {n} theo luôn cho có đôi.', '{t} {d}: {o} went first, and {n} followed to keep them company.'],
    ['{n} không nỡ để {o} đi một mình. {t} {d} ấy.', '{n} would not let {o} go alone. That was {t} {d}.'],
    ['Trầu cau còn đó: {n} theo {o} từ {t} {d}.', 'Like betel and areca: {n} followed {o} on {t} {d}.'],
  ],
  TINH_YEU_WIN: [
    ['{n} và {o} dắt tay nhau đi qua cả ván.', '{n} and {o} walked through the whole match hand in hand.'],
    ['Sói mặc Sói, làng mặc làng, {n} chỉ cần {o}.', 'Never mind wolves or village: {n} only needed {o}.'],
    ['Tàn ván còn đúng hai người: {n} với {o}.', 'When it ended, two were left: {n} and {o}.'],
  ],
  OAN: [
    ['Ngày {d}, cả làng treo nhầm {n}.', 'Day {d}: the whole village hanged {n} by mistake.'],
    ['{n} không phải Sói, mà ngày {d} vẫn lên giàn.', '{n} was no wolf, yet up went the rope on day {d}.'],
    ['Oan này ai thấu: {n} bị treo ngày {d}.', 'Who will hear it: {n}, hanged on day {d}, was no wolf.'],
  ],
  OAN_VOTES: [
    ['Ngày {d}, {c} lá phiếu treo nhầm {n}.', 'Day {d}: {c} votes hanged {n} by mistake.'],
    ['{n} không phải Sói, vậy mà ngày {d} lãnh {c} phiếu.', '{n} was no wolf, yet collected {c} votes on day {d}.'],
    ['{c} phiếu dồn vào, ngày {d} {n} lên giàn oan.', '{c} votes came down, and on day {d} an innocent {n} hanged.'],
  ],
  TRAT: [
    ['{t} {d}, {n} ra tay, {o} lãnh đủ. Nhầm nhà rồi!', '{t} {d}: {n} struck and {o} took it. Wrong house!'],
    ['{o} có phải Sói đâu, {n} ơi ({t} {d}).', '{o} was never a wolf, {n} ({t} {d}).'],
    ['{n} hạ {o} {t} {d}, mà {o} là người nhà làng.', '{n} brought down {o} on {t} {d}, and {o} was one of the village.'],
  ],
  DOC: [
    ['Đêm {d}, {n} rót đúng một bát, Sói {o} đi đời.', 'Night {d}: {n} poured one bowl, and wolf {o} was done for.'],
    ['Thuốc của {n} đêm {d} tìm đúng Sói {o}.', "{n}'s potion found wolf {o} on night {d}."],
    ['Sói {o} khát nước đêm {d}, {n} mời ngay bát độc.', 'Wolf {o} was thirsty on night {d}; {n} had just the drink.'],
  ],
  CUU: [
    ['Đêm {d}, Sói cắn {o}, {n} dốc bình cứu ngay.', 'Night {d}: the wolves bit {o}, and {n} poured the cure.'],
    ['Bình thuốc của {n} giật {o} khỏi nanh Sói đêm {d}.', "{n}'s potion pulled {o} from the wolves' jaws on night {d}."],
    ['{o} nợ {n} một mạng từ đêm {d}.', '{o} has owed {n} a life since night {d}.'],
  ],
  CUU_SELF: [
    ['Đêm {d}, Sói cắn, {n} tự cứu được mình.', 'Night {d}: bitten, {n} healed themself.'],
    ['{n} tự bốc thuốc cho mình đêm {d}. Mát tay thật!', '{n} wrote their own prescription on night {d}. Healing hands!'],
    ['Sói tưởng xong rồi, đêm {d} {n} lại ngồi dậy.', 'The wolves thought that was that; on night {d} {n} sat up again.'],
  ],
  KHIEN: [
    ['Đêm {d}, {n} đứng chắn, Sói cắn hụt {o}.', 'Night {d}: {n} stood in the way and the wolves missed {o}.'],
    ['Sói mò tới {o} đêm {d}, đụng ngay khiên của {n}.', "The wolves crept up to {o} on night {d} and hit {n}'s shield."],
    ['{o} ngủ ngon đêm {d} vì có {n} canh cửa.', '{o} slept sound on night {d} with {n} at the door.'],
  ],
  KHIEN_SELF: [
    ['Đêm {d}, {n} tự che, Sói cắn hụt.', 'Night {d}: {n} guarded themself and the wolves missed.'],
    ['Sói đụng khiên của {n} đêm {d}, ê cả răng.', "The wolves met {n}'s shield on night {d} and hurt their teeth."],
    ['{n} canh cửa nhà mình đêm {d}, khéo thật.', '{n} guarded their own door on night {d}. Neat.'],
  ],
  LUON: [
    ['{n} làm Sói mà tới cuối vẫn trơn tuột.', '{n} was a wolf and stayed slippery to the very end.'],
    ['Làng soi tới soi lui, {n} vẫn lượn qua.', 'The village looked everywhere, and {n} slid right past.'],
    ['Tàn ván, Sói {n} còn nguyên, không sứt mẻ.', 'Match over, and not a scratch on wolf {n}.'],
  ],
  PHAN: [
    ['{n} ngồi giữa làng mà lòng theo Sói. Thắng to!', '{n} sat among the villagers with a wolfish heart, and won.'],
    ['Không cắn ai, {n} vẫn thắng cùng bầy Sói.', '{n} bit no one and still won with the pack.'],
    ['Phe Sói thắng, {n} cười thầm trong bụng.', 'The wolves won, and {n} is grinning inside.'],
  ],
  KHO: [
    ['Gà chưa gáy lần đầu, {n} đã yên giấc.', 'Before the first cockcrow, {n} was fast asleep.'],
    ['Đêm đầu tiên {n} ngủ một mạch tới hết ván.', 'On the first night {n} dozed off until the end of the match.'],
    ['{n} chưa kịp nghi ai thì đã hết phần mình.', '{n} had no time to suspect anyone at all.'],
  ],
  TRUNG: [
    ['Đêm {d}, {n} ngã xuống còn kéo theo Sói {o}.', 'Night {d}: {n} fell and took wolf {o} along.'],
    ['{n} ngắm kỹ lắm: đêm {d}, Sói {o} đi cùng.', '{n} aimed well: on night {d}, wolf {o} went along.'],
    ['Phát đạn cuối của {n} đêm {d} tìm đúng Sói {o}.', "{n}'s last shot on night {d} found wolf {o}."],
  ],
  LI: [
    ['Đêm {d}, Sói cắn {n} mà {n} không chịu đi.', 'Night {d}: the wolves bit {n}, and {n} refused to go.'],
    ['Đêm {d} có con Sói mẻ răng vì cắn {n}.', 'On night {d} a wolf chipped a tooth on {n}.'],
    ['{n} bị cắn đêm {d}, sáng ra vẫn nhai trầu.', 'Bitten on night {d}, {n} was chewing betel by morning.'],
  ],
  DUYEN: [
    ['{n} se {o} với {p}, mát tay ghê.', '{n} tied {o} to {p}. Nice work.'],
    ['Đêm {d}, sợi chỉ đỏ của {n} buộc {o} vào {p}.', "Night {d}: {n}'s red thread tied {o} to {p}."],
    ['{o} với {p} thành đôi là nhờ {n}.', '{o} and {p} are a pair thanks to {n}.'],
  ],
  DUYEN_SELF: [
    ['Đêm {d}, {n} se luôn mình với {o}.', 'Night {d}: {n} tied their own thread to {o}.'],
    ['Làm mối mà giữ luôn phần: {n} với {o}.', 'A matchmaker who kept the match: {n} and {o}.'],
    ['{n} giương cung, chọn {o} cho chính mình.', '{n} drew the bow and picked {o} for themself.'],
  ],
  TINH_SEER: [
    ['Đêm {d}, {n} nhìn thấu {o} là Sói.', 'Night {d}: {n} saw right through {o}. A wolf.'],
    ['Không qua mắt được {n}: đêm {d} soi trúng Sói {o}.', 'Nothing gets past {n}: wolf {o}, spotted on night {d}.'],
    ['{n} soi một phát đêm {d}, {o} lòi đuôi Sói.', 'One look from {n} on night {d} and out came the tail of {o}.'],
  ],
  TINH_VOTES: [
    ['{n} đã {c} lần bầu trúng Sói. Tinh như cú!', '{n} voted for a wolf {c} times. Sharp as an owl!'],
    ['{c} lá phiếu của {n} nhắm đúng Sói.', '{c} of the slips {n} cast went to a wolf.'],
    ['Sói nhìn {n} là né: {c} lần bị bầu trúng.', 'Wolves avoid {n}: {c} times that slip found one.'],
  ],
  PHUC_GUARD: [
    ['Đêm {d}, Sói tới tận cửa mà {n} vẫn được che.', 'Night {d}: the wolves reached the door, but {n} was shielded.'],
    ['Phúc nhà to: đêm {d} Sói cắn hụt {n}.', 'A blessed house: the wolves missed {n} on night {d}.'],
    ['Đêm {d} có người đứng chắn cho {n}.', 'On night {d} somebody stood in the way for {n}.'],
  ],
  PHUC_HEAL: [
    ['Đêm {d}, {n} bị cắn rồi vẫn được kéo về.', 'Night {d}: bitten, {n} was still pulled back.'],
    ['Phúc đức ông bà: đêm {d} có thuốc cứu {n}.', 'The ancestors were watching: a cure reached {n} on night {d}.'],
    ['{n} thoát nanh Sói đêm {d} nhờ một bình thuốc.', 'One potion got {n} out of the jaws on night {d}.'],
  ],
  LO: [
    ['{t} {d}, đuôi của {n} giấu không kỹ.', '{t} {d}: {n} had not hidden that tail very well.'],
    ['{n} theo phe Sói, tới {t} {d} thì ra rìa.', '{n} ran with the wolves until {t} {d}.'],
    ['Đi đêm lắm có ngày gặp ma: {n}, {t} {d}.', 'Walk at night long enough and it catches you: {n}, {t} {d}.'],
  ],
  HUT: [
    ['{n} mong được treo mà dây chẳng tới lượt.', '{n} hoped to hang, and the rope never came.'],
    ['Diễn hết nước, làng vẫn không treo {n}.', 'What a performance, and still nobody hanged {n}.'],
    ['{n} chờ giàn treo cả ván, chờ hoài không thấy.', '{n} waited all match for the gallows. In vain.'],
  ],
  HUE: [
    ['Cả làng lẫn Sói cùng nằm, {n} huề cả làng.', 'Village and wolves lie down together: {n} calls it even.'],
    ['Không ai thắng thì {n} cũng chẳng thua.', 'Nobody won, so {n} did not lose.'],
    ['Đình vắng tanh, chẳng ai ăn mừng với {n}.', 'The hall is empty: nobody left to celebrate with {n}.'],
  ],
  // A draw with the village still standing.
  HUE_ALIVE: [
    ['Không ai thắng mà làng còn đó, {n} huề cả làng.', 'Nobody won and the village still stands: {n} calls it even.'],
    ['Ván tàn mà chưa ngã ngũ, {n} đi pha trà.', 'No winner yet the match is over; {n} goes to make tea.'],
    ['Sói chưa no, làng chưa thắng, {n} xin huề.', 'The wolves are not full, the village has not won: {n} offers a truce.'],
  ],
  // ...and only when the record shows three days and nights in which nobody died.
  HUE_QUIET: [
    ['Ba ngày liền chẳng ai đi đâu, {n} huề cả làng.', 'Three days and nobody left: {n} calls it even.'],
    ['Ba đêm yên ắng, Sói cũng ngán, {n} về ngủ.', 'Three quiet nights, even the wolves got bored; {n} went home.'],
    ['Ba ngày không ai ngã, {n} với làng bắt tay huề.', 'Three days without a fall: {n} shakes hands on a draw.'],
  ],
  THO: [
    ['{n} sống tới giây cuối của ván.', '{n} lived to the last second of the match.'],
    ['Sói đi qua đi lại, {n} vẫn trơ trơ.', 'The wolves came and went; {n} is still here.'],
    ['Tàn ván, {n} còn nguyên để đi ăn cỗ.', 'Match over, and {n} is still up for the feast.'],
  ],
  NHO: [
    ['{t} {d}, {n} rời cuộc, cả làng còn nhắc.', '{t} {d}: {n} left, and the village still talks of it.'],
    ['Chõng của {n} trống từ {t} {d}. Nhớ ghê!', "{n}'s cot has been empty since {t} {d}. Sorely missed!"],
    ['{n} đi từ {t} {d}, miếng trầu còn để dành.', '{n} has been gone since {t} {d}; the betel is still saved.'],
  ],
  VUI: [
    ['{n} góp vui trọn một ván.', '{n} made this match a good one.'],
    ['Ván nào có {n} là ván đó rôm rả.', 'Any table with {n} at it is a lively one.'],
    ['Đình làng đông vui nhờ có {n}.', 'The village hall is merrier with {n} in it.'],
  ],
};

const WHEN = { night: ['Đêm', 'Night'], day: ['Ngày', 'Day'] } as const;

/** FNV-1a: the same match always reads the same, the next one reads differently. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const isBiting = (r: RoleId) => r === 'werewolf' || r === 'wolf_pup';
const side = (r: RoleId) => ROLES[r].faction;

const kills = (e: StoryEvent) => (e.t === 'bite' && e.out === 'dead') || e.t === 'poison' || e.t === 'shot' || e.t === 'grief' || e.t === 'lynch' || e.t === 'fell';

/** Which night or day, and the event, that took this seat out of the game. */
function deathOf(chapters: StoryChapter[], seat: number): { c: StoryChapter; e: StoryEvent } | null {
  for (const c of chapters) {
    for (const e of c.ev) {
      if (kills(e) && 'to' in e && e.to === seat) return { c, e };
    }
  }
  return null;
}

/** Nobody died in the last three days and nights on record. */
const quiet = (chapters: StoryChapter[]) => {
  const rounds = [...new Set(chapters.map((c) => c.r))].slice(-3);
  return rounds.length === 3 && !chapters.some((c) => rounds.includes(c.r) && c.ev.some(kills));
};

/**
 * The word for one seat. The checks run from the tale most worth telling to the plainest one, so this function is
 * the order of precedence; the last line gives everyone a word.
 */
function pick(chapters: StoryChapter[], players: StoryPlayer[], dealt: RoleId[], winner: string, seat: number): { key: GiftKey; fact: GiftFact } {
  const me = players[seat];
  const at = (c: StoryChapter): GiftFact => ({ k: c.k, r: c.r });
  /** The first event, in the order it happened, that `find` turns into a fact. */
  const first = (find: (e: StoryEvent, c: StoryChapter) => GiftFact | null): GiftFact | null => {
    for (const c of chapters) {
      for (const e of c.ev) {
        const f = find(e, c);
        if (f) return { ...at(c), ...f };
      }
    }
    return null;
  };
  const death = deathOf(chapters, seat);
  const wolfSide = side(me.roleId) === 'werewolf';
  // A word about living through a night is not for somebody that same night killed.
  const lived = (c: StoryChapter, who: number) => !c.ev.some((e) => kills(e) && 'to' in e && e.to === who);
  let f: GiftFact | null;

  if (winner === 'tanner' && (f = first((e, c) => (e.t === 'lynch' && e.to === seat && c.roles[seat] === 'tanner' ? {} : null)))) return { key: 'TOAI', fact: f };
  if ((f = first((e, c) => (e.t === 'bite' && e.out === 'turn' && e.to === seat && lived(c, seat) ? {} : null)))) return { key: 'HOA', fact: f };
  if (death?.e.t === 'grief') return { key: 'TINH_YEU', fact: { ...at(death.c), other: death.e.with, how: 'GRIEF' } };
  if (winner === 'lovers' && me.isAlive) {
    const pair = first((e) => (e.t === 'cupid' && (e.a === seat || e.b === seat) ? { other: e.a === seat ? e.b : e.a } : null));
    if (pair) return { key: 'TINH_YEU', fact: { other: pair.other, how: 'WIN' } };
  }
  // Hanged by the village without being of the Wolf side.
  if ((f = first((e, c) => (e.t === 'lynch' && e.to === seat && side(c.roles[seat]) !== 'werewolf' && c.roles[seat] !== 'tanner' ? { count: e.votes, how: e.votes > 1 ? 'VOTES' : undefined } : null)))) return { key: 'OAN', fact: f };
  // A hit is told before a miss.
  if ((f = first((e, c) => (e.t === 'poison' && e.by === seat && isBiting(c.roles[e.to]) ? { other: e.to } : null)))) return { key: 'DOC', fact: f };
  if ((f = first((e, c) => (e.t === 'shot' && e.by === seat && isBiting(c.roles[e.to]) ? { other: e.to } : null)))) return { key: 'TRUNG', fact: f };
  if ((f = first((e, c) => ((e.t === 'shot' || e.t === 'poison') && e.by === seat && side(c.roles[e.to]) === 'villager' ? { other: e.to } : null)))) return { key: 'TRAT', fact: f };
  if ((f = first((e, c) => (e.t === 'bite' && e.out === 'heal' && e.by === seat && lived(c, e.to) ? { other: e.to, how: e.to === seat ? 'SELF' : undefined } : null)))) return { key: 'CUU', fact: f };
  if ((f = first((e, c) => (e.t === 'bite' && e.out === 'guard' && e.by === seat && lived(c, e.to) ? { other: e.to, how: e.to === seat ? 'SELF' : undefined } : null)))) return { key: 'KHIEN', fact: f };
  if (winner === 'werewolves' && me.isAlive && isBiting(me.roleId)) return { key: 'LUON', fact: {} };
  if (winner === 'werewolves' && me.roleId === 'traitor') return { key: 'PHAN', fact: {} };
  if (death && death.c.k === 'night' && death.c.r === 1) return { key: 'KHO', fact: at(death.c) };

  if ((f = first((e) => (e.t === 'seer' && e.by === seat && e.wolf ? { other: e.to, how: 'SEER' } : null)))) return { key: 'TINH', fact: f };
  const hits = players.map(() => 0);
  for (const c of chapters) {
    for (const [voter, target] of c.votes ?? []) {
      if (target >= 0 && isBiting(c.roles[target]) && side(c.roles[voter]) !== 'werewolf') hits[voter]++;
    }
  }
  // One lucky slip is not an eye.
  if (hits[seat] >= 2 && hits[seat] === Math.max(...hits)) return { key: 'TINH', fact: { count: hits[seat], how: 'VOTES' } };

  if ((f = first((e, c) => (e.t === 'bite' && e.out === 'elder' && e.to === seat && lived(c, seat) ? {} : null)))) return { key: 'LI', fact: f };
  if ((f = first((e, c) => (e.t === 'bite' && (e.out === 'guard' || e.out === 'heal') && e.to === seat && lived(c, seat) ? { how: e.out === 'guard' ? 'GUARD' : 'HEAL' } : null)))) return { key: 'PHUC', fact: f };
  if (death && wolfSide && !(me.roleId === 'traitor' && death.c.k === 'night')) return { key: 'LO', fact: at(death.c) };
  if (me.roleId === 'tanner' && !first((e) => (e.t === 'lynch' && e.to === seat ? {} : null))) return { key: 'HUT', fact: {} };
  f = first((e) => {
    if (e.t !== 'cupid' || e.by !== seat || e.a === e.b) return null;
    return e.a === seat || e.b === seat ? { other: e.a === seat ? e.b : e.a, how: 'SELF' } : { other: e.a, third: e.b };
  });
  if (f) return { key: 'DUYEN', fact: f };
  if (winner === 'draw') return { key: 'HUE', fact: players.some((p) => p.isAlive) ? { how: quiet(chapters) ? 'QUIET' : 'ALIVE' } : {} };
  if (me.isAlive && side(dealt[seat]) === 'villager' && !wolfSide) return { key: 'THO', fact: {} };
  if (death && !wolfSide) return { key: 'NHO', fact: at(death.c) };
  return { key: 'VUI', fact: {} };
}

export function giftFor(story: MatchStory, players: StoryPlayer[], winner: string, seat: number, lang: Language): Gift | null {
  const me = players[seat];
  // This runs while the result screen is drawn: a record that does not say everyone's role gives no paper, never a crash.
  if (!me || !story.ch.length || story.ch.some((c) => players.some((_, i) => !ROLES[c.roles[i]]))) return null;
  const chapters = [...story.ch].sort((a, b) => a.r - b.r || (a.k === 'night' ? -1 : 1));
  const dealt = dealtRoles(story, players);
  const { key, fact } = pick(chapters, players, dealt, winner, seat);
  const l = lang === 'en' ? 1 : 0;
  const pool = LINES[fact.how ? `${key}_${fact.how}` : key];
  const [vi, en] = pool[hash(`${JSON.stringify(story.ch)}|${seat}`) % pool.length];
  const name = cleanName(me.name);
  // A name in the sentence is never broken across two lines.
  const whole = (i: number | undefined) => (i !== undefined && players[i] ? cleanName(players[i].name).replace(/ /g, '\u00a0') : '');
  const when = fact.k ? WHEN[fact.k][l] : '';
  const values: Record<string, string> = {
    n: whole(seat),
    o: whole(fact.other),
    p: whole(fact.third),
    t: when,
    d: String(fact.r ?? ''),
    c: String(fact.count ?? ''),
  };
  // "đêm 2" in the middle of a sentence, "Đêm 2" where it starts one.
  // The number stays on its word's line: "ngày / 2 Út Lém" reads as two of her.
  const template = (l ? en : vi).replace(/ \{d\}/g, '\u00a0{d}');
  const text = template.replace(/\{(\w)\}/g, (_, k: string, at: number, all: string) =>
    k === 't' && at > 0 && !/[.!?] $/.test(all.slice(0, at)) ? values.t.toLowerCase() : values[k],
  );
  const word = WORDS[key];
  return {
    key,
    word: word.text,
    meaning: word.en,
    line: text,
    name,
    // "Cupid (Thần Tình Yêu)" -> "Cupid". The role as dealt: what the player's card said.
    role: ROLES[dealt[seat]].name[lang].replace(/\s*\(.*\)$/, ''),
    mood: word.mood,
    fact,
  };
}
