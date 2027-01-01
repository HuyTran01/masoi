import { resultFocus, stelePoint } from '../camera/victory';
import * as THREE from 'three';
import type { RefObject } from 'react';
import { MAX_SEATS } from '../scene/types';
import type { Frame, SeatRig } from '../scene/types';
import { commonPlateMode, layoutNameplates, placeBubble, placeTalk, type LayoutMemory, type PlateItem, type PlateMode, type Rect } from './layoutNameplates';

const _projVec = new THREE.Vector3();

const _head = new THREE.Vector3();
let memory: LayoutMemory = new Map();
let hud: { key: string; rects: Rect[] } = { key: '', rects: [] };
const hoverUntil = new Map<string, number>();
/** A flying ghost crosses heads and plates all the time: once its chip has had to shrink it stays that small this long. */
const SHRUNK_MS = 4000;
const shrunk = new Map<string, { mode: PlateMode; until: number }>();

/**
 * HUD boxes nameplates must avoid.
 * ponytail: any interactive overlay smaller than half the screen counts as HUD; re-read on resize,
 * phase change and once a second. Give HUD panels a data attribute if this ever misses one.
 */
function hudRects(w: number, h: number, phase: string): Rect[] {
  const key = `${w}x${h}|${phase}|${Math.floor(performance.now() / 1000)}`;
  if (key !== hud.key) {
    const rects = Array.from(document.querySelectorAll<HTMLElement>('.pointer-events-auto:not(.invisible)'), (el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0 && r.width * r.height < w * h * 0.5)
      .map((r) => ({ x: r.left, y: r.top, w: r.width, h: r.height }));
    hud = { key, rects };
  }
  return hud.rects;
}

/** Projects 3D seat positions onto the floating HTML nameplates and keeps them from overlapping. */
export function projectLabels(
  { st, activePlayers, isNightBlindfolded, isDirectLook, isVotingPhase, activeDeathCinematic, bite }: Frame,
  { seats }: SeatRig,
  camera: THREE.PerspectiveCamera,
  container: HTMLDivElement,
  labelElsRef: RefObject<(HTMLDivElement | null)[]>,
  glancedAt: string | null = null,
  /** A strip of the scene no plate may cover (the lotus string). */
  keepClear: Rect | null = null
) {
  const cW = container.clientWidth;
  const cH = container.clientHeight;
  // From above a big screen has room between the seats: every name is tried, the layout turns those that collide to
  // numbers. A phone does not: trying names there left some seats with no plate at all.
  const common = st.cameraPreset === 'overhead' && Math.min(cW, cH) >= 500 ? 'name' : commonPlateMode(activePlayers.length, cW, cH);
  // The HUD already names everyone (vote board; phone seat grid at night): seat numbers only, except the one you picked.
  const numbersOnly = isVotingPhase || (st.phase === 'night' && Math.min(cW, cH) < 500);
  // Result screen: the only plate is on the tombstone of a winner who is gone (the hanged Tanner).
  const focus = st.gameWinner ? resultFocus(activePlayers, st.gameWinner) : null;
  const now = performance.now();
  const hovered = st.hoveredPlayerId ?? (isDirectLook ? st.aimedPlayerId : null);
  if (hovered) hoverUntil.set(hovered, now + 2500);
  const items: PlateItem[] = [];
  const drawn: Array<{ el: HTMLDivElement; item: PlateItem; standing: boolean }> = [];
  const faces: Array<Rect & { id: string }> = [];
  const bodies: Array<Rect & { id: string }> = [];
  const shown = new Map<string, HTMLDivElement>();
  /** How far each ghost's plate is drawn below (+) or above where it was laid out. */
  const rides = new Map<string, number>();
  const asked = new Map<string, PlateMode>();
  let ownBubble: { el: HTMLDivElement; x: number; y: number } | null = null;

  for (let i = 0; i < MAX_SEATS; i++) {
    const el = labelElsRef.current[i];
    const seat = seats[i];
    if (!el) continue;

    const id = seat.playerId;
    const isMeLabel = id === st.userPlayerId && !(st.gameWinner && resultFocus(activePlayers, st.gameWinner).fallen);
    const onTomb = Boolean(focus?.fallen && focus.seats.includes(i));
    el.dataset.winner = String(onTomb); // bright, with a trophy: the plate on a winner's tombstone
    const hide =
      !id ||
      (!onTomb && !seat.group.visible && !seat.ghostGroup.visible) ||
      // a tombstone says it already; the plate stays for tonight's news and for a ghost that walks
      (!onTomb && el.dataset.alive === 'false' && !seat.ghostGroup.visible && id !== st.selectedTargetId && !st.verdictIds?.includes(id)) ||
      st.isTitleScreen ||
      Boolean(st.farewell) || // nothing but the lanterns and their names
      (!onTomb && Boolean(st.gameWinner)) || // the result sheet names everyone
      isNightBlindfolded ||
      (activeDeathCinematic && id !== activeDeathCinematic.victimId) ||
      // the wolves' scene names only the one they are biting
      (bite && id !== bite.primaryTargetId && id !== bite.secondaryTargetId);
    _projVec.copy(seat.worldPos);
    if (id === glancedAt || st.verdictIds?.includes(id)) _projVec.y += 1.1; // dawn: the village is looking at their slumped body, clear it
    if (onTomb) {
      const stele = stelePoint(seat.homePos, 0.55);
      _projVec.set(stele.x, seat.homePos.y + 1.15, stele.z);
    }
    // A ghost hovers. Which chip and which place are decided as if it held still (else they flip with every bob), and
    // only the drawn height follows it.
    const bob = !onTomb && seat.ghostGroup.visible ? seat.ghostBobY : 0;
    let ride = 0;
    if (bob) {
      ride = (1 - _head.copy(_projVec).project(camera).y) * 0.5 * cH;
      _projVec.y -= bob;
    }
    _projVec.project(camera);
    const x = (_projVec.x + 1) * 0.5 * cW;
    const y = (-_projVec.y + 1) * 0.5 * cH;
    if (bob) rides.set(id!, (ride -= y));
    // No plate for yourself (the HUD names you), but other plates still keep off your puppet.
    if (hide || isMeLabel || _projVec.z < -1 || _projVec.z > 1 || x < -40 || x > cW + 40 || y < -40 || y > cH + 40) {
      el.style.display = 'none';
      // Your own emote / prop-hit bubble still floats above your head (the chip itself stays invisible).
      if (isMeLabel && !hide && !isDirectLook && _projVec.z < 1 && el.querySelector('[data-bubble]')) {
        el.style.display = 'flex';
        el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y + ride)}px, 0) translate(-50%, -100%)`;
        ownBubble = { el, x, y: y + ride };
      }
      if (isMeLabel && !hide && !isDirectLook && seat.group.visible) {
        seat.headGroup.getWorldPosition(_head);
        const top = _projVec.set(0, 0.2, 0).applyQuaternion(camera.quaternion).add(_head).project(camera).y;
        _head.project(camera);
        const size = Math.abs(top - _head.y) * cH;
        const [hx, hy] = [(_head.x + 1) * 0.5 * cW, (-_head.y + 1) * 0.5 * cH];
        faces.push({ id, x: hx - size / 2, y: hy - size / 2, w: size, h: size });
        bodies.push({ id, x: hx - size * 0.55, y: hy - size, w: size * 1.1, h: size * 2.8 });
      }
      continue;
    }

    const alive = el.dataset.alive === 'true';
    const selected = id === st.selectedTargetId || id === st.secondaryTargetId;
    // At vote the HUD board has every name and portrait: seat numbers only, except the one you picked.
    const speaking = !numbersOnly && el.dataset.speaking === 'true';
    const mayor = !numbersOnly && el.dataset.mayor === 'true';
    const hover = !numbersOnly && (hoverUntil.get(id) ?? 0) > now;
    const full = el.dataset.role === 'true' ? 'role' : !alive ? 'dead' : selected || speaking || mayor || hover ? 'focus' : common;
    const wanted: PlateMode = numbersOnly && !selected && !bite ? 'pill' : full;
    const ghost = !onTomb && seat.ghostGroup.visible && !selected;
    let kept = ghost ? shrunk.get(id!) : undefined;
    // the hold is over: forget where the small chip sat, or the layout would carry the full one there for a few
    // passes although there is no room for it
    if (kept && now >= kept.until) {
      shrunk.delete(id!);
      memory.delete(id!);
      kept = undefined;
    }
    const mode: PlateMode = kept && wanted !== 'pill' ? kept.mode : wanted;
    if (ghost) asked.set(id!, mode);
    el.dataset.mode = mode;
    el.style.display = 'flex';
    const footY = seat.group.visible ? (1 - _projVec.copy(seat.group.position).project(camera).y) * 0.5 * cH + 4 : undefined;
    const standing = alive && seat.group.visible;
    const item: PlateItem = {
      id, x, y, footY, mode, selected, speaking, mayor, hovered: hover, seat: i,
      depth: camera.position.distanceTo(_head.copy(seat.worldPos).setY(seat.worldPos.y - bob)),
      w: 0, // measured below
      h: 0,
    };
    items.push(item);
    drawn.push({ el, item, standing });
    shown.set(id, el);
    if (standing) {
      // keep plates off other players' faces
      seat.headGroup.getWorldPosition(_head);
      const top = _projVec.set(0, 0.2, 0).applyQuaternion(camera.quaternion).add(_head).project(camera).y;
      _head.project(camera);
      const size = Math.abs(top - _head.y) * cH;
      const [hx, hy] = [(_head.x + 1) * 0.5 * cW, (-_head.y + 1) * 0.5 * cH];
      faces.push({ id, x: hx - size / 2, y: hy - size / 2, w: size, h: size });
      // on a small screen the anchor lands inside the face: the plate stands on top of it instead
      item.y = Math.min(y, hy - size / 2 - 1);
      bodies.push({ id, x: hx - size * 0.55, y: hy + size / 2, w: size * 1.1, h: size * 1.3 });
    }
  }

  // Every plate is written above before any is measured here: a read after each write laid the page out once per seat.
  // A name that does not fit its chip becomes the seat number: "Minh Ho…" names nobody.
  const cut = drawn.filter(({ el, item }) => {
    if (item.mode === 'pill' || item.selected) return false;
    const name = el.querySelector<HTMLElement>('[data-name]');
    return Boolean(name && name.scrollWidth > name.clientWidth);
  });
  for (const { el, item } of cut) el.dataset.mode = item.mode = 'pill';
  for (const { el, item, standing } of drawn) {
    item.w = el.offsetWidth;
    item.h = el.offsetHeight;
    // The result sheet and the top edge leave the winner's plate little room: it stays above a bottom sheet, and
    // comes down to fit under the edge, role and all.
    if (!standing && el.dataset.winner === 'true') {
      const sheet = document.querySelector?.('[data-testid="game-over-modal"] > .ui-panel')?.getBoundingClientRect();
      if (sheet && sheet.width >= cW * 0.75) item.y = Math.min(item.y, sheet.top - 2);
      item.y = Math.max(item.y, item.h + 8);
    }
  }

  // A lantern's name shows for two seconds as it opens: living plates step aside instead of crossing it.
  const lanterns = Array.from(document.querySelectorAll('[data-lantern-name]'), (el) => el.getBoundingClientRect()).map((r) => ({ x: r.left, y: r.top, w: r.width, h: r.height }));
  const blocked = [...hudRects(cW, cH, st.phase), ...(keepClear ? [keepClear] : []), ...lanterns];
  const res = layoutNameplates(items, { w: cW, h: cH }, blocked, memory, bodies, faces, keepClear ?? undefined);
  memory = res.memory;
  // the thin line from a lifted plate down to its owner: a spoken line keeps off it too
  const leaders: Rect[] = [];
  const placed = new Map(res.placed.map((p) => [p.id, p]));
  for (const item of items) {
    const el = shown.get(item.id)!;
    const p = placed.get(item.id);
    if (!p) {
      el.style.display = 'none';
      continue;
    }
    if (asked.has(item.id) && asked.get(item.id) !== p.mode) shrunk.set(item.id, { mode: p.mode, until: now + SHRUNK_MS });
    el.dataset.mode = p.mode;
    // a plate away on its line goes under all the others, so the line never runs over anything written
    el.style.zIndex = String(item.selected || item.speaking ? 30 : p.leader && !el.querySelector('[data-bubble]') ? 0 : Math.max(1, 25 - Math.round(item.depth / 2)));
    el.style.transform = `translate3d(${Math.round(p.x + p.w / 2)}px, ${Math.round(p.y + p.h + (rides.get(item.id) ?? 0))}px, 0) translate(-50%, -100%)`;
    const line = el.querySelector<HTMLElement>('[data-leader]');
    if (line) {
      // the line ends on the head itself: the anchor floats above it, and off to one side at the screen's edge
      const run = p.line;
      const dx = run ? run.toX - run.x : 0;
      const dy = run ? run.toY - run.y : 0;
      line.style.display = run ? 'block' : 'none';
      line.style.marginLeft = `${run ? run.x - Math.round(p.x + p.w / 2) : 0}px`;
      line.style.width = `${Math.hypot(dx, dy)}px`;
      line.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
      // small boxes along it: one box round a slanting line would wall off everything beside it
      const steps = run ? Math.ceil(Math.hypot(dx, dy) / 16) : 0;
      for (let k = 0; k < steps; k++) {
        const [x, y] = [(run?.x ?? 0) + (dx * (dx < 0 ? k + 1 : k)) / steps, (run?.y ?? 0) + (dy * (dy < 0 ? k + 1 : k)) / steps];
        leaders.push({ x, y, w: Math.abs(dx) / steps + 1, h: Math.abs(dy) / steps });
      }
    }
  }

  // Bubbles keep off each plate where it is drawn, not where the layout counted it: a ghost's chip bobs, and a number
  // chip with a speaker in it is wider than the layout's.
  // (Read only when a bubble is up: it lays the page out once more.)
  const talkingNow = res.placed.some((p) => shown.get(p.id)!.querySelector('[data-bubble]'));
  const plates = !talkingNow ? res.placed : res.placed.map((p) => {
    const el = shown.get(p.id)!;
    const [w, h] = [el.offsetWidth, el.offsetHeight];
    return { ...p, x: p.x + (p.w - w) / 2, y: p.y + p.h + (rides.get(p.id) ?? 0) - h, w, h };
  });
  // Bubbles last: kept on screen and off other players' plates and faces.
  const taken: Rect[] = [...hudRects(cW, cH, st.phase), ...faces, ...plates];
  // offset from the CSS default: centred on the plate, sitting on its top edge
  const move = (bubble: HTMLElement, plate: Rect, r: Rect) =>
    (bubble.style.transform = `translate(${Math.round(r.x - (plate.x + plate.w / 2 - r.w / 2))}px, ${Math.round(r.y - (plate.y - r.h))}px)`);
  // Lines first, so other bubbles move round them: a line or its "typing" dots cover no face, name or button, or it is
  // not drawn and the mark in its owner's plate says who is talking. They keep off bodies and the lantern string too,
  // except that a sentence with no clean spot lies over those before it is cut. Dots go first (small, and they say who
  // is typing), then the newest sentence.
  // ponytail: not `keepClear`: plates stand there all match, a line passes over the lantern cord for a few seconds
  const clear: Rect[] = [...hudRects(cW, cH, st.phase), ...lanterns, ...faces, ...bodies, ...plates, ...leaders];
  const scenery = new Set<Rect>([...lanterns, ...bodies]);
  const talking = plates.flatMap((p) => {
    const el = shown.get(p.id)!;
    const bubble = el.querySelector<HTMLElement>('[data-bubble][data-talk]');
    return bubble ? [{ p, bubble, dots: Boolean(bubble.querySelector('[data-testid="character-typing-bubble"]')), order: Number(bubble.dataset.order) }] : [];
  });
  talking.sort((a, b) => Number(b.dots) - Number(a.dots) || b.order - a.order);
  // a phone has room for one sentence: the newest
  const only = Math.min(cW, cH) < 500 ? talking.find((t) => !t.dots) : undefined;
  for (const { p, bubble, dots } of talking) {
    let r: ReturnType<typeof placeTalk> = null;
    if (!only || dots || bubble === only.bubble) {
      const said = bubble.querySelector<HTMLElement>('[data-said]');
      // [rows, widest, type]: the whole sentence first, a long one wide so that it stays low; then in smaller type,
      // for a sideways phone whose top buttons leave little room
      const long = (said?.textContent?.length ?? 0) > 60;
      const widths = long ? ['19rem', '15rem', '24rem', '14rem', '12rem', '', '30rem'] : ['', '15rem', '19rem'];
      const whole: Array<[string, string, string]> = said
        ? [...widths.map((w): [string, string, string] => ['unset', w, '']), ...(long ? ['19rem', '17rem', '15rem', '14rem', '30rem'] : []).map((w): [string, string, string] => ['unset', w, '11px'])]
        : [['', '', '']];
      // every whole shape on a clean spot, then over a body; cut to three or two rows only when neither holds it
      const tries: Array<[[string, string, string], boolean]> = [
        ...whole.map((s): [[string, string, string], boolean] => [s, false]),
        ...(said ? [...whole.map((s): [[string, string, string], boolean] => [s, true]), [['3', '', ''], false] as [[string, string, string], boolean], [['2', '', ''], false] as [[string, string, string], boolean]] : []),
      ];
      // the try that fitted last pass goes first, so a bubble does not change shape while the camera drifts. The list is
      // walked from the top again four times a second, and when that try stops fitting; a line with no spot at all
      // waits for the next walk (each try is a forced layout)
      const last = Number(bubble.dataset.shape ?? -1);
      const now = performance.now();
      const again = now - Number(bubble.dataset.sought ?? -Infinity) >= 250;
      if (again) bubble.dataset.sought = String(now);
      const order = again ? [...(last >= 0 && last < whole.length ? [last] : []), ...tries.keys()] : last >= 0 ? [last, ...tries.keys()] : [];
      for (const i of order) {
        const [[rows, width, type], overBodies] = tries[i];
        if (said) {
          // with reduced motion every element has a 0.01 ms transition: a size read right after a change is the old one
          said.style.transitionProperty = said.parentElement!.style.transitionProperty = 'none';
          said.style.webkitLineClamp = rows;
          said.parentElement!.style.maxWidth = width;
          said.style.fontSize = type;
          said.style.lineHeight = type && '1.25';
        }
        // second round: the scenery (bodies, the lantern string) gives way; faces, names, buttons and lines never do
        r = placeTalk(p, { w: bubble.offsetWidth, h: bubble.offsetHeight }, { w: cW, h: cH }, overBodies ? clear.filter((o) => !scenery.has(o)) : clear);
        if (r) {
          bubble.dataset.shape = String(i);
          break;
        }
      }
      if (!r) delete bubble.dataset.shape;
    }
    bubble.style.visibility = r ? '' : 'hidden';
    if (!r) continue;
    clear.push(r);
    taken.push(r);
    bubble.style.setProperty('--tail', `${Math.round(r.tail)}px`);
    move(bubble, p, r);
  }
  const yieldBubble = (el: HTMLElement, plate: Rect) => {
    const bubble = el.querySelector<HTMLElement>('[data-bubble]:not([data-talk])');
    if (!bubble) return;
    bubble.style.visibility = ''; // the same node may have held a line with nowhere to go
    const size = { w: bubble.offsetWidth, h: bubble.offsetHeight };
    const r = placeBubble(plate, size, { w: cW, h: cH }, taken);
    taken.push(r);
    move(bubble, plate, r);
  };
  for (const p of plates) yieldBubble(shown.get(p.id)!, p);
  // cast: TypeScript does not see the assignment made inside the seat loop's branch
  const own = ownBubble as { el: HTMLDivElement; x: number; y: number } | null;
  if (own) {
    const [w, h] = [own.el.offsetWidth, own.el.offsetHeight];
    yieldBubble(own.el, { x: own.x - w / 2, y: own.y - h, w, h });
  }
}
