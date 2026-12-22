import * as THREE from 'three';
import type { RefObject } from 'react';
import { MAX_SEATS } from '../scene/types';
import type { Frame, SeatRig } from '../scene/types';
import { commonPlateMode, layoutNameplates, placeBubble, type LayoutMemory, type PlateItem, type PlateMode, type Rect } from './layoutNameplates';

const _projVec = new THREE.Vector3();

const _head = new THREE.Vector3();
let memory: LayoutMemory = new Map();
let hud: { key: string; rects: Rect[] } = { key: '', rects: [] };
const hoverUntil = new Map<string, number>();

/**
 * HUD boxes nameplates must avoid.
 * ponytail: any interactive overlay smaller than half the screen counts as HUD; re-read on resize,
 * phase change and once a second. Give HUD panels a data attribute if this ever misses one.
 */
function hudRects(w: number, h: number, phase: string): Rect[] {
  const key = `${w}x${h}|${phase}|${Math.floor(performance.now() / 1000)}`;
  if (key !== hud.key) {
    const rects = Array.from(document.querySelectorAll<HTMLElement>('.pointer-events-auto'), (el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0 && r.width * r.height < w * h * 0.5)
      .map((r) => ({ x: r.left, y: r.top, w: r.width, h: r.height }));
    hud = { key, rects };
  }
  return hud.rects;
}

/** Projects 3D seat positions onto the floating HTML nameplates and keeps them from overlapping. */
export function projectLabels(
  { st, activePlayers, isNightBlindfolded, isDirectLook, isVotingPhase, activeDeathCinematic }: Frame,
  { seats }: SeatRig,
  camera: THREE.PerspectiveCamera,
  container: HTMLDivElement,
  labelElsRef: RefObject<(HTMLDivElement | null)[]>,
  campfireLabelRef: RefObject<HTMLDivElement | null>
) {
  const cW = container.clientWidth;
  const cH = container.clientHeight;
  // Short landscape vote: the board above already names every seat and leaves the ring ~150px, so numbers only.
  const common = isVotingPhase && cH < 560 ? 'pill' : commonPlateMode(activePlayers.length, cW, cH);
  const now = performance.now();
  const hovered = st.hoveredPlayerId ?? (isDirectLook ? st.aimedPlayerId : null);
  if (hovered) hoverUntil.set(hovered, now + 2500);
  const items: PlateItem[] = [];
  const faces: Rect[] = [];
  const bodies: Array<Rect & { id: string }> = [];
  const shown = new Map<string, HTMLDivElement>();
  let ownBubble: { el: HTMLDivElement; x: number; y: number } | null = null;

  for (let i = 0; i < MAX_SEATS; i++) {
    const el = labelElsRef.current[i];
    const seat = seats[i];
    if (!el) continue;

    const id = seat.playerId;
    const isMeLabel = id === st.userPlayerId;
    const hide =
      !id ||
      (!seat.group.visible && !seat.ghostGroup.visible) ||
      st.isTitleScreen ||
      isNightBlindfolded ||
      (activeDeathCinematic && id !== activeDeathCinematic.victimId);
    _projVec.copy(seat.worldPos).project(camera);
    const x = (_projVec.x + 1) * 0.5 * cW;
    const y = (-_projVec.y + 1) * 0.5 * cH;
    // No plate for yourself (the HUD names you), but other plates still keep off your puppet.
    if (hide || isMeLabel || _projVec.z < -1 || _projVec.z > 1 || x < -40 || x > cW + 40 || y < -40 || y > cH + 40) {
      el.style.display = 'none';
      // Your own emote / prop-hit bubble still floats above your head (the chip itself stays invisible).
      if (isMeLabel && !hide && !isDirectLook && _projVec.z < 1 && el.querySelector('[data-bubble]')) {
        el.style.display = 'flex';
        el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) translate(-50%, -100%)`;
        ownBubble = { el, x, y };
      }
      if (isMeLabel && !hide && !isDirectLook && seat.group.visible) {
        seat.headGroup.getWorldPosition(_head);
        const top = _projVec.copy(_head).setY(_head.y + 0.2).project(camera).y;
        _head.project(camera);
        const size = Math.abs(top - _head.y) * cH;
        const [hx, hy] = [(_head.x + 1) * 0.5 * cW, (-_head.y + 1) * 0.5 * cH];
        bodies.push({ id, x: hx - size * 0.55, y: hy - size, w: size * 1.1, h: size * 2.8 });
      }
      continue;
    }

    const alive = el.dataset.alive === 'true';
    const selected = id === st.selectedTargetId || id === st.secondaryTargetId;
    const speaking = el.dataset.speaking === 'true';
    const mayor = el.dataset.mayor === 'true';
    const hover = (hoverUntil.get(id) ?? 0) > now;
    const mode: PlateMode =
      el.dataset.role === 'true' ? 'role' : !alive ? 'dead' : selected || speaking || mayor || hover ? 'focus' : common;
    el.dataset.mode = mode;
    el.style.display = 'flex';
    const footY = seat.group.visible ? (1 - _projVec.copy(seat.group.position).project(camera).y) * 0.5 * cH + 4 : undefined;
    items.push({
      id, x, y, footY, mode, selected, speaking, mayor, hovered: hover, seat: i,
      depth: camera.position.distanceTo(seat.worldPos),
      w: el.offsetWidth,
      h: el.offsetHeight,
    });
    shown.set(id, el);
    if (alive && seat.group.visible) {
      // keep plates off other players' faces
      seat.headGroup.getWorldPosition(_head);
      const top = _projVec.copy(_head).setY(_head.y + 0.2).project(camera).y;
      _head.project(camera);
      const size = Math.abs(top - _head.y) * cH;
      const [hx, hy] = [(_head.x + 1) * 0.5 * cW, (-_head.y + 1) * 0.5 * cH];
      faces.push({ x: hx - size / 2, y: hy - size / 2, w: size, h: size });
      bodies.push({ id, x: hx - size * 0.55, y: hy + size / 2, w: size * 1.1, h: size * 1.3 });
    }
  }

  // The abstain pill over the fire: placed first so no nameplate covers it.
  const campfire: Rect[] = [];
  const cfEl = campfireLabelRef.current;
  if (cfEl) {
    _projVec.set(0, 0.5, 0).project(camera); // on the fire itself, clear of the far puppets and their plates
    if (isVotingPhase && _projVec.z >= -1 && _projVec.z <= 1) {
      const sx = (_projVec.x + 1) * 0.5 * cW;
      const sy = (-_projVec.y + 1) * 0.5 * cH;
      cfEl.style.display = 'flex';
      cfEl.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0) translate(-50%, -100%)`;
      const [w, h] = [cfEl.offsetWidth, cfEl.offsetHeight];
      campfire.push({ x: sx - w / 2, y: sy - h, w, h });
    } else {
      cfEl.style.display = 'none';
    }
  }

  const res = layoutNameplates(items, { w: cW, h: cH }, [...hudRects(cW, cH, st.phase), ...campfire, ...faces], memory, bodies);
  memory = res.memory;
  const placed = new Map(res.placed.map((p) => [p.id, p]));
  for (const item of items) {
    const el = shown.get(item.id)!;
    const p = placed.get(item.id);
    if (!p) {
      el.style.display = 'none';
      continue;
    }
    el.dataset.mode = p.mode;
    el.style.zIndex = String(item.selected || item.speaking ? 30 : Math.max(1, 25 - Math.round(item.depth / 2)));
    el.style.transform = `translate3d(${Math.round(p.x + p.w / 2)}px, ${Math.round(p.y + p.h)}px, 0) translate(-50%, -100%)`;
    const line = el.querySelector<HTMLElement>('[data-leader]');
    if (line) {
      const dx = item.x - (p.x + p.w / 2);
      const dy = item.y - (p.y + p.h);
      line.style.display = p.leader ? 'block' : 'none';
      line.style.width = `${Math.hypot(dx, dy)}px`;
      line.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
    }
  }

  // Bubbles last: kept on screen and off other players' plates.
  const taken: Rect[] = [...hudRects(cW, cH, st.phase), ...campfire, ...res.placed];
  const yieldBubble = (el: HTMLElement, plate: Rect) => {
    const bubble = el.querySelector<HTMLElement>('[data-bubble]');
    if (!bubble) return;
    const size = { w: bubble.offsetWidth, h: bubble.offsetHeight };
    const r = placeBubble(plate, size, { w: cW, h: cH }, taken);
    taken.push(r);
    // offset from the CSS default: centred, 2px above the plate
    bubble.style.transform = `translate(${Math.round(r.x - (plate.x + plate.w / 2 - size.w / 2))}px, ${Math.round(r.y - (plate.y - size.h - 2))}px)`;
  };
  for (const p of res.placed) yieldBubble(shown.get(p.id)!, p);
  // cast: TypeScript does not see the assignment made inside the seat loop's branch
  const own = ownBubble as { el: HTMLDivElement; x: number; y: number } | null;
  if (own) {
    const [w, h] = [own.el.offsetWidth, own.el.offsetHeight];
    yieldBubble(own.el, { x: own.x - w / 2, y: own.y - h, w, h });
  }
}
