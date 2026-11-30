// Small chart kit: drawn at real pixel size, redrawn on resize, with one shared tooltip.
// Text uses text inks; series color only marks identity. Thin lines, 8px markers, recessive grid.
import { esc } from '../util.js';

let tip = null;
function tooltip() { if (!tip) { tip = document.createElement('div'); tip.className = 'chart-tip'; tip.setAttribute('role', 'tooltip'); document.body.append(tip); } return tip; }
export function showTip(html, x, y) { const t = tooltip(); t.innerHTML = html; t.style.opacity = 1; const w = t.offsetWidth; t.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + 'px'; t.style.top = (y - t.offsetHeight - 12 + scrollY) + 'px'; }
export function hideTip() { if (tip) tip.style.opacity = 0; }

/** Line chart. series: [{ name, color, pts: [[x, y], ...] }]. opts: { yMin, yMax, yFmt, xFmt, bands: [{ y, label }] } */
export function lineChart(box, series, opts = {}) {
  const draw = () => {
    const W = box.clientWidth, H = box.clientHeight || 220, pad = { l: 36, r: 12, t: 10, b: 24 };
    if (W < 80) return;
    const xs = series.flatMap(s => s.pts.map(p => p[0])), ys = series.flatMap(s => s.pts.map(p => p[1]));
    if (!xs.length) { box.innerHTML = '<p class="empty">Not enough history yet.</p>'; return; }
    const x0 = Math.min(...xs), x1 = Math.max(...xs) || x0 + 1;
    const y0 = opts.yMin ?? Math.floor(Math.min(...ys) - 1), y1 = opts.yMax ?? Math.ceil(Math.max(...ys) + 1);
    const X = v => pad.l + (x1 === x0 ? 0.5 : (v - x0) / (x1 - x0)) * (W - pad.l - pad.r), Y = v => pad.t + (1 - (v - y0) / (y1 - y0)) * (H - pad.t - pad.b);
    const ticks = []; const step = (y1 - y0) <= 4 ? 1 : (y1 - y0) <= 12 ? 2 : 5; for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) ticks.push(v);
    let svg = `<svg width="${W}" height="${H}" role="img" aria-label="${esc(opts.label || 'Line chart')}">`;
    (opts.zones || []).forEach((z, i) => { const a = Math.max(y0, z.from), b = Math.min(y1, z.to); if (b <= a) return;
      svg += `<rect x="${pad.l}" y="${Y(b)}" width="${W - pad.l - pad.r}" height="${Y(a) - Y(b)}" class="zone z${i % 2}"/><text x="${pad.l + 6}" y="${Y(b) + 13}" class="zl">${esc(z.label)}</text>`; });
    ticks.forEach(v => svg += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${pad.l - 6}" y="${Y(v) + 4}" class="ax" text-anchor="end">${opts.yFmt ? opts.yFmt(v) : v}</text>`);
    (opts.bands || []).forEach(b => { if (b.y > y0 && b.y < y1) svg += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(b.y)}" y2="${Y(b.y)}" class="band"/><text x="${W - pad.r}" y="${Y(b.y) - 4}" class="ax" text-anchor="end">${esc(b.label)}</text>`; });
    [x0, x1].forEach((v, i) => svg += `<text x="${X(v)}" y="${H - 6}" class="ax" text-anchor="${i ? 'end' : 'start'}">${opts.xFmt ? opts.xFmt(v) : v}</text>`);
    series.forEach(s => {
      if (!s.pts.length) return;
      svg += `<path d="${s.pts.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join('')}" class="ln" style="stroke:${s.color}"/>`;
      // no end dots: the lines read cleaner without them; hover still shows each value
    });
    svg += `<line class="xh" y1="${pad.t}" y2="${H - pad.b}" x1="-10" x2="-10"/><rect class="hit" x="${pad.l}" y="0" width="${W - pad.l - pad.r}" height="${H}"/></svg>`;
    box.innerHTML = svg;
    const hit = box.querySelector('.hit'), xh = box.querySelector('.xh');
    const at = ev => {
      const r = box.getBoundingClientRect(), px = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
      const v = x0 + (px - pad.l) / (W - pad.l - pad.r) * (x1 - x0);
      const near = xs.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a, xs[0]);
      xh.setAttribute('x1', X(near)); xh.setAttribute('x2', X(near));
      const rows = series.map(s => { const p = s.pts.find(q => q[0] === near); return p ? `<div><i style="background:${s.color}"></i>${esc(s.name)}<b>${opts.tipFmt ? opts.tipFmt(p[1]) : opts.yFmt ? opts.yFmt(p[1]) : p[1]}</b></div>` : ''; }).join('');
      showTip(`<small>${opts.xFmt ? opts.xFmt(near) : near}</small>${rows}`, r.left + X(near), r.top + pad.t);
    };
    hit.addEventListener('pointermove', at); hit.addEventListener('pointerdown', at); hit.addEventListener('pointerleave', () => { hideTip(); xh.setAttribute('x1', -10); xh.setAttribute('x2', -10); });
  };
  draw(); const ro = new ResizeObserver(draw); ro.observe(box);
}

/** Horizontal bars as HTML rows. rows: [{ label, value, max, color, text, note }] */
export function barRows(rows, opts = {}) {
  const max = opts.max ?? Math.max(...rows.map(r => r.value), 1);
  return `<div class="bars-h" role="list">${rows.map(r => `<div class="bh" role="listitem" tabindex="0" data-tip="${esc(r.tip || '')}">
    <span class="bh-l">${r.dot ? `<i class="dot" style="--c:${r.dot}"></i>` : ''}${esc(r.label)}</span>
    <span class="bh-track"><span class="bh-fill" style="width:${Math.max(1.5, Math.min(100, r.value / max * 100))}%;background:${r.color || 'var(--ink-2)'}"></span>${opts.mark != null ? `<span class="bh-mark" style="left:${opts.mark / max * 100}%"></span>` : ''}</span>
    <span class="bh-v">${esc(r.text)}</span></div>`).join('')}</div>`;
}
export function bindBarTips(root) {
  root.addEventListener('pointerover', e => { const b = e.target.closest('.bh[data-tip]'); if (b && b.dataset.tip) { const r = b.getBoundingClientRect(); showTip(esc(b.dataset.tip), r.left + r.width / 2, r.top); } });
  root.addEventListener('pointerout', e => { if (e.target.closest('.bh')) hideTip(); });
}
