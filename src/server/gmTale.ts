// The finished match's story, sent by the moderator's device and relayed to the players' phones. It holds every
// secret of the match, so gmRooms keeps it only while the room has a result. It is rebuilt field by field: a phone
// draws whatever arrives.
import type { MatchStory, StoryChapter, StoryEvent } from '../game/matchStory.ts';
import { ROLES } from '../game/roles.ts';
import type { RoleId } from '../types/game.ts';

export interface GMTale {
  story: MatchStory;
  /** The players in seat order, as the story numbers them. */
  cast: Array<{ name: string; roleId: RoleId; isAlive: boolean }>;
}

// ponytail: a 20-seat match of 40 nights and days is about half of this; past it the phones get no story.
export const MAX_TALE_BYTES = 60_000;

/** The fields each event must carry; `by` is also optional on a bite and on cupid. */
const FIELDS: Record<StoryEvent['t'], string[]> = {
  bite: ['to', 'out'], guard: ['by', 'to'], poison: ['by', 'to'], seer: ['by', 'to', 'wolf'], cupid: ['a', 'b'], copy: ['by', 'to'],
  heir: ['by', 'role'], shot: ['by', 'to'], grief: ['to', 'with'], frenzy: ['by'], lynch: ['to', 'votes'], spared: ['tie'], sealed: [], fell: ['to'],
};
const OPTIONAL: Partial<Record<StoryEvent['t'], string[]>> = { bite: ['by'], cupid: ['by'], heir: ['from'], spared: ['tied'] };
const OUTS = ['dead', 'guard', 'heal', 'turn', 'elder'];

const isRole = (r: unknown): r is RoleId => typeof r === 'string' && Object.hasOwn(ROLES, r);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Undefined for anything malformed or too big. */
export function cleanTale(input: unknown): GMTale | undefined {
  if (!isObject(input) || !isObject(input.story) || JSON.stringify(input).length > MAX_TALE_BYTES) return undefined;
  const { cast } = input;
  const { ch } = input.story;
  if (!Array.isArray(cast) || cast.length < 4 || cast.length > 20 || !Array.isArray(ch) || !ch.length || ch.length > 80) return undefined;
  const n = cast.length;
  const seat = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < n;
  const valid: Record<string, (v: unknown) => boolean> = {
    to: seat, by: seat, a: seat, b: seat, from: seat, with: seat,
    tied: (v) => Array.isArray(v) && v.length === 2 && v.every(seat),
    votes: (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 40,
    wolf: (v) => typeof v === 'boolean',
    tie: (v) => typeof v === 'boolean',
    out: (v) => OUTS.includes(v as string),
    role: isRole,
  };

  const people: GMTale['cast'] = [];
  for (const p of cast) {
    if (!isObject(p) || typeof p.name !== 'string' || !isRole(p.roleId)) return undefined;
    people.push({ name: p.name.slice(0, 60), roleId: p.roleId, isAlive: p.isAlive === true });
  }

  const chapters: StoryChapter[] = [];
  for (const c of ch) {
    if (!isObject(c) || (c.k !== 'night' && c.k !== 'day') || !Number.isInteger(c.r)) return undefined;
    if (!Array.isArray(c.roles) || c.roles.length !== n || !c.roles.every(isRole) || !Array.isArray(c.ev) || c.ev.length > 60) return undefined;
    const ev: StoryEvent[] = [];
    for (const e of c.ev) {
      if (!isObject(e) || typeof e.t !== 'string' || !Object.hasOwn(FIELDS, e.t)) return undefined;
      const t = e.t as StoryEvent['t'];
      const out: Record<string, unknown> = { t };
      for (const key of [...FIELDS[t], ...(OPTIONAL[t] ?? [])]) {
        if (e[key] === undefined && !FIELDS[t].includes(key)) continue;
        if (!valid[key](e[key])) return undefined;
        out[key] = e[key];
      }
      ev.push(out as StoryEvent);
    }
    // A moderator's table records no ballots, so none are passed on.
    chapters.push({ k: c.k, r: c.r as number, ev, roles: [...c.roles] });
  }
  return { story: { v: 1, ch: chapters }, cast: people };
}
