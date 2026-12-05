/* Theme manager: 5 curated light/dark themes + custom accent color.
   Persists to localStorage and dispatches "hk-theme-change" so all SVG charts redraw in sync. */
(function () {
  const THEME_KEY = "hk-weather-theme";
  const ACCENT_KEY = "hk-weather-accent";
  const DEFAULT_THEME = "sky";

  const THEMES = [
    { id: "sky",      dark: false, tc: "晴空藍", en: "Sky Blue",       bg: "#f3f7fc", surface: "#ffffff", accent: "#0284c7" },
    { id: "forest",   dark: false, tc: "山林綠", en: "Forest Green",   bg: "#f2f8f4", surface: "#ffffff", accent: "#0f8a5f" },
    { id: "sunset",   dark: false, tc: "日落暖", en: "Sunset Warm",    bg: "#fdf7f2", surface: "#ffffff", accent: "#d95f24" },
    { id: "deepsea",  dark: true,  tc: "深海夜", en: "Deep Sea Night", bg: "#09101c", surface: "#111b2c", accent: "#38bdf8" },
    { id: "charcoal", dark: true,  tc: "炭灰金", en: "Charcoal Gold",  bg: "#111215", surface: "#1a1c21", accent: "#e5b54c" }
  ];

  const ACCENT_PRESETS = [
    "#0284c7", "#0f8a5f", "#d95f24", "#7c3aed",
    "#e11d48", "#0d9488", "#e5b54c", "#38bdf8"
  ];

  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function luminance(rgb) {
    const a = rgb.map(v => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  }

  function darken(rgb, factor) {
    return "#" + rgb.map(v => Math.max(0, Math.min(255, Math.round(v * factor))).toString(16).padStart(2, "0")).join("");
  }

  function loadTheme() {
    try {
      const s = localStorage.getItem(THEME_KEY);
      if (THEMES.some(t => t.id === s)) return s;
    } catch (e) {}
    return DEFAULT_THEME;
  }

  function loadAccent() {
    try {
      const s = localStorage.getItem(ACCENT_KEY);
      if (hexToRgb(s)) return s.toLowerCase();
    } catch (e) {}
    return "";
  }

  let currentTheme = loadTheme();
  let currentAccent = loadAccent();

  function themeObj(id) {
    return THEMES.find(t => t.id === id) || THEMES[0];
  }

  function applyTheme(emit) {
    const root = document.documentElement;
    const obj = themeObj(currentTheme);
    root.setAttribute("data-theme", obj.id);
    root.setAttribute("data-color-scheme", obj.dark ? "dark" : "light");

    const rgb = currentAccent ? hexToRgb(currentAccent) : null;
    if (rgb) {
      const dim = obj.dark ? darken(rgb, 0.55) : darken(rgb, 0.78);
      const soft = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${obj.dark ? 0.16 : 0.12})`;
      const contrast = luminance(rgb) > 0.36 ? "#09131c" : "#ffffff";
      root.style.setProperty("--accent", currentAccent);
      root.style.setProperty("--accent-dim", dim);
      root.style.setProperty("--accent-soft", soft);
      root.style.setProperty("--accent-contrast", contrast);
    } else {
      root.style.removeProperty("--accent");
      root.style.removeProperty("--accent-dim");
      root.style.removeProperty("--accent-soft");
      root.style.removeProperty("--accent-contrast");
    }

    updateUI();
    if (emit) {
      window.dispatchEvent(new CustomEvent("hk-theme-change", {
        detail: { theme: obj.id, accent: currentAccent || obj.accent, isDark: obj.dark }
      }));
    }
  }

  function setTheme(id) {
    if (!THEMES.some(t => t.id === id)) return;
    currentTheme = id;
    try { localStorage.setItem(THEME_KEY, id); } catch (e) {}
    applyTheme(true);
  }

  function setAccent(hex) {
    if (!hexToRgb(hex)) return;
    currentAccent = hex.toLowerCase();
    try { localStorage.setItem(ACCENT_KEY, currentAccent); } catch (e) {}
    applyTheme(true);
  }

  function resetAccent() {
    currentAccent = "";
    try { localStorage.removeItem(ACCENT_KEY); } catch (e) {}
    applyTheme(true);
  }

  function isTc() {
    return document.documentElement.lang !== "en";
  }

  function updateUI() {
    const obj = themeObj(currentTheme);
    const activeAccent = currentAccent || obj.accent;
    const dot = document.getElementById("theme-dot");
    if (dot) dot.style.background = activeAccent;

    const grid = document.getElementById("theme-list");
    if (grid) {
      const tc = isTc();
      grid.innerHTML = THEMES.map(t => {
        const active = t.id === currentTheme;
        const modeTag = t.dark ? (tc ? "深色" : "Dark") : (tc ? "淺色" : "Light");
        return `<button type="button" class="theme-card${active ? " is-active" : ""}" data-theme-id="${t.id}" aria-pressed="${active}">
          <span class="theme-card__swatch" style="background:${t.bg};border-color:${t.accent}">
            <i style="background:${t.surface}"></i>
            <b style="background:${t.accent}"></b>
          </span>
          <span class="theme-card__info">
            <span class="theme-card__name">${tc ? t.tc : t.en}</span>
            <span class="theme-card__mode">${modeTag}</span>
          </span>
        </button>`;
      }).join("");
      grid.querySelectorAll("[data-theme-id]").forEach(btn => {
        btn.addEventListener("click", () => setTheme(btn.dataset.themeId));
      });
    }

    const input = document.getElementById("theme-accent-input");
    if (input) input.value = activeAccent;

    const hexEl = document.getElementById("theme-accent-hex");
    if (hexEl) hexEl.textContent = activeAccent.toUpperCase();

    const resetBtn = document.getElementById("theme-accent-reset");
    if (resetBtn) resetBtn.disabled = !currentAccent;

    const presets = document.getElementById("theme-accent-presets");
    if (presets) {
      presets.innerHTML = ACCENT_PRESETS.map(c => {
        const sel = c.toLowerCase() === activeAccent.toLowerCase();
        return `<button type="button" class="accent-dot${sel ? " is-active" : ""}" data-accent="${c}" style="background:${c}" aria-label="${c}" title="${c}"></button>`;
      }).join("");
      presets.querySelectorAll("[data-accent]").forEach(b => {
        b.addEventListener("click", () => setAccent(b.dataset.accent));
      });
    }
  }

  function wireMenu() {
    const toggle = document.getElementById("theme-toggle");
    const menu = document.getElementById("theme-menu");
    if (!toggle || !menu) return;

    function setOpen(open) {
      menu.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
    }

    toggle.addEventListener("click", e => {
      e.stopPropagation();
      setOpen(menu.hidden);
    });

    menu.addEventListener("click", e => e.stopPropagation());

    document.addEventListener("click", () => {
      if (!menu.hidden) setOpen(false);
    });

    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && !menu.hidden) setOpen(false);
    });

    const input = document.getElementById("theme-accent-input");
    if (input) {
      input.addEventListener("input", e => setAccent(e.target.value));
    }

    const resetBtn = document.getElementById("theme-accent-reset");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => resetAccent());
    }

    new MutationObserver(() => updateUI()).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["lang"]
    });

    updateUI();
  }

  // Apply immediately so the page renders with the saved theme without flash
  applyTheme(false);
  document.addEventListener("DOMContentLoaded", wireMenu);

  window.HKTheme = {
    get: () => currentTheme,
    accent: () => currentAccent || themeObj(currentTheme).accent,
    isDark: () => themeObj(currentTheme).dark,
    set: setTheme,
    setAccent,
    resetAccent,
    themes: () => THEMES.slice()
  };
})();
