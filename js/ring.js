// Ring progress display, adapted from the workout PWA's session ring.
// Pure display component: it holds no timer state. Callers compute the
// fraction and text from their own data and call updateRing() whenever
// they want; the same inputs always produce the same output.
//
// Styles: .ring* in css/app.css, colours from --ring-track / --ring-progress.

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEWBOX = 240;
const RADIUS = 108; // (VIEWBOX - stroke) / 2, leaves room for --ring-stroke
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function circle(className) {
  const c = document.createElementNS(SVG_NS, 'circle');
  c.setAttribute('class', className);
  c.setAttribute('cx', String(VIEWBOX / 2));
  c.setAttribute('cy', String(VIEWBOX / 2));
  c.setAttribute('r', String(RADIUS));
  return c;
}

// Builds the ring element. Insert it wherever it should appear.
export function createRing({ label = '', value = '', ariaLabel = 'Progress' } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'ring';
  wrap.setAttribute('role', 'progressbar');
  wrap.setAttribute('aria-valuemin', '0');
  wrap.setAttribute('aria-valuemax', '100');
  wrap.setAttribute('aria-label', ariaLabel);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'ring-svg');
  svg.setAttribute('viewBox', `0 0 ${VIEWBOX} ${VIEWBOX}`);
  svg.setAttribute('aria-hidden', 'true');

  const progress = circle('ring-progress');
  progress.style.strokeDasharray = String(CIRCUMFERENCE);
  svg.append(circle('ring-track'), progress);

  const center = document.createElement('div');
  center.className = 'ring-center';
  center.innerHTML = '<div class="ring-label"></div><div class="ring-value"></div>';

  wrap.append(svg, center);
  updateRing(wrap, { fraction: 0, label, value });
  return wrap;
}

// fraction: 0 = empty, 1 = full (clamped). The ring fills clockwise from
// 12 o'clock, so for a fast pass elapsed / target.
export function updateRing(ringEl, { fraction = 0, label, value } = {}) {
  const f = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
  const progress = ringEl.querySelector('.ring-progress');
  progress.style.strokeDashoffset = String(CIRCUMFERENCE * (1 - f));
  ringEl.setAttribute('aria-valuenow', String(Math.round(f * 100)));

  if (label !== undefined) ringEl.querySelector('.ring-label').textContent = label;
  if (value !== undefined) ringEl.querySelector('.ring-value').textContent = value;
}
