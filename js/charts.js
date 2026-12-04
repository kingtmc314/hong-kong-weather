/* Minimal SVG chart helpers. No external library. */
(function () {
  const NS = "http://www.w3.org/2000/svg";
  function el(name, attrs, parent) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function niceTicks(min, max, count) {
    const span = max - min || 1;
    const raw = span / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
    const start = Math.ceil(min / step) * step;
    const ticks = [];
    for (let v = start; v <= max + 1e-9; v += step) ticks.push(Math.round(v * 1000) / 1000);
    return ticks;
  }
  const tip = document.createElement("div");
  tip.className = "tip";
  document.addEventListener("DOMContentLoaded", () => document.body.appendChild(tip));

  function showTip(evt, text) {
    tip.textContent = text;
    tip.style.display = "block";
    const x = evt.pageX + 12, y = evt.pageY + 12;
    tip.style.left = Math.min(x, window.scrollX + document.documentElement.clientWidth - tip.offsetWidth - 8) + "px";
    tip.style.top = y + "px";
  }
  function hideTip() { tip.style.display = "none"; }

  /*
    spec = {
      width, height, margin,
      x: { type: 'linear'|'time', min, max, ticks: [values], format(v) , label },
      y: { min, max, ticks, format, label },
      series: [ { type: 'line'|'bars'|'points'|'band'|'hline'|'vline'|'segment', ... } ],
      dividerX: value  (vertical dashed divider between observed and forecast)
    }
  */
  // Theme colours come from CSS custom properties so the charts follow the page palette.
  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }
  function draw(container, spec) {
    container.innerHTML = "";
    const T = {
      grid: cssVar("--chart-grid", "#e5e5e5"),
      axis: cssVar("--chart-axis", "#333"),
      text: cssVar("--chart-text", "#333"),
      vline: cssVar("--chart-vline", "#666")
    };
    const cw = container.clientWidth;
    const W = spec.width || (cw > 0 ? Math.max(300, Math.round(cw)) : 900);
    const H = spec.height || (W < 480 ? Math.round(W * 0.72) : W < 760 ? 360 : 380);
    const m = Object.assign({ top: 16, right: 20, bottom: 48, left: 56 }, spec.margin || {});
    const iw = W - m.left - m.right, ih = H - m.top - m.bottom;
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" });
    if (spec.ariaLabel) { const t = el("title", {}, svg); t.textContent = spec.ariaLabel; }
    const xIsTime = spec.x.type === "time";
    const xv = v => {
      if (!xIsTime) return +v;
      if (typeof v === "number") return v;
      const s = String(v);
      return +new Date(s.length === 10 ? s + "T00:00:00Z" : s.replace(" ", "T") + "Z");
    };
    const x0 = xv(spec.x.min), x1 = xv(spec.x.max);
    const X = v => m.left + ((xv(v) - x0) / (x1 - x0 || 1)) * iw;
    const Y = v => m.top + ih - ((v - spec.y.min) / (spec.y.max - spec.y.min || 1)) * ih;

    // grid + y ticks
    const yticks = spec.y.ticks || niceTicks(spec.y.min, spec.y.max, 6);
    yticks.forEach(t => {
      el("line", { x1: m.left, x2: m.left + iw, y1: Y(t), y2: Y(t), stroke: T.grid }, svg);
      const tx = el("text", { x: m.left - 6, y: Y(t) + 4, "text-anchor": "end", "font-size": 12, fill: T.text }, svg);
      tx.textContent = spec.y.format ? spec.y.format(t) : t;
    });
    // x ticks
    (spec.x.ticks || []).forEach(t => {
      const tx = el("text", { x: X(t), y: m.top + ih + 18, "text-anchor": "middle", "font-size": 12, fill: T.text }, svg);
      tx.textContent = spec.x.format ? spec.x.format(t) : t;
    });
    // axes
    el("line", { x1: m.left, x2: m.left + iw, y1: m.top + ih, y2: m.top + ih, stroke: T.axis }, svg);
    el("line", { x1: m.left, x2: m.left, y1: m.top, y2: m.top + ih, stroke: T.axis }, svg);
    if (spec.x.label) {
      const t = el("text", { x: m.left + iw / 2, y: H - 8, "text-anchor": "middle", "font-size": 12, fill: T.text }, svg);
      t.textContent = spec.x.label;
    }
    if (spec.y.label) {
      const t = el("text", { transform: `translate(14 ${m.top + ih / 2}) rotate(-90)`, "text-anchor": "middle", "font-size": 12, fill: T.text }, svg);
      t.textContent = spec.y.label;
    }

    const dash = { dashed: "6 4", dotted: "2 3" };
    spec.series.forEach(s => {
      if (s.type === "band") {
        const pts = s.data.filter(p => p[1] != null && p[2] != null);
        if (!pts.length) return;
        const up = pts.map(p => `${X(p[0])},${Y(p[1])}`);
        const lo = pts.slice().reverse().map(p => `${X(p[0])},${Y(p[2])}`);
        el("polygon", { points: up.concat(lo).join(" "), fill: s.fill || "rgba(210,105,30,0.15)", stroke: "none" }, svg);
      } else if (s.type === "line") {
        let d = "", pen = false;
        s.data.forEach(p => {
          if (p[1] == null || Number.isNaN(p[1])) { pen = false; return; }
          d += (pen ? " L " : " M ") + X(p[0]) + " " + Y(p[1]);
          pen = true;
        });
        el("path", { d, fill: "none", stroke: s.color, "stroke-width": s.width || 1.6, "stroke-dasharray": dash[s.dash] || "" }, svg);
        if (s.tips) {
          s.data.forEach((p, i) => {
            if (p[1] == null) return;
            const c = el("circle", { cx: X(p[0]), cy: Y(p[1]), r: 7, fill: "transparent" }, svg);
            const text = s.tips[i];
            c.addEventListener("mousemove", e => showTip(e, text));
            c.addEventListener("mouseleave", hideTip);
          });
        }
      } else if (s.type === "bars") {
        const bw = s.barWidth != null ? s.barWidth : (iw / Math.max(1, s.data.length)) * 0.75;
        const base = s.base != null ? s.base : Math.max(spec.y.min, 0);
        s.data.forEach((p, i) => {
          if (p[1] == null) return;
          const yA = Y(Math.max(p[1], base)), yB = Y(Math.min(p[1], base));
          const r = el("rect", { x: X(p[0]) - bw / 2 + (s.offset || 0), y: yA, width: bw, height: Math.max(0.5, yB - yA), fill: p[2] || s.color }, svg);
          if (s.tips) {
            r.addEventListener("mousemove", e => showTip(e, s.tips[i]));
            r.addEventListener("mouseleave", hideTip);
          }
        });
      } else if (s.type === "points") {
        s.data.forEach((p, i) => {
          if (p[1] == null) return;
          const c = el("circle", { cx: X(p[0]), cy: Y(p[1]), r: p[3] || s.r || 2.5, fill: p[2] || s.color, "fill-opacity": s.opacity != null ? s.opacity : 0.8, stroke: s.stroke || "none" }, svg);
          if (s.tips) {
            c.addEventListener("mousemove", e => showTip(e, s.tips[i]));
            c.addEventListener("mouseleave", hideTip);
          }
        });
      } else if (s.type === "hline") {
        el("line", { x1: m.left, x2: m.left + iw, y1: Y(s.y), y2: Y(s.y), stroke: s.color, "stroke-dasharray": dash[s.dash] || "", "stroke-width": 1.2 }, svg);
        if (s.label) {
          const t = el("text", { x: m.left + iw - 4, y: Y(s.y) - 4, "text-anchor": "end", "font-size": 11, fill: s.color }, svg);
          t.textContent = s.label;
        }
      } else if (s.type === "vline") {
        el("line", { x1: X(s.x), x2: X(s.x), y1: m.top, y2: m.top + ih, stroke: s.color || T.vline, "stroke-dasharray": dash[s.dash] || "4 3" }, svg);
        if (s.label) {
          const right = X(s.x) > m.left + iw * 0.8;
          const t = el("text", { x: X(s.x) + (right ? -4 : 4), y: m.top + 12, "text-anchor": right ? "end" : "start", "font-size": 11, fill: s.color || T.vline }, svg);
          t.textContent = s.label;
        }
      } else if (s.type === "segment") {
        el("line", { x1: X(s.x), x2: X(s.x), y1: Y(s.y1), y2: Y(s.y2), stroke: s.color, "stroke-width": s.width || 3 }, svg);
        [s.y1, s.y2].forEach(y => el("line", { x1: X(s.x) - 6, x2: X(s.x) + 6, y1: Y(y), y2: Y(y), stroke: s.color, "stroke-width": 2 }, svg));
        if (s.tips) {
          const c = el("line", { x1: X(s.x), x2: X(s.x), y1: Y(s.y1), y2: Y(s.y2), stroke: "transparent", "stroke-width": 14 }, svg);
          c.addEventListener("mousemove", e => showTip(e, s.tips));
          c.addEventListener("mouseleave", hideTip);
        }
      } else if (s.type === "text") {
        const t = el("text", { x: X(s.x), y: Y(s.y), "font-size": s.size || 11, fill: s.color || T.text, "text-anchor": s.anchor || "start" }, svg);
        t.textContent = s.text;
      }
    });
    container.appendChild(svg);
  }

  function legend(container, items) {
    container.innerHTML = "";
    items.forEach(it => {
      const s = document.createElement("span");
      const i = document.createElement("i");
      i.className = it.kind || "";
      if (it.kind === "box" || it.kind === "dot") i.style.background = it.color; else i.style.borderTopColor = it.color;
      s.appendChild(i);
      s.appendChild(document.createTextNode(it.label));
      container.appendChild(s);
    });
  }

  window.Charts = { draw, legend, niceTicks };
})();
