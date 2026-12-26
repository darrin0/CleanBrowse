// ============================================================================
// Clean Studio — Shared 1-Color Curated Custom Skin Engine (custom-skin.js)
// Takes ONE user-selected hex color, derives a complete WCAG-legible palette
// across every Clean Studio app, and persists only that single color locally
// (overwriting any previous color). 100% CSP-safe, zero dependencies.
// ============================================================================
(function () {
  if (window.CleanStudioCustomSkin) return;

  const STORAGE_KEY = "clean_studio_custom_skin_v1";
  const DEFAULT_COLOR = "#1e3a5f";

  const MANAGED_VARS = [
    "--bg",
    "--surface",
    "--surface-alt",
    "--surface-soft",
    "--surface-hover",
    "--surface-elevated",
    "--modal-bg",
    "--player-bg",
    "--header-bg",
    "--upnext-bg",
    "--upnext-border",
    "--border",
    "--row-divider",
    "--text",
    "--text-muted",
    "--muted",
    "--primary",
    "--primary-hover",
    "--primary-text",
    "--primary-soft",
    "--accent",
    "--accent-hover",
    "--accent-soft",
    "--accent-text",
    "--brand-bg",
    "--brand-text",
    "--kid-bubble",
    "--kid-bubble-text",
    "--toggle-bg",
    "--toggle-border",
    "--focus-ring",
    "--danger",
    "--danger-bg",
    "--danger-soft",
    "--danger-border",
    "--danger-text",
    "--error-bg",
    "--error-border",
    "--error-text",
    "--warn",
    "--warn-bg",
    "--warn-border",
    "--warn-text",
    "--shield-bg",
    "--shield-border",
    "--shield-text",
    "--success",
    "--success-bg",
  ];

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  function normalizeHex(raw) {
    const s = String(raw || "").trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(s)) {
      return (
        "#" +
        s[1] + s[1] +
        s[2] + s[2] +
        s[3] + s[3]
      ).toLowerCase();
    }
    return "";
  }

  function hexToRgb(hex) {
    const h = normalizeHex(hex) || DEFAULT_COLOR;
    return {
      r: parseInt(h.slice(1, 3), 16),
      g: parseInt(h.slice(3, 5), 16),
      b: parseInt(h.slice(5, 7), 16),
    };
  }

  function rgbToHex(rgb) {
    const to2 = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
    return "#" + to2(rgb.r) + to2(rgb.g) + to2(rgb.b);
  }

  function mixRgb(a, b, t) {
    const k = clamp(t, 0, 1);
    return {
      r: a.r + (b.r - a.r) * k,
      g: a.g + (b.g - a.g) * k,
      b: a.b + (b.b - a.b) * k,
    };
  }

  function rgbToHsl(rgb) {
    const r = rgb.r / 255;
    const g = rgb.g / 255;
    const b = rgb.b / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    return { h: h * 360, s, l };
  }

  function hslToRgb(h, s, l) {
    const hh = ((h % 360) + 360) % 360 / 360;
    const ss = clamp(s, 0, 1);
    const ll = clamp(l, 0, 1);
    if (ss === 0) {
      const v = ll * 255;
      return { r: v, g: v, b: v };
    }
    const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
    const p = 2 * ll - q;
    const hue2rgb = (t) => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return p + (q - p) * 6 * tt;
      if (tt < 1 / 2) return q;
      if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
      return p;
    };
    return {
      r: hue2rgb(hh + 1 / 3) * 255,
      g: hue2rgb(hh) * 255,
      b: hue2rgb(hh - 1 / 3) * 255,
    };
  }

  function relativeLuminance(rgb) {
    const lin = (c) => {
      const s = clamp(c, 0, 255) / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
  }

  function contrastRatio(a, b) {
    const la = relativeLuminance(a);
    const lb = relativeLuminance(b);
    const hi = Math.max(la, lb);
    const lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }

  function pickLegibleText(bgRgb) {
    const light = { r: 248, g: 250, b: 252 };
    const dark = { r: 15, g: 23, b: 42 };
    const cLight = contrastRatio(light, bgRgb);
    const cDark = contrastRatio(dark, bgRgb);
    if (cLight >= cDark) {
      return cLight >= 7 ? light : { r: 255, g: 255, b: 255 };
    }
    return cDark >= 7 ? dark : { r: 2, g: 6, b: 23 };
  }

  function ensureContrastAgainst(fgRgb, bgA, bgB, minRatio, targetRgb) {
    let cur = fgRgb;
    for (let i = 0; i <= 10; i++) {
      if (contrastRatio(cur, bgA) >= minRatio && contrastRatio(cur, bgB) >= minRatio) {
        return cur;
      }
      cur = mixRgb(fgRgb, targetRgb, (i + 1) / 10);
    }
    return targetRgb;
  }

  function derivePalette(hex) {
    const cleanHex = normalizeHex(hex) || DEFAULT_COLOR;
    const bgRgb = hexToRgb(cleanHex);
    const hsl = rgbToHsl(bgRgb);
    const lum = relativeLuminance(bgRgb);
    const isDark = lum < 0.34;
    const white = { r: 255, g: 255, b: 255 };
    const black = { r: 0, g: 0, b: 0 };

    const surfaceRgb = isDark
      ? mixRgb(bgRgb, white, lum < 0.05 ? 0.11 : 0.09)
      : lum > 0.86
        ? white
        : mixRgb(bgRgb, white, 0.58);

    const surfaceAltRgb = isDark
      ? mixRgb(bgRgb, white, 0.16)
      : mixRgb(bgRgb, black, 0.06);

    const surfaceHoverRgb = isDark
      ? mixRgb(bgRgb, white, 0.21)
      : mixRgb(bgRgb, black, 0.1);

    const borderRgb = isDark
      ? mixRgb(bgRgb, white, 0.26)
      : mixRgb(bgRgb, black, 0.19);

    const dividerRgb = isDark
      ? mixRgb(bgRgb, white, 0.17)
      : mixRgb(bgRgb, black, 0.12);

    const textRgb = pickLegibleText(bgRgb);
    const extremeTarget = isDark ? white : black;
    const safeTextRgb = ensureContrastAgainst(textRgb, bgRgb, surfaceRgb, 5.5, extremeTarget);
    const rawMutedRgb = mixRgb(safeTextRgb, bgRgb, 0.28);
    const mutedRgb = ensureContrastAgainst(rawMutedRgb, bgRgb, surfaceRgb, 4.6, safeTextRgb);

    // Derive cohesive primary accent from the user's hue (fallback to calm blue for neutral grays)
    const accentHue = hsl.s < 0.08 ? 215 : hsl.h;
    const accentSat = hsl.s < 0.08 ? 0.68 : clamp(hsl.s, 0.52, 0.86);
    let primaryRgb = hslToRgb(accentHue, accentSat, isDark ? 0.66 : 0.36);
    if (contrastRatio(primaryRgb, surfaceRgb) < 3.6) {
      primaryRgb = hslToRgb(accentHue, accentSat, isDark ? 0.76 : 0.26);
    }
    const primaryHoverRgb = hslToRgb(
      accentHue,
      accentSat,
      isDark ? clamp(rgbToHsl(primaryRgb).l + 0.08, 0.55, 0.88) : clamp(rgbToHsl(primaryRgb).l - 0.07, 0.16, 0.42)
    );
    const primaryTextRgb = pickLegibleText(primaryRgb);

    const brandBgRgb = mixRgb(surfaceRgb, primaryRgb, isDark ? 0.22 : 0.14);
    const brandTextRgb = ensureContrastAgainst(primaryRgb, brandBgRgb, brandBgRgb, 4.8, safeTextRgb);

    const bgHex = rgbToHex(bgRgb);
    const surfaceHex = rgbToHex(surfaceRgb);
    const surfaceAltHex = rgbToHex(surfaceAltRgb);
    const surfaceHoverHex = rgbToHex(surfaceHoverRgb);
    const borderHex = rgbToHex(borderRgb);
    const dividerHex = rgbToHex(dividerRgb);
    const textHex = rgbToHex(safeTextRgb);
    const mutedHex = rgbToHex(mutedRgb);
    const primaryHex = rgbToHex(primaryRgb);
    const primaryHoverHex = rgbToHex(primaryHoverRgb);
    const primaryTextHex = rgbToHex(primaryTextRgb);
    const brandBgHex = rgbToHex(brandBgRgb);
    const brandTextHex = rgbToHex(brandTextRgb);

    return {
      isDark,
      color: cleanHex,
      vars: {
        "--bg": bgHex,
        "--surface": surfaceHex,
        "--surface-alt": surfaceAltHex,
        "--surface-soft": surfaceAltHex,
        "--surface-hover": surfaceHoverHex,
        "--surface-elevated": surfaceAltHex,
        "--modal-bg": surfaceHex,
        "--player-bg": surfaceHex,
        "--header-bg": `rgba(${Math.round(bgRgb.r)}, ${Math.round(bgRgb.g)}, ${Math.round(bgRgb.b)}, 0.94)`,
        "--upnext-bg": surfaceAltHex,
        "--upnext-border": borderHex,
        "--border": borderHex,
        "--row-divider": dividerHex,
        "--text": textHex,
        "--text-muted": mutedHex,
        "--muted": mutedHex,
        "--primary": primaryHex,
        "--primary-hover": primaryHoverHex,
        "--primary-text": primaryTextHex,
        "--primary-soft": brandBgHex,
        "--accent": primaryHex,
        "--accent-hover": primaryHoverHex,
        "--accent-soft": `rgba(${Math.round(primaryRgb.r)}, ${Math.round(primaryRgb.g)}, ${Math.round(primaryRgb.b)}, 0.18)`,
        "--accent-text": primaryTextHex,
        "--brand-bg": brandBgHex,
        "--brand-text": brandTextHex,
        "--kid-bubble": primaryHex,
        "--kid-bubble-text": primaryTextHex,
        "--toggle-bg": surfaceAltHex,
        "--toggle-border": borderHex,
        "--focus-ring": `0 0 0 3px rgba(${Math.round(primaryRgb.r)}, ${Math.round(primaryRgb.g)}, ${Math.round(primaryRgb.b)}, 0.36)`,
        "--danger": isDark ? "#fca5a5" : "#b91c1c",
        "--danger-bg": isDark ? "#3b151a" : "#fef2f2",
        "--danger-soft": isDark ? "#3b151a" : "#fee2e2",
        "--danger-border": isDark ? "#991b1b" : "#f2a2a2",
        "--danger-text": isDark ? "#fecaca" : "#b91c1c",
        "--error-bg": isDark ? "#3b151a" : "#fef2f2",
        "--error-border": isDark ? "#991b1b" : "#e07a7a",
        "--error-text": isDark ? "#fecaca" : "#991b1b",
        "--warn": isDark ? "#fcd34d" : "#b45309",
        "--warn-bg": isDark ? "#33250f" : "#fffbeb",
        "--warn-border": isDark ? "#854d0e" : "#e5b84b",
        "--warn-text": isDark ? "#fde68a" : "#92400e",
        "--shield-bg": isDark ? "#33250f" : "#fff8eb",
        "--shield-border": isDark ? "#854d0e" : "#f3cc7a",
        "--shield-text": isDark ? "#fde68a" : "#7c4d03",
        "--success": isDark ? "#4ade80" : "#15803d",
        "--success-bg": isDark ? "#0d2e1b" : "#f0fdf4",
      },
    };
  }

  function getState() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (raw && typeof raw === "object") {
        const c = normalizeHex(raw.color) || DEFAULT_COLOR;
        return { active: Boolean(raw.active), color: c };
      }
    } catch {}
    return { active: false, color: DEFAULT_COLOR };
  }

  function saveState(next) {
    try {
      const c = normalizeHex(next && next.color) || DEFAULT_COLOR;
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ active: Boolean(next && next.active), color: c })
      );
    } catch {}
  }

  function setVarsOnTargets(vars) {
    const targets = [document.documentElement];
    if (document.body) targets.push(document.body);
    for (const el of targets) {
      el.setAttribute("data-custom-skin", "1");
      for (const [k, v] of Object.entries(vars)) {
        el.style.setProperty(k, v);
      }
    }
  }

  function clearVarsOnTargets() {
    const targets = [document.documentElement];
    if (document.body) targets.push(document.body);
    for (const el of targets) {
      el.removeAttribute("data-custom-skin");
      for (const k of MANAGED_VARS) {
        el.style.removeProperty(k);
      }
    }
  }

  let pendingPalette = null;

  function apply(hex, opts = {}) {
    const cleanHex = normalizeHex(hex) || getState().color || DEFAULT_COLOR;
    const palette = derivePalette(cleanHex);
    pendingPalette = palette;
    setVarsOnTargets(palette.vars);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", cleanHex);

    if (opts.persist !== false) {
      saveState({ active: true, color: cleanHex });
    }
    if (opts.silent !== true) {
      try {
        window.dispatchEvent(
          new CustomEvent("clean-custom-skin-change", {
            detail: { active: true, color: cleanHex, isDark: palette.isDark },
          })
        );
      } catch {}
    }
    return palette;
  }

  function clear(opts = {}) {
    pendingPalette = null;
    clearVarsOnTargets();
    const prev = getState();
    if (opts.persist !== false) {
      saveState({ active: false, color: prev.color });
    }
    if (opts.silent !== true) {
      try {
        window.dispatchEvent(
          new CustomEvent("clean-custom-skin-change", {
            detail: { active: false, color: prev.color },
          })
        );
      } catch {}
    }
  }

  function applyFromStorage() {
    const st = getState();
    if (st.active && st.color) {
      apply(st.color, { persist: false, silent: true });
    } else {
      clear({ persist: false, silent: true });
    }
    return st;
  }

  // Ensure body receives variables even when script ran in <head> before <body> existed
  document.addEventListener("DOMContentLoaded", () => {
    const st = getState();
    if (st.active && st.color) {
      const pal = pendingPalette || derivePalette(st.color);
      setVarsOnTargets(pal.vars);
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute("content", st.color);
    }
  });

  window.addEventListener("clean-studio-skin-synced", () => {
    applyFromStorage();
    const st = getState();
    try {
      window.dispatchEvent(
        new CustomEvent("clean-custom-skin-change", {
          detail: { active: st.active, color: st.color },
        })
      );
    } catch {}
  });

  window.CleanStudioCustomSkin = {
    STORAGE_KEY,
    DEFAULT_COLOR,
    normalizeHex,
    derivePalette,
    getState,
    apply,
    clear,
    applyFromStorage,
  };

  // Apply immediately at boot before first paint
  applyFromStorage();
})();
