// A line nobody asked for: the code draws what it is about (one intent, one person, one real fact) and the model only
// writes the sentence. Left to choose, the model always took the loudest subject, so the whole table said one thing.
import { ABSTAIN, namesDead, plainName } from './botAi.ts';

export type IntentKind =
  | 'tease'
  | 'suspect'
  | 'defend'
  | 'askVote'
  | 'mourn'
  | 'whyBitten'
  | 'whoGains'
  | 'quiet'
  | 'claim'
  | 'blind'
  | 'waitSeer'
  | 'iAmVillager'
  | 'deck'
  | 'sigh'
  | 'offtopic' | 'slip' | 'dodge';

export interface Draw {
  kind: IntentKind;
  at?: string;
  vi: string;
  en: string;
  /** The morning's first word on a death: the line has to say this name. */
  dead?: string;
}

/** What the table has already drawn: today's, except `aimed`, which lasts the match. */
export interface IntentLog {
  drawn: Array<{ kind: IntentKind; at?: string }>;
  /** Lines drawn at each seat. */
  aimed: Record<string, number>;
  /** Angles already taken this match ("sigh:2"): no two lines of a match are asked for the same way. */
  angles?: string[];
}

export interface IntentCtx {
  /** Wants to be hanged (decided in code from its role): it draws the clumsy moves far more often. */
  lure?: boolean;
  me: string;
  day: number;
  seats: Array<{ id: string; name: string; alive: boolean; bot: boolean }>;
  /** Today's village lines, oldest first. */
  lines: Array<{ from: string; text: string }>;
  /** This bot's head, as far as it speaks from it. */
  suspects: Array<{ id: string; why: string }>;
  trusts: string[];
  /** Ballots on the board now, and yesterday's. */
  votes: Array<{ voterId: string; targetId: string }>;
  yesterday: Array<{ voter: string; target: string }>;
  switched: Array<{ by: string; from: string; to: string }>;
  /** Body language seen lately ("Huy ném trứng Vy"). */
  acts: string[];
  argued: Array<{ by: string; at: string }>;
  /** Who was bitten last night. */
  victim?: string;
  seerInDeck: boolean;
  /** Seer claims heard, and whoever a claim points at. */
  claim?: { by: string; at?: string; today?: boolean };
  /** The morning's share of talk about the night is used up. */
  nightDone: boolean;
  /** The persona's pull towards some kinds. */
  likes?: Partial<Record<IntentKind, number>>;
  /** The bots have been tossing this about: the line has to be about something else. */
  looped?: string;
}

/** Talk about last night, whoever starts it: at most this many lines a morning. */
export const NIGHT_LINES = 2;
type Angle = [vi: string, en: string];
/** Kinds that go after nobody and answer nothing. */
const FILLERS: IntentKind[] = ['deck', 'sigh', 'offtopic', 'waitSeer', 'iAmVillager', 'blind'];
export const NIGHT_KINDS: IntentKind[] = ['mourn', 'whyBitten', 'whoGains', 'quiet'];

/** True when a line is about the night just gone. */
export const aboutNight = (line: string, victim?: string): boolean =>
  /đêm qua|hồi đêm|bị cắn|sói cắn|last night|got bitten/i.test(line) || Boolean(victim && line.toLowerCase().includes(victim.toLowerCase()));

