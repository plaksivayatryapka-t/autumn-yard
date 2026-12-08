// On-screen controls for phones and tablets.
//  - left side: floating joystick (walk; push to the edge to run)
//  - right side: drag to look, pinch to zoom, quick tap = next dialogue line
//  - buttons: jump, sniff, meow; tapping the interaction prompt = E
// Everything feeds the same Input object the keyboard and mouse use.

export const isTouch = navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;

const STICK_R = 56; // px: joystick travel radius

export function setupTouch(input, promptEl) {
  document.body.classList.add('touch');
  const ui = document.createElement('div');
  ui.id = 'touch';
  ui.innerHTML = `
    <div id="stick"><div id="knob"></div></div>
    <div id="tbtns">
      <button data-key="KeyM" class="small">Meow</button>
      <button data-key="KeyF" class="small">Sniff</button>
      <button data-key="Space" class="big">Jump</button>
    </div>`;
  document.body.appendChild(ui);
  const stickEl = ui.querySelector('#stick'), knob = ui.querySelector('#knob');
  input.stick = { x: 0, y: 0 };

  // buttons act as held keys
  for (const b of ui.querySelectorAll('button')) {
    const code = b.dataset.key;
    const up = () => { input.keys.delete(code); b.classList.remove('on'); };
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); input.keys.add(code); input.pressed.add(code); b.classList.add('on'); });
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('pointerleave', up);
  }
  // the "E Pick up ..." prompt is itself the interact button
  promptEl.addEventListener('pointerdown', (e) => {
    if (!promptEl.classList.contains('show')) return;
    e.preventDefault(); e.stopPropagation();
    input.pressed.add('KeyE');
  });

  const stick = { id: null, ox: 0, oy: 0 };
  const looks = new Map(); // touch id -> { x, y, sx, sy, t }
  let pinchD = 0;
  const pinchDist = () => {
    const [a, b] = [...looks.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const isUi = (el) => el.closest && el.closest('#tbtns, #prompt, button, #end, #title, a');

  addEventListener('touchstart', (e) => {
    for (const t of e.changedTouches) {
      if (isUi(t.target)) continue;
      if (t.clientX < innerWidth * 0.42 && stick.id === null) {
        stick.id = t.identifier; stick.ox = t.clientX; stick.oy = t.clientY;
        stickEl.style.left = `${t.clientX}px`; stickEl.style.top = `${t.clientY}px`;
        stickEl.classList.add('on');
      } else {
        looks.set(t.identifier, { x: t.clientX, y: t.clientY, sx: t.clientX, sy: t.clientY, t: performance.now() });
        if (looks.size === 2) pinchD = pinchDist();
      }
    }
    if (e.cancelable && !isUi(e.target)) e.preventDefault();
  }, { passive: false });

  addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === stick.id) {
        let dx = t.clientX - stick.ox, dy = t.clientY - stick.oy;
        const d = Math.hypot(dx, dy);
        if (d > STICK_R) { dx *= STICK_R / d; dy *= STICK_R / d; }
        input.stick.x = dx / STICK_R; input.stick.y = dy / STICK_R;
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        stickEl.classList.toggle('run', d > STICK_R * 0.92);
      } else if (looks.has(t.identifier)) {
        const L = looks.get(t.identifier);
        if (looks.size === 1) { input.dx += (t.clientX - L.x) * 1.3; input.dy += (t.clientY - L.y) * 1.3; }
        L.x = t.clientX; L.y = t.clientY;
      }
    }
    if (looks.size === 2) {
      const d = pinchDist();
      input.wheel += (pinchD - d) / 45;
      pinchD = d;
    }
    if (e.cancelable) e.preventDefault();
  }, { passive: false });

  const end = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === stick.id) {
        stick.id = null; input.stick.x = 0; input.stick.y = 0;
        knob.style.transform = ''; stickEl.classList.remove('on', 'run');
      } else if (looks.has(t.identifier)) {
        const L = looks.get(t.identifier);
        // a quick tap without dragging skips to the next line of dialogue
        if (looks.size === 1 && performance.now() - L.t < 300 && Math.hypot(L.x - L.sx, L.y - L.sy) < 12) input.pressed.add('Enter');
        looks.delete(t.identifier);
      }
    }
  };
  addEventListener('touchend', end);
  addEventListener('touchcancel', end);
}

// Full screen + landscape on phones (must be called from a user gesture, e.g. the Play button)
export function goFullscreen() {
  const el = document.documentElement;
  const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : Promise.reject();
  p.then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
}
