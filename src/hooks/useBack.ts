import { useEffect, useRef } from 'react';

// Android / browser Back. Whatever can be closed registers itself here. While anything is registered, one extra
// history entry sits on top of the page, so Back lands inside the app: the newest entry of the stack is closed, then we
// step forward onto that same entry again (a fresh pushState with no tap can be skipped by Chrome on Back).
// ponytail: a second Back within the few ms that step takes is the browser's; only a script presses that fast.
const stack: { current: () => void }[] = [];
const MARK = 'masoiBack';
let url = ''; // the address to keep: the entry underneath may carry an older ?gm= / ?room=
let moving = false; // our own back() / forward() is in flight
let ahead = false; // the guard entry is still there, one step forward

const onGuard = () => Boolean(window.history.state?.[MARK]);

function sync() {
  if (moving) return;
  url = window.location.href;
  if (stack.length && !onGuard()) {
    moving = ahead;
    if (ahead) window.history.forward();
    else window.history.pushState({ [MARK]: 1 }, '');
    ahead = false;
  } else if (!stack.length && onGuard()) {
    moving = true;
    window.history.back();
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    const own = moving;
    moving = false;
    if (url) window.history.replaceState(window.history.state, '', url);
    // Off the guard by anyone's hand, ours included: it is still one step forward, to be reused without a push.
    if (!onGuard()) {
      ahead = true;
      if (!own) stack[stack.length - 1]?.current();
    }
    window.setTimeout(sync); // after React has committed what the handler closed
  });
  window.setTimeout(sync); // a reload can leave us on the guard entry with nothing open
}

/** history.replaceState that keeps the guard entry and survives a Back. */
export function replaceUrl(next: string): void {
  window.history.replaceState(window.history.state, '', next);
  url = window.location.href;
}

/** While `active`, Back calls `onBack`. `base`: a whole screen (match, lobby), always under the sheets opened on it. */
export function useBack(active: boolean, onBack: () => void, base = false): void {
  const ref = useRef(onBack);
  ref.current = onBack;
  useEffect(() => {
    if (!active) return;
    if (base) stack.unshift(ref);
    else stack.push(ref);
    window.setTimeout(sync);
    return () => {
      stack.splice(stack.indexOf(ref), 1);
      window.setTimeout(sync);
    };
  }, [active, base]);
}