export function drawIntent(log: IntentLog, c: IntentCtx, rng: () => number): Draw {
  const alive = new Map(c.seats.filter((s) => s.alive && s.id !== c.me).map((s) => [s.id, s]));
  // the speaker's own name in a fact reads as somebody else: it is "you"
  const ME = '\u0001';
  const mine = c.seats.find((s) => s.id === c.me)?.name ?? ME;
  const nm = (id: string) => (id === c.me ? ME : (c.seats.find((s) => s.id === id)?.name ?? '?'));
  const out: Array<Draw & { w: number; angles?: Angle[] }> = [];
  const add = (kind: IntentKind, w: number, vi: string, en: string, at?: string) => {
    if (at === undefined || alive.has(at)) out.push({ kind, ...(at ? { at } : {}), vi, en, w: w * (c.likes?.[kind] ?? 1) });
  };
  // several different things to do under one kind: asked one way only, the model wrote one sentence match after match
  const ways = (kind: IntentKind, w: number, angles: Angle[]) => out.push({ kind, vi: '', en: '', w: w * (c.likes?.[kind] ?? 1), angles });

  for (const s of c.switched.slice(-3)) {
    const [from, to] = [s.from, s.to].map((id) => (id === ABSTAIN ? 'trắng' : nm(id)));
    const [was, now] = [s.from, s.to].map((id) => (id === ABSTAIN ? 'nobody' : nm(id)));
    add('tease', 2.5, `Chọc ${nm(s.by)}: vừa đổi phiếu từ ${from} sang ${to}.`, `Tease ${nm(s.by)}: just moved their vote from ${was} to ${now}.`, s.by);
  }
  const first = c.votes.find((v) => v.voterId !== c.me && v.targetId !== ABSTAIN);
  if (first) add('tease', 2, `Chọc ${nm(first.voterId)}: là người bỏ phiếu đầu tiên, vào ${nm(first.targetId)}.`, `Tease ${nm(first.voterId)}: fastest ballot at the table, on ${nm(first.targetId)}.`, first.voterId);
  const hot = c.argued.filter((a) => a.by !== c.me && alive.has(a.by)).pop();
  if (hot) add('tease', 2, `Chọc ${nm(hot.by)}: đang hăng chuyện ${nm(hot.at)}.`, `Tease ${nm(hot.by)}: has been going hard at ${nm(hot.at)}.`, hot.by);
  const act = c.acts[c.acts.length - 1];
  const actor = act ? [...alive.values()].find((s) => act.startsWith(`${s.name} `)) : undefined;
  if (act && actor) add('tease', 2, `Ngoài sân vừa có: ${act.split(mine).join(ME)}. Nói một câu về chuyện đó, chọc ${actor.name}.`, `In the yard just now: ${act.split(mine).join(ME)}. Say something about it at ${actor.name}.`, actor.id);

  for (const s of c.suspects.slice(0, 2)) add('suspect', 3, `Nói bạn đang nghi ${nm(s.id)}, lý do: ${s.why}.`, `Say you suspect ${nm(s.id)}, because: ${s.why}.`, s.id);

  for (const id of c.trusts) add('defend', 2, `Bênh ${nm(id)}, người bạn đang tin.`, `Stick up for ${nm(id)}, whom you trust.`, id);
  const piled = [...alive.keys()].filter((id) => c.votes.filter((v) => v.targetId === id).length >= 2 || c.argued.filter((a) => a.at === id).length >= 2);
  for (const id of piled.filter((x) => !c.trusts.includes(x))) add('defend', 1.2, `${nm(id)} đang bị dồn. Lên tiếng bênh hoặc bảo từ từ.`, `${nm(id)} is being piled on. Stick up for them or say slow down.`, id);

  for (const v of c.yesterday) {
    if (v.voter === c.me || v.target === ABSTAIN) continue;
    add('askVote', 3 / Math.max(1, c.yesterday.length / 3), `Hỏi ${nm(v.voter)}: sao hôm qua vote ${v.target === c.me ? 'bạn' : nm(v.target)}.`, `Ask ${nm(v.voter)} why they voted ${v.target === c.me ? 'you' : nm(v.target)} yesterday.`, v.voter);
  }

  if (!c.nightDone && c.victim) {
    const dead = nm(c.victim);
    // on the first morning nobody has said or done anything yet: without this the model makes it up
    const [novi, noen] = c.day === 1 ? [' Chưa ai kịp nói hay làm gì, đừng bịa.', ' Nobody has said or done anything yet: make nothing up.'] : ['', ''];
    // equal weights: these open the morning, and no one way of opening should turn up in more than a match in ten
    ways('mourn', 1.5, [
      [`Tiếc ${dead}, người chết đêm qua.`, `Feel sorry for ${dead}, who died last night.`],
      [`Báo cho cả bàn ${dead} mất rồi và hỏi có ai biết gì không.`, `Tell the table ${dead} is gone and ask whether anybody knows anything.`],
      [`Nghĩ tới đêm nay sau cái chết của ${dead}: nói bạn thấy sao, bằng chữ của bạn.`, `Think of tonight after what happened to ${dead}: say how you feel about it, in your own words.`],
      [`Đùa nhẹ một câu tiễn ${dead}.`, `See ${dead} off with a light joke.`],
    ]);
    ways('whyBitten', 1.5, [
      [`Đoán vì sao Sói cắn ${dead}.${novi}`, `Guess why the wolves bit ${dead}.${noen}`],
      [`Bảo một cái chết chưa nói lên được gì, khuyên đừng suy diễn từ chuyện ${dead}.`, `Say one death tells nothing yet and nobody should read into ${dead}.`],
      [`Hỏi cả bàn: theo mọi người Sói chọn mục tiêu kiểu gì.`, `Ask the table how they think the wolves choose whom to bite.`],
      [`Nhắc rằng cắn ${dead} thì Sói đỡ bị để ý, nên khó lần ra.`, `Point out that biting ${dead} draws little attention, so it will be hard to trace.`],
    ]);
    ways('whoGains', 1.5, [
      [`Nói ${dead} chết thì ai được lợi.${novi}`, `Say who gains from ${dead} dying.${noen}`],
      [`${dead} chết rồi: rủ mỗi người nói một câu để nghe giọng nhau.`, `${dead} is dead: get everybody to say one thing so you can hear them.`],
      [`${dead} chết rồi: khuyên hôm nay chưa nên treo ai, vì phe Dân không còn nhiều người để mất.`, `${dead} is dead: say not to rush a hanging, the village cannot lose many more.`],
      [`${dead} chết rồi: nói bạn sẽ để ý xem ai phản ứng lạ.`, `${dead} is dead: say you will watch who reacts oddly.`],
    ]);
  } else if (!c.nightDone && c.day > 1) add('quiet', 2, 'Đoán vì sao đêm qua không ai chết.', 'Guess why nobody died last night.');

  if (c.claim) add('claim', c.claim.today ? 5 : 1, `${c.claim.by === c.me ? 'Bạn đã khai vai' : `${nm(c.claim.by)}${alive.has(c.claim.by) ? ' (vẫn đang sống)' : ''} đã khai vai`}${c.claim.at ? ` và chỉ ${c.claim.at === c.me ? 'bạn' : nm(c.claim.at)}` : ''}. Nói một câu về lời khai đó: tin, ngờ, hoặc hỏi người trong cuộc.`, `A role was claimed${c.claim.at ? ` naming ${c.claim.at === c.me ? 'you' : nm(c.claim.at)}` : ''}. Say whether you buy it, or question somebody in it.`);

  ways('blind', 0.7, [
    ['Thú thật là bạn chưa có gì để bám, phiếu của bạn chỉ là đoán.', 'Admit you have nothing to go on, your vote will only be a guess.'],
    ['Đề nghị hôm nay bỏ phiếu trắng.', 'Suggest a blank vote today.'],
    ['Hỏi một người xem họ định bỏ cho ai, vì bạn chưa có ý gì.', 'Ask somebody where their vote is going, you have no idea yourself.'],
    ['Giục mọi người đừng để tới phút chót mới bỏ phiếu.', 'Tell people not to leave their votes to the last minute.'],
  ]);
  if (c.seerInDeck && !c.claim)
    ways('waitSeer', 0.8, [
      ['Kêu chờ Tiên Tri lên tiếng rồi hãy treo.', 'Say to wait for the Seer before hanging anybody.'],
      ['Dặn Tiên Tri đừng khai vội kẻo Sói cắn.', 'Tell the Seer not to claim too early or the wolves will take them.'],
      ['Nói chưa có thông tin thì dễ treo nhầm, nên cẩn thận.', 'Say that without information it is easy to hang the wrong one.'],
      ['Hỏi ai cầm vai biết thông tin thì gợi ý nhẹ cho làng.', 'Ask whoever holds an information role to drop the village a hint.'],
    ]);
  ways('iAmVillager', 0.5, [
    ['Tự khai bạn là dân, dù chẳng ai hỏi.', 'Say you are a plain villager, unasked.'],
    ['Mời ai đang ngờ bạn cứ hỏi, bạn sẵn lòng trả lời.', 'Invite whoever doubts you to ask, you will answer.'],
    ['Kể rằng đêm qua bạn không hay biết chuyện gì.', 'Say you noticed nothing at all last night.'],
    ['Than chuyện lá Dân không cho bạn biết thêm điều gì.', 'Grumble that a plain card tells you nothing extra.'],
  ]);
  ways('deck', c.day === 1 ? 1 : 0.4, [
    ['Đoán xem ván này mấy Sói, có những vai gì.', 'Guess how many wolves and which roles are in this game.'],
    ['Hỏi cả bàn ván này có những vai nào.', 'Ask the table which roles are in this game.'],
    ['Đoán xem ván này kết thúc sớm hay muộn.', 'Guess whether this match ends fast or drags on.'],
    ['Nêu ý kiến: số người cỡ này có lợi cho Sói hay cho Dân.', 'Say whether a table this size helps the wolves or the village.'],
  ]);
  // a slip, a dodge, a lazy argument: anybody does one now and then, somebody who wants to be hanged far more often
  const lure = c.lure ? 8 : 1;
  if (c.lines.some((l) => l.from === c.me)) add('slip', 0.15 * lure, 'Lỡ miệng nói trái với câu bạn vừa nhắn.', 'Slip up: say something that contradicts your last line.');
  add('dodge', 0.2 * lure, 'Né tránh: nói lấp lửng, không đi thẳng vào chuyện.', 'Be evasive, as if you were hiding something.');
  ways('sigh', 0.7, [
    ['Than về chuyện ván này khó lần ra đầu mối.', 'Grumble that this match is a muddle.'],
    ['Phàn nàn rằng cả bàn chưa đưa ra được điều gì cụ thể.', 'Grumble that everybody talks in generalities.'],
    ['Than chuyện bạn cân tới cân lui vẫn chưa chọn được người.', 'Grumble that you have thought and thought and got nobody.'],
    ['Than chuyện chơi trò này phải canh chừng nhau.', 'Grumble that having to watch everyone is tiring.'],
  ]);
  ways('offtopic', 0.4, [
    ['Nói một chuyện ngoài lề về cái bụng của bạn lúc này.', 'Say something off topic: you are hungry.'],
    ['Nói một chuyện ngoài lề về đường truyền bên bạn không ổn.', 'Say something off topic: your connection is lagging.'],
    ['Nói một chuyện ngoài lề: bạn mới rời máy một lát rồi quay lại.', 'Say something off topic: you just got back with a drink.'],
    ['Nói một chuyện ngoài lề về đống lửa hay trời tối ngoài sân.', 'Say something off topic about the campfire or the dark yard.'],
    ['Nói một chuyện ngoài lề về việc bạn đang thèm ngủ.', 'Say something off topic: you are sleepy.'],
  ]);

  // no kind twice in four lines; the stock remarks once a day; nobody a third line in a row; the person is nobody's
  // favourite target
  const STOCK: IntentKind[] = ['waitSeer', 'blind', 'iAmVillager', 'deck'];
  const recent = log.drawn.slice(-3);
  const [a, b] = log.drawn.slice(-2);
  const tired = a && b && a.at === b.at ? a.at : undefined;
  const least = Math.min(...c.seats.filter((s) => s.alive && s.bot).map((s) => log.aimed[s.id] ?? 0));
  const open = out.filter(
    (d) =>
      !(STOCK.includes(d.kind) ? log.drawn : recent).some((r) => r.kind === d.kind) &&
      (d.at === undefined || (d.at !== tired && (alive.get(d.at)!.bot || (log.aimed[d.at] ?? 0) <= least)))
  );
  // people sit down and say who died before anything else: until a line has, it is all a line can be about
  const dead = c.victim ? nm(c.victim) : undefined;
  const last = log.drawn[log.drawn.length - 1];
  const owed =
    dead && dead !== ME && !c.nightDone && !(last && NIGHT_KINDS.includes(last.kind)) && !c.lines.some((l) => namesDead(l.text, dead, c.seats.map((s) => plainName(s.name))));
  // three recent kinds out of seven that need nothing: something is always open
  // the bots have gone round one subject long enough: something that needs nobody and nothing said
  const other = c.looped ? out.filter((d) => FILLERS.includes(d.kind)) : [];
  const pool = owed ? out.filter((d) => NIGHT_KINDS.includes(d.kind)) : other.length ? other : open.length ? open : out.filter((d) => d.at === undefined);
  let at = rng() * pool.reduce((n, d) => n + d.w, 0);
  const picked = pool.find((d) => (at -= d.w) <= 0) ?? pool[pool.length - 1];
  log.drawn = [...log.drawn, { kind: picked.kind, ...(picked.at ? { at: picked.at } : {}) }].slice(-8);
  if (picked.at) log.aimed[picked.at] = (log.aimed[picked.at] ?? 0) + 1;
  const { w: _w, angles, ...draw } = picked;
  if (angles) {
    const used = log.angles ?? [];
    const fresh = angles.map((_, i) => i).filter((i) => !used.includes(`${picked.kind}:${i}`));
    const from = fresh.length ? fresh : angles.map((_, i) => i);
    const i = from[Math.floor(rng() * from.length) % from.length];
    [draw.vi, draw.en] = angles[i];
    log.angles = [...used, `${picked.kind}:${i}`].slice(-60);
  }
  const out_ = { ...draw, vi: draw.vi.split(ME).join('bạn'), en: draw.en.split(ME).join('you') };
  return owed ? { ...out_, vi: `${out_.vi} Gọi đúng tên ${dead}.`, en: `${out_.en} Say the name ${dead}.`, dead } : out_;
}
