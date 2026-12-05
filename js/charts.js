/* Interactive SVG chart helpers. No external library.
   Features: crosshair & nearest-point snapping, multi-series tooltip, click-to-pin,
   drag-to-zoom + double-click / button reset, SVG export, and interactive legend toggle/highlight. */
(function () {
  const NS = "http://www.w3.org/2000/svg";
  let clipSeq = 0;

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

  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  function isTc() {
    return document.documentElement.lang !== "en";
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  // Shared floating tooltip card
  const tip = document.createElement("div");
  tip.className = "tip tip--rich";
  document.addEventListener("DOMContentLoaded", () => document.body.appendChild(tip));

  function positionTip(pageX, pageY) {
    tip.style.display = "block";
    const vw = window.scrollX + document.documentElement.clientWidth;
    const vh = window.scrollY + document.documentElement.clientHeight;
    let left = pageX + 14;
    let top = pageY + 14;
    if (left + tip.offsetWidth > vw - 10) left = Math.max(window.scrollX + 8, pageX - tip.offsetWidth - 14);
    if (top + tip.offsetHeight > vh - 10) top = Math.max(window.scrollY + 8, pageY - tip.offsetHeight - 14);
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  }

  function showTipHtml(pageX, pageY, html) {
    tip.innerHTML = html;
    positionTip(pageX, pageY);
  }

  function hideTip() {
    tip.style.display = "none";
  }

  function parseX(v, isTime) {
    if (!isTime) return +v;
    if (typeof v === "number") return v;
    const s = String(v);
    return +new Date(s.length === 10 ? s + "T00:00:00Z" : s.replace(" ", "T") + "Z");
  }

  function formatZoomTimeTick(ms, spanMs) {
    const d = new Date(ms);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    const hh = String(d.getUTCHours()).padStart(2, "0");
    const mm = String(d.getUTCMinutes()).padStart(2, "0");
    if (spanMs <= 3 * 86400000) return `${m}/${day} ${hh}:${mm}`;
    if (spanMs <= 200 * 86400000) return `${m}/${day}`;
    if (spanMs <= 1200 * 86400000) return `${y}-${m}`;
    return String(y);
  }

  function downloadSvg(svg, title) {
    const clone = svg.cloneNode(true);
    clone.setAttribute("xmlns", NS);
    const bg = cssVar("--surface", "#ffffff");
    const vb = (svg.getAttribute("viewBox") || "0 0 900 380").split(/\s+/);
    const rect = document.createElementNS(NS, "rect");
    rect.setAttribute("x", vb[0] || "0");
    rect.setAttribute("y", vb[1] || "0");
    rect.setAttribute("width", vb[2] || "900");
    rect.setAttribute("height", vb[3] || "380");
    rect.setAttribute("fill", bg);
    clone.insertBefore(rect, clone.firstChild);
    const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = String(title || "hk-weather-chart").replace(/[^\w\u4e00-\u9fff-]+/g, "_").slice(0, 48);
    a.href = url;
    a.download = `${slug}.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /*
    spec = {
      width, height, margin,
      x: { type: 'linear'|'time', min, max, ticks: [values], format(v), label },
      y: { min, max, ticks, format, label },
      series: [ { type: 'line'|'bars'|'points'|'band'|'hline'|'vline'|'segment'|'text', ... } ],
      ariaLabel: string
    }
  */
  function draw(container, spec) {
    if (!container) return;
    const state = {
      zoomX: null,          // [xMinNum, xMaxNum] or null
      hiddenColors: new Set(),
      highlightColor: null,
      pinned: null          // { xNum, pageX, pageY, html, dots }
    };

    const xIsTime = spec.x.type === "time";
    const fullX0 = parseX(spec.x.min, xIsTime);
    const fullX1 = parseX(spec.x.max, xIsTime);

    function computeYBounds(x0, x1) {
      if (!state.zoomX) return [spec.y.min, spec.y.max];
      const vals = [];
      spec.series.forEach(s => {
        if (s.color && state.hiddenColors.has(s.color)) return;
        if (s.type === "line" || s.type === "bars" || s.type === "points") {
          (s.data || []).forEach(p => {
            if (p[1] == null || Number.isNaN(p[1])) return;
            const px = parseX(p[0], xIsTime);
            if (px >= x0 && px <= x1) vals.push(p[1]);
          });
        } else if (s.type === "band") {
          (s.data || []).forEach(p => {
            const px = parseX(p[0], xIsTime);
            if (px >= x0 && px <= x1) {
              if (p[1] != null) vals.push(p[1]);
              if (p[2] != null) vals.push(p[2]);
            }
          });
        }
      });
      if (!vals.length) return [spec.y.min, spec.y.max];
      let lo = Math.min(...vals), hi = Math.max(...vals);
      const pad = Math.max(0.4, (hi - lo) * 0.12);
      lo = spec.y.min === 0 && lo >= 0 ? 0 : Math.floor((lo - pad) * 10) / 10;
      hi = Math.ceil((hi + pad) * 10) / 10;
      if (spec.y.min < 0 && spec.y.max > 0) { lo = Math.min(lo, -0.5); hi = Math.max(hi, 0.5); }
      if (hi <= lo) hi = lo + 1;
      return [lo, hi];
    }

    function render() {
      container.innerHTML = "";
      container.classList.add("chart-host");

      const T = {
        grid: cssVar("--chart-grid", "#e3ecf5"),
        axis: cssVar("--chart-axis", "#94a8bf"),
        text: cssVar("--chart-text", "#475d75"),
        vline: cssVar("--chart-vline", "#64748b"),
        accent: cssVar("--accent", "#0284c7"),
        surface: cssVar("--surface", "#ffffff")
      };

      const cw = container.clientWidth;
      const W = spec.width || (cw > 0 ? Math.max(300, Math.round(cw)) : 900);
      const H = spec.height || (W < 480 ? Math.round(W * 0.72) : W < 760 ? 360 : 380);
      const m = Object.assign({ top: 16, right: 20, bottom: 48, left: 56 }, spec.margin || {});
      const iw = W - m.left - m.right, ih = H - m.top - m.bottom;

      const x0 = state.zoomX ? state.zoomX[0] : fullX0;
      const x1 = state.zoomX ? state.zoomX[1] : fullX1;
      const [yMin, yMax] = computeYBounds(x0, x1);

      const xv = v => parseX(v, xIsTime);
      const X = v => m.left + ((xv(v) - x0) / (x1 - x0 || 1)) * iw;
      const Xn = num => m.left + ((num - x0) / (x1 - x0 || 1)) * iw;
      const Y = v => m.top + ih - ((v - yMin) / (yMax - yMin || 1)) * ih;
      const invX = px => x0 + ((px - m.left) / (iw || 1)) * (x1 - x0);

      // Action bar (Reset Zoom when zoomed + SVG download)
      const actions = document.createElement("div");
      actions.className = "chart-actions";
      if (state.zoomX) {
        const rb = document.createElement("button");
        rb.type = "button";
        rb.className = "chart-act-btn chart-act-btn--accent";
        rb.textContent = isTc() ? "↺ 重設縮放" : "↺ Reset zoom";
        rb.addEventListener("click", () => { state.zoomX = null; state.pinned = null; hideTip(); render(); });
        actions.appendChild(rb);
      }
      const dl = document.createElement("button");
      dl.type = "button";
      dl.className = "chart-act-btn";
      dl.title = isTc() ? "下載 SVG 圖表" : "Download SVG chart";
      dl.textContent = "⬇ SVG";
      actions.appendChild(dl);
      container.appendChild(actions);

      const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", class: "chart-svg" });
      if (spec.ariaLabel) { const t = el("title", {}, svg); t.textContent = spec.ariaLabel; }

      const clipId = `chart-clip-${++clipSeq}`;
      const defs = el("defs", {}, svg);
      const cp = el("clipPath", { id: clipId }, defs);
      el("rect", { x: m.left, y: m.top, width: iw, height: ih }, cp);

      // Grid + Y ticks
      const yticks = (!state.zoomX && spec.y.ticks) ? spec.y.ticks : niceTicks(yMin, yMax, 6);
      yticks.forEach(t => {
        if (t < yMin - 1e-6 || t > yMax + 1e-6) return;
        el("line", { x1: m.left, x2: m.left + iw, y1: Y(t), y2: Y(t), stroke: T.grid }, svg);
        const tx = el("text", { x: m.left - 6, y: Y(t) + 4, "text-anchor": "end", "font-size": 11.5, fill: T.text }, svg);
        tx.textContent = spec.y.format ? spec.y.format(t) : t;
      });

      // X ticks
      let xticks = [];
      let xFmt = spec.x.format;
      if (!state.zoomX) {
        xticks = (spec.x.ticks || []).map(t => ({ raw: t, num: xv(t) }));
      } else if (xIsTime) {
        const nTicks = W < 480 ? 4 : 6;
        const span = x1 - x0;
        for (let i = 0; i <= nTicks; i++) {
          const ms = x0 + (span * i) / nTicks;
          xticks.push({ raw: ms, num: ms });
        }
        xFmt = ms => formatZoomTimeTick(ms, span);
      } else {
        const nt = niceTicks(x0, x1, W < 480 ? 4 : 6);
        xticks = nt.map(v => ({ raw: v, num: v }));
      }

      xticks.forEach(t => {
        const px = Xn(t.num);
        if (px < m.left - 4 || px > m.left + iw + 4) return;
        el("line", { x1: px, x2: px, y1: m.top + ih, y2: m.top + ih + 4, stroke: T.axis }, svg);
        const tx = el("text", { x: px, y: m.top + ih + 18, "text-anchor": "middle", "font-size": 11.5, fill: T.text }, svg);
        tx.textContent = xFmt ? xFmt(t.raw) : t.raw;
      });

      // Axes
      el("line", { x1: m.left, x2: m.left + iw, y1: m.top + ih, y2: m.top + ih, stroke: T.axis }, svg);
      el("line", { x1: m.left, x2: m.left, y1: m.top, y2: m.top + ih, stroke: T.axis }, svg);
      if (spec.x.label) {
        const t = el("text", { x: m.left + iw / 2, y: H - 8, "text-anchor": "middle", "font-size": 11.5, fill: T.text }, svg);
        t.textContent = spec.x.label;
      }
      if (spec.y.label) {
        const t = el("text", { transform: `translate(14 ${m.top + ih / 2}) rotate(-90)`, "text-anchor": "middle", "font-size": 11.5, fill: T.text }, svg);
        t.textContent = spec.y.label;
      }

      // Clipped plot group
      const plotG = el("g", { "clip-path": `url(#${clipId})` }, svg);
      const dash = { dashed: "6 4", dotted: "2 3" };

      // Collect interactive points for crosshair snapping
      const interactiveSeries = [];
      let hasLine = false, hasBars = false, hasPoints = false, totalPts = 0;

      spec.series.forEach((s, sIdx) => {
        const colKey = s.color || s.fill || "";
        const hidden = colKey && state.hiddenColors.has(colKey);
        const dimmed = state.highlightColor && colKey && colKey !== state.highlightColor;
        const sg = el("g", {
          "data-series-idx": sIdx,
          "data-series-color": colKey,
          opacity: hidden ? 0 : (dimmed ? 0.18 : 1)
        }, plotG);
        if (hidden) return;

        const swBoost = (state.highlightColor && colKey === state.highlightColor) ? 1.1 : 0;

        if (s.type === "band") {
          const pts = (s.data || []).filter(p => p[1] != null && p[2] != null);
          if (!pts.length) return;
          const up = pts.map(p => `${X(p[0])},${Y(p[1])}`);
          const lo = pts.slice().reverse().map(p => `${X(p[0])},${Y(p[2])}`);
          el("polygon", { points: up.concat(lo).join(" "), fill: s.fill || "rgba(210,105,30,0.15)", stroke: "none" }, sg);
        } else if (s.type === "line") {
          hasLine = true;
          let d = "", pen = false;
          const pts = [];
          (s.data || []).forEach((p, i) => {
            if (p[1] == null || Number.isNaN(p[1])) { pen = false; return; }
            const xn = xv(p[0]);
            d += (pen ? " L " : " M ") + Xn(xn) + " " + Y(p[1]);
            pen = true;
            if (xn >= x0 && xn <= x1) {
              pts.push({ xn, yv: p[1], px: Xn(xn), py: Y(p[1]), color: s.color || T.accent, tip: s.tips ? s.tips[i] : `${p[0]}: ${p[1]}` });
            }
          });
          if (d) el("path", { d, fill: "none", stroke: s.color, "stroke-width": (s.width || 1.6) + swBoost, "stroke-dasharray": dash[s.dash] || "", "stroke-linejoin": "round", "stroke-linecap": "round" }, sg);
          if (pts.length && s.tips) interactiveSeries.push({ kind: "line", color: s.color || T.accent, pts });
        } else if (s.type === "bars") {
          hasBars = true;
          const visibleData = (s.data || []).filter(p => p[1] != null && xv(p[0]) >= x0 && xv(p[0]) <= x1);
          const count = Math.max(1, visibleData.length);
          const bw = s.barWidth != null
            ? Math.min(s.barWidth * (state.zoomX ? Math.min(2.5, (fullX1 - fullX0) / (x1 - x0 || 1)) : 1), (iw / count) * 0.82)
            : Math.max(1.5, (iw / count) * 0.72);
          const base = s.base != null ? s.base : Math.max(yMin, 0);
          const pts = [];
          (s.data || []).forEach((p, i) => {
            if (p[1] == null) return;
            const xn = xv(p[0]);
            if (xn < x0 - (x1 - x0) * 0.05 || xn > x1 + (x1 - x0) * 0.05) return;
            const px = Xn(xn);
            const yA = Y(Math.max(p[1], base)), yB = Y(Math.min(p[1], base));
            const col = p[2] || s.color;
            el("rect", { x: px - bw / 2 + (s.offset || 0), y: yA, width: bw, height: Math.max(1, yB - yA), fill: col, rx: bw > 6 ? 2 : 0 }, sg);
            if (xn >= x0 && xn <= x1) {
              pts.push({ xn, yv: p[1], px, py: Y(p[1]), color: col, tip: s.tips ? s.tips[i] : `${p[0]}: ${p[1]}` });
            }
          });
          if (pts.length) interactiveSeries.push({ kind: "bars", color: s.color || T.accent, pts });
        } else if (s.type === "points") {
          hasPoints = true;
          const pts = [];
          (s.data || []).forEach((p, i) => {
            if (p[1] == null) return;
            const xn = xv(p[0]);
            if (xn < x0 || xn > x1) return;
            const px = Xn(xn), py = Y(p[1]);
            const col = p[2] || s.color;
            el("circle", { cx: px, cy: py, r: (p[3] || s.r || 2.5) + (swBoost ? 1 : 0), fill: col, "fill-opacity": s.opacity != null ? s.opacity : 0.85, stroke: s.stroke || "none" }, sg);
            totalPts++;
            if (s.tips) pts.push({ xn, yv: p[1], px, py, color: col, tip: s.tips[i] });
          });
          if (pts.length) interactiveSeries.push({ kind: "points", color: s.color || T.accent, pts });
        } else if (s.type === "hline") {
          el("line", { x1: m.left, x2: m.left + iw, y1: Y(s.y), y2: Y(s.y), stroke: s.color, "stroke-dasharray": dash[s.dash] || "", "stroke-width": 1.2 }, sg);
          if (s.label) {
            const t = el("text", { x: m.left + iw - 4, y: Y(s.y) - 4, "text-anchor": "end", "font-size": 11, fill: s.color }, sg);
            t.textContent = s.label;
          }
        } else if (s.type === "vline") {
          el("line", { x1: X(s.x), x2: X(s.x), y1: m.top, y2: m.top + ih, stroke: s.color || T.vline, "stroke-dasharray": dash[s.dash] || "4 3" }, sg);
          if (s.label) {
            const right = X(s.x) > m.left + iw * 0.8;
            const t = el("text", { x: X(s.x) + (right ? -4 : 4), y: m.top + 12, "text-anchor": right ? "end" : "start", "font-size": 11, fill: s.color || T.vline }, sg);
            t.textContent = s.label;
          }
        } else if (s.type === "segment") {
          el("line", { x1: X(s.x), x2: X(s.x), y1: Y(s.y1), y2: Y(s.y2), stroke: s.color, "stroke-width": s.width || 3 }, sg);
          [s.y1, s.y2].forEach(y => el("line", { x1: X(s.x) - 6, x2: X(s.x) + 6, y1: Y(y), y2: Y(y), stroke: s.color, "stroke-width": 2 }, sg));
          if (s.tips) {
            const xn = xv(s.x);
            if (xn >= x0 && xn <= x1) {
              interactiveSeries.push({ kind: "segment", color: s.color || T.accent, pts: [{ xn, yv: (s.y1 + s.y2) / 2, px: Xn(xn), py: Y((s.y1 + s.y2) / 2), color: s.color, tip: s.tips }] });
            }
          }
        } else if (s.type === "text") {
          const t = el("text", { x: X(s.x), y: Y(s.y), "font-size": s.size || 11, fill: s.color || T.text, "text-anchor": s.anchor || "start" }, sg);
          t.textContent = s.text;
        }
      });

      // Crosshair + focus ring + brush selection layers
      const uiG = el("g", { class: "chart-ui" }, svg);
      const crossLine = el("line", { x1: 0, x2: 0, y1: m.top, y2: m.top + ih, stroke: T.accent, "stroke-width": 1.1, "stroke-dasharray": "4 3", opacity: 0, "pointer-events": "none" }, uiG);
      const focusG = el("g", { "pointer-events": "none" }, uiG);
      const brushRect = el("rect", { x: m.left, y: m.top, width: 0, height: ih, fill: T.accent, "fill-opacity": 0.16, stroke: T.accent, "stroke-width": 1, display: "none", "pointer-events": "none" }, uiG);

      // Transparent interaction overlay covering the entire plot
      const overlay = el("rect", { x: m.left, y: m.top, width: iw, height: ih, fill: "transparent", class: "chart-overlay" }, svg);

      const isScatter = !hasLine && !hasBars && hasPoints && totalPts > 180;

      function svgCoords(evt) {
        const rect = svg.getBoundingClientRect();
        const clientX = evt.touches ? evt.touches[0].clientX : evt.clientX;
        const clientY = evt.touches ? evt.touches[0].clientY : evt.clientY;
        const pageX = evt.touches ? evt.touches[0].pageX : evt.pageX;
        const pageY = evt.touches ? evt.touches[0].pageY : evt.pageY;
        return {
          sx: ((clientX - rect.left) / (rect.width || 1)) * W,
          sy: ((clientY - rect.top) / (rect.height || 1)) * H,
          pageX, pageY
        };
      }

      function findNearest(sx, sy) {
        if (!interactiveSeries.length) return null;
        if (isScatter) {
          let best = null, bestD = 30;
          interactiveSeries.forEach(ser => {
            ser.pts.forEach(p => {
              const d = Math.hypot(p.px - sx, p.py - sy);
              if (d < bestD) { bestD = d; best = p; }
            });
          });
          if (!best) return null;
          return { px: best.px, items: [best] };
        }
        // X-snap: find closest x coordinate across all interactive series
        let snapX = null, bestDx = Infinity;
        interactiveSeries.forEach(ser => {
          ser.pts.forEach(p => {
            const dx = Math.abs(p.px - sx);
            if (dx < bestDx) { bestDx = dx; snapX = p.px; }
          });
        });
        if (snapX == null || bestDx > Math.max(48, iw * 0.12)) return null;
        const tol = Math.max(4, iw * 0.008);
        const items = [];
        interactiveSeries.forEach(ser => {
          let closest = null, dmin = Infinity;
          ser.pts.forEach(p => {
            const dx = Math.abs(p.px - snapX);
            if (dx <= tol && dx < dmin) { dmin = dx; closest = p; }
          });
          if (closest && closest.tip) items.push(closest);
        });
        if (!items.length) return null;
        return { px: snapX, items };
      }

      function paintHover(hit, pageX, pageY, isPinned) {
        focusG.innerHTML = "";
        if (!hit) {
          crossLine.setAttribute("opacity", "0");
          if (!state.pinned) hideTip();
          return;
        }
        crossLine.setAttribute("x1", hit.px);
        crossLine.setAttribute("x2", hit.px);
        crossLine.setAttribute("opacity", isPinned ? "0.95" : "0.7");
        hit.items.forEach(p => {
          el("circle", { cx: p.px, cy: p.py, r: 6.5, fill: p.color, "fill-opacity": 0.22 }, focusG);
          el("circle", { cx: p.px, cy: p.py, r: 3.8, fill: p.color, stroke: T.surface, "stroke-width": 1.8 }, focusG);
        });
        const pinTag = isPinned ? `<div class="tip__pin">${isTc() ? "📌 已釘選（點擊解除）" : "📌 Pinned (click to unpin)"}</div>` : "";
        const rows = hit.items.map(p => `<div class="tip__row"><i style="background:${esc(p.color)}"></i><span>${esc(p.tip)}</span></div>`).join("");
        showTipHtml(pageX, pageY, pinTag + rows);
      }

      // Drag-to-zoom state
      let dragStartX = null, dragging = false;

      overlay.addEventListener("mousedown", e => {
        if (e.button !== 0) return;
        const { sx } = svgCoords(e);
        dragStartX = Math.max(m.left, Math.min(m.left + iw, sx));
        dragging = false;
      });

      overlay.addEventListener("mousemove", e => {
        const { sx, sy, pageX, pageY } = svgCoords(e);
        if (dragStartX != null) {
          const curX = Math.max(m.left, Math.min(m.left + iw, sx));
          if (Math.abs(curX - dragStartX) > 10) {
            dragging = true;
            brushRect.setAttribute("x", Math.min(dragStartX, curX));
            brushRect.setAttribute("width", Math.abs(curX - dragStartX));
            brushRect.setAttribute("display", "block");
            hideTip();
            return;
          }
        }
        if (state.pinned) return;
        const hit = findNearest(sx, sy);
        paintHover(hit, pageX, pageY, false);
      });

      window.addEventListener("mouseup", function onUp(e) {
        if (dragStartX == null) return;
        const startX = dragStartX;
        dragStartX = null;
        brushRect.setAttribute("display", "none");
        if (dragging) {
          dragging = false;
          const { sx } = svgCoords(e);
          const endX = Math.max(m.left, Math.min(m.left + iw, sx));
          if (Math.abs(endX - startX) >= 14) {
            const a = invX(Math.min(startX, endX));
            const b = invX(Math.max(startX, endX));
            if (b > a) {
              state.zoomX = [a, b];
              state.pinned = null;
              hideTip();
              render();
            }
          }
        }
      });

      overlay.addEventListener("click", e => {
        if (dragging) return;
        const { sx, sy, pageX, pageY } = svgCoords(e);
        if (state.pinned) {
          state.pinned = null;
          const hit = findNearest(sx, sy);
          paintHover(hit, pageX, pageY, false);
          return;
        }
        const hit = findNearest(sx, sy);
        if (hit) {
          state.pinned = { hit, pageX, pageY };
          paintHover(hit, pageX, pageY, true);
        }
      });

      overlay.addEventListener("dblclick", () => {
        if (state.zoomX) {
          state.zoomX = null;
          state.pinned = null;
          hideTip();
          render();
        }
      });

      overlay.addEventListener("mouseleave", () => {
        if (!state.pinned) {
          crossLine.setAttribute("opacity", "0");
          focusG.innerHTML = "";
          hideTip();
        }
      });

      // Touch scrubbing
      overlay.addEventListener("touchstart", e => {
        const { sx, sy, pageX, pageY } = svgCoords(e);
        const hit = findNearest(sx, sy);
        paintHover(hit, pageX, pageY, false);
      }, { passive: true });
      overlay.addEventListener("touchmove", e => {
        const { sx, sy, pageX, pageY } = svgCoords(e);
        const hit = findNearest(sx, sy);
        paintHover(hit, pageX, pageY, false);
      }, { passive: true });
      overlay.addEventListener("touchend", () => {
        if (!state.pinned) {
          setTimeout(() => {
            crossLine.setAttribute("opacity", "0");
            focusG.innerHTML = "";
            hideTip();
          }, 900);
        }
      });

      dl.addEventListener("click", () => downloadSvg(svg, spec.ariaLabel));
      container.appendChild(svg);

      // Subtle interactive hint footer if chart has zoomable series
      if (interactiveSeries.length && !state.zoomX) {
        const hint = document.createElement("div");
        hint.className = "chart-hint";
        hint.textContent = isTc()
          ? "提示：移動滑鼠查看數值 · 點擊釘選 · 拖曳框選放大（雙擊還原）· 點擊圖例開關數列"
          : "Tip: hover to inspect · click to pin · drag to zoom (double-click to reset) · click legend to toggle";
        container.appendChild(hint);
      }
    }

    container._chartApi = {
      toggleColor(col) {
        if (!col) return false;
        if (state.hiddenColors.has(col)) state.hiddenColors.delete(col);
        else state.hiddenColors.add(col);
        state.pinned = null;
        hideTip();
        render();
        return state.hiddenColors.has(col);
      },
      highlightColor(col) {
        state.highlightColor = col || null;
        render();
      },
      isHidden(col) {
        return state.hiddenColors.has(col);
      }
    };

    render();
  }

  function findChartHost(legendContainer) {
    if (!legendContainer || !legendContainer.parentNode) return null;
    const prev = legendContainer.previousElementSibling;
    if (prev && prev._chartApi) return prev;
    const inPrev = prev && prev.querySelector && prev.querySelector(".chart-host");
    if (inPrev && inPrev._chartApi) return inPrev;
    const sibling = legendContainer.parentNode.querySelector(".chart-host");
    return sibling && sibling._chartApi ? sibling : null;
  }

  function legend(container, items) {
    if (!container) return;
    container.innerHTML = "";
    const host = findChartHost(container);
    items.forEach(it => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "legend-item";
      if (host && it.color && host._chartApi.isHidden(it.color)) btn.classList.add("is-off");
      const i = document.createElement("i");
      i.className = it.kind || "";
      if (it.kind === "box" || it.kind === "dot") i.style.background = it.color; else i.style.borderTopColor = it.color;
      btn.appendChild(i);
      btn.appendChild(document.createTextNode(it.label));
      if (host && it.color) {
        btn.title = isTc() ? "點擊隱藏／顯示此數列" : "Click to toggle series";
        btn.addEventListener("click", () => {
          const off = host._chartApi.toggleColor(it.color);
          btn.classList.toggle("is-off", off);
        });
        btn.addEventListener("mouseenter", () => {
          if (!host._chartApi.isHidden(it.color)) host._chartApi.highlightColor(it.color);
        });
        btn.addEventListener("mouseleave", () => {
          host._chartApi.highlightColor(null);
        });
      }
      container.appendChild(btn);
    });
  }

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") hideTip();
  });

  window.Charts = { draw, legend, niceTicks };
})();
