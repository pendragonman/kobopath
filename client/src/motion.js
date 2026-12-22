// The phone's "remove animations" setting.
export const lessMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// Flies a copy of a card from one place to another. `target` may itself be
// moving (a sheet sliding up): it's measured every frame, so the copy always
// lands exactly on it. Returns a function that stops the flight.
export function flyCard(from, target, onLand, duration = 420) {
  const start = from.getBoundingClientRect();
  const copy = from.cloneNode(true);
  copy.setAttribute("aria-hidden", "true");
  copy.removeAttribute("id");
  copy.tabIndex = -1;
  copy.classList.add("is-flying");
  document.body.appendChild(copy);

  let frame;
  const place = (rect, lift) => {
    copy.style.width = `${rect.width}px`;
    copy.style.height = `${rect.height}px`;
    copy.style.transform = `translate(${rect.left}px, ${rect.top}px) rotate(${-2.5 * lift}deg) scale(${1 + 0.05 * lift})`;
  };
  place(start, 0);

  const stop = () => {
    cancelAnimationFrame(frame);
    copy.remove();
  };
  const began = performance.now();
  const step = (now) => {
    const t = Math.min(1, Math.max(0, (now - began) / duration));
    if (t === 1 || !target.isConnected) {
      stop();
      onLand();
      return;
    }
    const end = target.getBoundingClientRect();
    const p = easeInOut(t);
    const mix = (a, b) => a + (b - a) * p;
    place(
      {
        left: mix(start.left, end.left),
        top: mix(start.top, end.top),
        width: mix(start.width, end.width),
        height: mix(start.height, end.height),
      },
      Math.sin(Math.PI * t)
    );
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return stop;
}
