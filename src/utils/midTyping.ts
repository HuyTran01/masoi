// Is the keyboard mid-sentence? News that pops up by itself must neither take it nor be closed by it.

// Nightfall can lock the chat box under the typist's hands: keys that keep coming without this long a pause
// are still the same sentence.
const PAUSE_MS = 1500;
let until = -Infinity;

const isTextField = (el: EventTarget | null) =>
  typeof Element !== 'undefined' && el instanceof Element && el.matches('textarea, input:not([type="checkbox"], [type="radio"], [type="range"])');

if (typeof document !== 'undefined') {
  document.addEventListener(
    'keydown',
    (e) => {
      const now = performance.now();
      if (isTextField(e.target) || now < until) until = now + PAUSE_MS;
    },
    true
  );
}

/** In a text field now, or still typing after it went away. */
export const midTyping = () => isTextField(document.activeElement) || performance.now() < until;
