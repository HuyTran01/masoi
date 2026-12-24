// Too old to play: say so instead of a blank screen or a reload button that cannot help.
// A plain ES5 file, run before the game bundle, which an old engine may not even parse (and no inline script: CSP).
// The two tests are the floor of Vite 8 and Tailwind 4: iOS 16.4 (lookbehind) and Chrome 111 (color-mix).
(function () {
  try {
    new RegExp('(?<=a)b');
    if (window.CSS && window.CSS.supports('color', 'color-mix(in srgb, red, red)')) return;
  } catch (e) {
    // falls through: too old
  }
  var lang = null;
  try {
    lang = window.localStorage.getItem('werewolf_lang');
  } catch (e) {
    // storage blocked: default language
  }
  var note = document.createElement('p');
  note.setAttribute('data-testid', 'too-old');
  note.style.cssText = 'margin:0;padding:40vh 24px 0;text-align:center;font:600 18px/1.5 sans-serif';
  note.textContent =
    lang && lang !== 'vi'
      ? 'This device needs iOS 16.4 or Chrome 111 or newer to play.'
      : 'Máy này cần iOS 16.4 hoặc Chrome 111 trở lên mới chơi được.';
  document.getElementById('root').appendChild(note);
  // main.tsx then leaves the page alone
  document.documentElement.setAttribute('data-too-old', '');
})();
