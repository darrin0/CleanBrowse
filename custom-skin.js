// ============================================================================
// Clean Studio — Unified Skins & 1-Color Custom Skin Engine (custom-skin.js)
// Supports all 9 Clean Studio preset skins + Custom Color (at the end of the
// Skins list), curates WCAG-legible palettes from 1 chosen color, saves only
// 1 color per user/device, and syncs across apps silently via /api/studio/skin
// (ZERO page redirects, NEVER opens another app). 100% CSP-safe.
// ============================================================================
(function () {
  if (window.CleanStudioCustomSkin) return;

  const STORAGE_KEY = "clean_studio_skin_v2";
  const LEGACY_CUSTOM_KEY = "clean_studio_custom_skin_v1";
  const STUDIO_DEVICE_KEY = "clean_studio_device_token_v1";
  const DEFAULT_COLOR = "#1e3a5f";

  const SKIN_OPTIONS = [
    { id: "dark", label: "Dark" },
    { id: "light", label: "Light" },
    { id: "sepia", label: "Sepia" },
    { id: "linen", label: "Warm Linen" },
    { id: "rose", label: "Rose" },
    { id: "midnight", label: "Midnight Gold" },
    { id: "ocean", label: "Ocean" },
    { id: "retro", label: "Synthwave" },
    { id: "3d", label: "Studio 3D" },
    { id: "custom", label: "Custom Color" },
  ];

  const VALID_SKINS = new Set(SKIN_OPTIONS.map((o) => o.id));
  const SKIN_ALIASES = {
    daylight: "light",
    night: "dark",
    blush: "rose",
    girly: "rose",
    default: "light",
  };

  const PRESET_THEMES = {
    dark: {
      isDark: true,
      themeColor: "#111214",
      vars: {
        "--bg": "#111214",
        "--surface": "#1b1d21",
        "--surface-alt": "#22252b",
        "--surface-soft": "#22252b",
        "--surface-hover": "#25282e",
        "--surface-elevated": "#22252b",
        "--modal-bg": "#181a1e",
        "--player-bg": "#16181c",
        "--header-bg": "rgba(17, 18, 20, 0.94)",
        "--upnext-bg": "#1e2026",
        "--upnext-border": "#2c3038",
        "--border": "#2b2f37",
        "--row-divider": "#252930",
        "--text": "#f5f7fa",
        "--text-muted": "#9aa3b2",
        "--muted": "#9aa3b2",
        "--primary": "#60a5fa",
        "--primary-hover": "#93c5fd",
        "--primary-text": "#0b1120",
        "--primary-soft": "#1e2f4d",
        "--accent": "#1db954",
        "--accent-hover": "#22c55e",
        "--accent-soft": "rgba(29, 185, 84, 0.14)",
        "--accent-text": "#04150a",
        "--brand-bg": "#1e2f4d",
        "--brand-text": "#bfdbfe",
        "--kid-bubble": "#2563eb",
        "--kid-bubble-text": "#ffffff",
        "--toggle-bg": "#262a31",
        "--toggle-border": "#383e48",
        "--focus-ring": "0 0 0 3px rgba(96, 165, 250, 0.35)",
      },
    },
    light: {
      isDark: false,
      themeColor: "#f4f6f8",
      vars: {
        "--bg": "#f4f6f8",
        "--surface": "#ffffff",
        "--surface-alt": "#eef1f5",
        "--surface-soft": "#eef1f5",
        "--surface-hover": "#e5eaf0",
        "--surface-elevated": "#ebeff4",
        "--modal-bg": "#ffffff",
        "--player-bg": "#ffffff",
        "--header-bg": "rgba(244, 246, 248, 0.94)",
        "--upnext-bg": "#f6f8fb",
        "--upnext-border": "#d8e0ea",
        "--border": "#cbd5e1",
        "--row-divider": "#e2e8f0",
        "--text": "#0f172a",
        "--text-muted": "#475569",
        "--muted": "#5a6472",
        "--primary": "#1d4ed8",
        "--primary-hover": "#1e40af",
        "--primary-text": "#ffffff",
        "--primary-soft": "#dbeafe",
        "--accent": "#15803d",
        "--accent-hover": "#166534",
        "--accent-soft": "rgba(21, 128, 61, 0.11)",
        "--accent-text": "#ffffff",
        "--brand-bg": "#dbeafe",
        "--brand-text": "#1e3a8a",
        "--kid-bubble": "#0284c7",
        "--kid-bubble-text": "#ffffff",
        "--toggle-bg": "#e8edf2",
        "--toggle-border": "#c5ced8",
        "--focus-ring": "0 0 0 3px rgba(29, 78, 216, 0.25)",
      },
    },
    sepia: {
      isDark: false,
      themeColor: "#f4ecd8",
      vars: {
        "--bg": "#f4ecd8",
        "--surface": "#fbf7ed",
        "--surface-alt": "#ede2c8",
        "--surface-soft": "#ede2c8",
        "--surface-hover": "#e4d5b3",
        "--surface-elevated": "#ede2c8",
        "--modal-bg": "#fbf7ed",
        "--player-bg": "#fbf7ed",
        "--header-bg": "rgba(244, 236, 216, 0.95)",
        "--upnext-bg": "#efe5ce",
        "--upnext-border": "#d6c7a9",
        "--border": "#d6c7a9",
        "--row-divider": "#e2d4b7",
        "--text": "#2c2419",
        "--text-muted": "#5c4e3c",
        "--muted": "#5c4e3c",
        "--primary": "#9a3412",
        "--primary-hover": "#7c2d12",
        "--primary-text": "#ffffff",
        "--primary-soft": "#e7d7b8",
        "--accent": "#9a3412",
        "--accent-hover": "#7c2d12",
        "--accent-soft": "rgba(154, 52, 18, 0.14)",
        "--accent-text": "#ffffff",
        "--brand-bg": "#e7d7b8",
        "--brand-text": "#451a03",
        "--kid-bubble": "#9a3412",
        "--kid-bubble-text": "#ffffff",
        "--toggle-bg": "#e7d7b8",
        "--toggle-border": "#c9b693",
        "--focus-ring": "0 0 0 3px rgba(154, 52, 18, 0.28)",
      },
    },
    linen: {
      isDark: false,
      themeColor: "#f5efe6",
      vars: {
        "--bg": "#f5efe6",
        "--surface": "#fffdf9",
        "--surface-alt": "#efe7db",
        "--surface-soft": "#efe7db",
        "--surface-hover": "#e7dccb",
        "--surface-elevated": "#efe7db",
        "--modal-bg": "#fffdf9",
        "--player-bg": "#fffdf9",
        "--header-bg": "rgba(245, 239, 230, 0.95)",
        "--upnext-bg": "#f3ece1",
        "--upnext-border": "#dfd3c3",
        "--border": "#dfd3c3",
        "--row-divider": "#e8dfd2",
        "--text": "#2a211b",
        "--text-muted": "#6e5d50",
        "--muted": "#6e5d50",
        "--primary": "#b45309",
        "--primary-hover": "#92400e",
        "--primary-text": "#ffffff",
        "--primary-soft": "#f3e2cc",
        "--accent": "#b45309",
        "--accent-hover": "#92400e",
        "--accent-soft": "rgba(180, 83, 9, 0.14)",
        "--accent-text": "#ffffff",
        "--brand-bg": "#f3e2cc",
        "--brand-text": "#78350f",
        "--kid-bubble": "#b45309",
        "--kid-bubble-text": "#ffffff",
        "--toggle-bg": "#eadfce",
        "--toggle-border": "#d1c1ab",
        "--focus-ring": "0 0 0 3px rgba(180, 83, 9, 0.28)",
      },
    },
    rose: {
      isDark: false,
      themeColor: "#fff5f8",
      vars: {
        "--bg": "#fff5f8",
        "--surface": "#ffffff",
        "--surface-alt": "#ffeaf2",
        "--surface-soft": "#ffeaf2",
        "--surface-hover": "#ffd9e8",
        "--surface-elevated": "#ffeaf2",
        "--modal-bg": "#ffffff",
        "--player-bg": "#ffffff",
        "--header-bg": "rgba(255, 245, 248, 0.95)",
        "--upnext-bg": "#fff0f5",
        "--upnext-border": "#f4cada",
        "--border": "#f4cada",
        "--row-divider": "#fadbe6",
        "--text": "#3b1626",
        "--text-muted": "#844862",
        "--muted": "#844862",
        "--primary": "#db2777",
        "--primary-hover": "#be185d",
        "--primary-text": "#ffffff",
        "--primary-soft": "#fce7f3",
        "--accent": "#db2777",
        "--accent-hover": "#be185d",
        "--accent-soft": "rgba(219, 39, 119, 0.14)",
        "--accent-text": "#ffffff",
        "--brand-bg": "#fce7f3",
        "--brand-text": "#9d174d",
        "--kid-bubble": "#db2777",
        "--kid-bubble-text": "#ffffff",
        "--toggle-bg": "#fce7f3",
        "--toggle-border": "#f4cada",
        "--focus-ring": "0 0 0 3px rgba(219, 39, 119, 0.28)",
      },
    },
    midnight: {
      isDark: true,
      themeColor: "#0a0d16",
      vars: {
        "--bg": "#0a0d16",
        "--surface": "#131826",
        "--surface-alt": "#1b2236",
        "--surface-soft": "#1b2236",
        "--surface-hover": "#232c45",
        "--surface-elevated": "#1b2236",
        "--modal-bg": "#131826",
        "--player-bg": "#111624",
        "--header-bg": "rgba(10, 13, 22, 0.95)",
        "--upnext-bg": "#161d2e",
        "--upnext-border": "#272e45",
        "--border": "#272e45",
        "--row-divider": "#1f263b",
        "--text": "#f7f4ec",
        "--text-muted": "#9ca4ba",
        "--muted": "#9ca4ba",
        "--primary": "#e5b84b",
        "--primary-hover": "#f3cb68",
        "--primary-text": "#1a1202",
        "--primary-soft": "#2a2415",
        "--accent": "#e5b84b",
        "--accent-hover": "#f3cb68",
        "--accent-soft": "rgba(229, 184, 75, 0.16)",
        "--accent-text": "#1a1202",
        "--brand-bg": "#2a2415",
        "--brand-text": "#f3d27a",
        "--kid-bubble": "#e5b84b",
        "--kid-bubble-text": "#1a1202",
        "--toggle-bg": "#1d2438",
        "--toggle-border": "#303a57",
        "--focus-ring": "0 0 0 3px rgba(229, 184, 75, 0.35)",
      },
    },
    ocean: {
      isDark: true,
      themeColor: "#07131c",
      vars: {
        "--bg": "#07131c",
        "--surface": "#0e202e",
        "--surface-alt": "#142c3e",
        "--surface-soft": "#142c3e",
        "--surface-hover": "#1a374d",
        "--surface-elevated": "#142c3e",
        "--modal-bg": "#0e202e",
        "--player-bg": "#0b1a26",
        "--header-bg": "rgba(7, 19, 28, 0.95)",
        "--upnext-bg": "#112534",
        "--upnext-border": "#1c394f",
        "--border": "#1c394f",
        "--row-divider": "#153042",
        "--text": "#eef8ff",
        "--text-muted": "#8cb2c9",
        "--muted": "#8cb2c9",
        "--primary": "#22d3ee",
        "--primary-hover": "#67e8f9",
        "--primary-text": "#041d26",
        "--primary-soft": "#103547",
        "--accent": "#22d3ee",
        "--accent-hover": "#67e8f9",
        "--accent-soft": "rgba(34, 211, 238, 0.16)",
        "--accent-text": "#041d26",
        "--brand-bg": "#103547",
        "--brand-text": "#a5f3fc",
        "--kid-bubble": "#22d3ee",
        "--kid-bubble-text": "#041d26",
        "--toggle-bg": "#132c3d",
        "--toggle-border": "#214661",
        "--focus-ring": "0 0 0 3px rgba(34, 211, 238, 0.35)",
      },
    },
    retro: {
      isDark: true,
      themeColor: "#120921",
      vars: {
        "--bg": "#120921",
        "--surface": "#1d1035",
        "--surface-alt": "#29184a",
        "--surface-soft": "#29184a",
        "--surface-hover": "#341e5c",
        "--surface-elevated": "#29184a",
        "--modal-bg": "#1d1035",
        "--player-bg": "#180d2d",
        "--header-bg": "rgba(18, 9, 33, 0.95)",
        "--upnext-bg": "#241442",
        "--upnext-border": "#3c246b",
        "--border": "#3c246b",
        "--row-divider": "#2e1a54",
        "--text": "#faf5ff",
        "--text-muted": "#c0abdf",
        "--muted": "#c0abdf",
        "--primary": "#f43f8e",
        "--primary-hover": "#fb7185",
        "--primary-text": "#ffffff",
        "--primary-soft": "#3b1757",
        "--accent": "#f43f8e",
        "--accent-hover": "#fb7185",
        "--accent-soft": "rgba(244, 63, 142, 0.18)",
        "--accent-text": "#ffffff",
        "--brand-bg": "#3b1757",
        "--brand-text": "#fbcfe8",
        "--kid-bubble": "#f43f8e",
        "--kid-bubble-text": "#ffffff",
        "--toggle-bg": "#2a174d",
        "--toggle-border": "#482a80",
        "--focus-ring": "0 0 0 3px rgba(244, 63, 142, 0.36)",
      },
    },
    "3d": {
      isDark: true,
      themeColor: "#0f131b",
      vars: {
        "--bg": "#0f131b",
        "--surface": "#1b2230",
        "--surface-alt": "#232c3d",
        "--surface-soft": "#232c3d",
        "--surface-hover": "#2b364b",
        "--surface-elevated": "#252f42",
        "--modal-bg": "#1a212e",
        "--player-bg": "#171d29",
        "--header-bg": "rgba(15, 19, 27, 0.95)",
        "--upnext-bg": "#202838",
        "--upnext-border": "#334155",
        "--border": "#334155",
        "--row-divider": "#273244",
        "--text": "#f1f5f9",
        "--text-muted": "#94a3b8",
        "--muted": "#94a3b8",
        "--primary": "#38bdf8",
        "--primary-hover": "#7dd3fc",
        "--primary-text": "#082f49",
        "--primary-soft": "#17324d",
        "--accent": "#38bdf8",
        "--accent-hover": "#7dd3fc",
        "--accent-soft": "rgba(56, 189, 248, 0.16)",
        "--accent-text": "#082f49",
        "--brand-bg": "#17324d",
        "--brand-text": "#bae6fd",
        "--kid-bubble": "#0284c7",
        "--kid-bubble-text": "#ffffff",
        "--toggle-bg": "#242e40",
        "--toggle-border": "#3b4a66",
        "--focus-ring": "0 0 0 3px rgba(56, 189, 248, 0.35)",
      },
    },
  };

  function semanticVarsFor(isDark) {
    return {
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
    };
  }

  const MANAGED_VARS = Array.from(
    new Set([
      ...Object.keys(PRESET_THEMES.dark.vars),
      ...Object.keys(semanticVarsFor(true)),
    ])
  );

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  function normalizeSkinId(raw, fallback = "light") {
    const s = String(raw || "").trim().toLowerCase();
    const mapped = SKIN_ALIASES[s] || s;
    return VALID_SKINS.has(mapped) ? mapped : fallback;
  }

  function normalizeHex(raw) {
    const s = String(raw || "").trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(s)) {
      return ("#" + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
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
    const hh = (((h % 360) + 360) % 360) / 360;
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
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  function pickLegibleText(bgRgb) {
    const light = { r: 248, g: 250, b: 252 };
    const dark = { r: 15, g: 23, b: 42 };
    const cLight = contrastRatio(light, bgRgb);
    const cDark = contrastRatio(dark, bgRgb);
    if (cLight >= cDark) return cLight >= 7 ? light : { r: 255, g: 255, b: 255 };
    return cDark >= 7 ? dark : { r: 2, g: 6, b: 23 };
  }

  function ensureContrastAgainst(fgRgb, bgA, bgB, minRatio, targetRgb) {
    let cur = fgRgb;
    for (let i = 0; i <= 12; i++) {
      if (contrastRatio(cur, bgA) >= minRatio && contrastRatio(cur, bgB) >= minRatio) return cur;
      cur = mixRgb(fgRgb, targetRgb, (i + 1) / 12);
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
        : mixRgb(bgRgb, white, 0.56);

    const surfaceAltRgb = isDark
      ? mixRgb(bgRgb, white, 0.16)
      : mixRgb(bgRgb, black, 0.06);

    const surfaceHoverRgb = isDark
      ? mixRgb(bgRgb, white, 0.22)
      : mixRgb(bgRgb, black, 0.1);

    const borderRgb = isDark
      ? mixRgb(bgRgb, white, 0.26)
      : mixRgb(bgRgb, black, 0.2);

    const dividerRgb = isDark
      ? mixRgb(bgRgb, white, 0.17)
      : mixRgb(bgRgb, black, 0.13);

    const extremeTarget = isDark ? white : black;
    const textRgb = ensureContrastAgainst(pickLegibleText(bgRgb), bgRgb, surfaceRgb, 6.0, extremeTarget);
    const mutedRgb = ensureContrastAgainst(mixRgb(textRgb, bgRgb, 0.26), bgRgb, surfaceRgb, 4.6, textRgb);

    const accentHue = hsl.s < 0.08 ? 215 : hsl.h;
    const accentSat = hsl.s < 0.08 ? 0.68 : clamp(hsl.s, 0.52, 0.86);
    let primaryRgb = hslToRgb(accentHue, accentSat, isDark ? 0.66 : 0.35);
    if (contrastRatio(primaryRgb, surfaceRgb) < 3.8) {
      primaryRgb = hslToRgb(accentHue, accentSat, isDark ? 0.78 : 0.24);
    }
    const primaryHoverRgb = hslToRgb(
      accentHue,
      accentSat,
      isDark
        ? clamp(rgbToHsl(primaryRgb).l + 0.08, 0.58, 0.9)
        : clamp(rgbToHsl(primaryRgb).l - 0.07, 0.15, 0.4)
    );
    const primaryTextRgb = pickLegibleText(primaryRgb);

    const brandBgRgb = mixRgb(surfaceRgb, primaryRgb, isDark ? 0.24 : 0.14);
    const brandTextRgb = ensureContrastAgainst(primaryRgb, brandBgRgb, brandBgRgb, 4.8, textRgb);

    const bgHex = rgbToHex(bgRgb);
    const surfaceHex = rgbToHex(surfaceRgb);
    const surfaceAltHex = rgbToHex(surfaceAltRgb);
    const surfaceHoverHex = rgbToHex(surfaceHoverRgb);
    const borderHex = rgbToHex(borderRgb);
    const dividerHex = rgbToHex(dividerRgb);
    const textHex = rgbToHex(textRgb);
    const mutedHex = rgbToHex(mutedRgb);
    const primaryHex = rgbToHex(primaryRgb);
    const primaryHoverHex = rgbToHex(primaryHoverRgb);
    const primaryTextHex = rgbToHex(primaryTextRgb);
    const brandBgHex = rgbToHex(brandBgRgb);
    const brandTextHex = rgbToHex(brandTextRgb);

    return {
      isDark,
      themeColor: bgHex,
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
        ...semanticVarsFor(isDark),
      },
    };
  }

  function detectDefaultSkin() {
    const h = window.location.hostname.toLowerCase();
    if (h.includes("clean-music") || h.includes("clean-player")) return "dark";
    return "light";
  }

  function getState() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (raw && typeof raw === "object") {
        const skin = normalizeSkinId(raw.skin, detectDefaultSkin());
        const color = normalizeHex(raw.color) || DEFAULT_COLOR;
        return {
          skin,
          active: skin === "custom",
          color,
          updatedAt: String(raw.updatedAt || ""),
        };
      }
    } catch {}
    // Migrate legacy v1 custom skin if present
    try {
      const old = JSON.parse(localStorage.getItem(LEGACY_CUSTOM_KEY) || "null");
      if (old && typeof old === "object") {
        const c = normalizeHex(old.color) || DEFAULT_COLOR;
        return {
          skin: old.active ? "custom" : detectDefaultSkin(),
          active: Boolean(old.active),
          color: c,
          updatedAt: "",
        };
      }
    } catch {}
    return { skin: detectDefaultSkin(), active: false, color: DEFAULT_COLOR, updatedAt: "" };
  }

  function saveState(next) {
    const prev = getState();
    const skin = normalizeSkinId(next && next.skin, prev.skin);
    const color = normalizeHex(next && next.color) || prev.color || DEFAULT_COLOR;
    const updatedAt = (next && next.updatedAt) || new Date().toISOString();
    const record = { skin, color, updatedAt };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
    } catch {}
    return { ...record, active: skin === "custom" };
  }

  function setVarsOnTargets(vars, skinId) {
    const targets = [document.documentElement];
    if (document.body) targets.push(document.body);
    for (const el of targets) {
      el.setAttribute("data-cs-skin", skinId);
      if (skinId === "custom") el.setAttribute("data-custom-skin", "1");
      else el.removeAttribute("data-custom-skin");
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
      el.removeAttribute("data-cs-skin");
      for (const k of MANAGED_VARS) {
        el.style.removeProperty(k);
      }
    }
  }

  let activeApplied = null;

  function applySkin(skinId, customHex, opts = {}) {
    const prev = getState();
    const skin = normalizeSkinId(skinId, prev.skin);
    const color = normalizeHex(customHex) || prev.color || DEFAULT_COLOR;

    let palette;
    if (skin === "custom") {
      palette = derivePalette(color);
    } else {
      const preset = PRESET_THEMES[skin] || PRESET_THEMES.light;
      palette = {
        isDark: preset.isDark,
        themeColor: preset.themeColor,
        color,
        vars: { ...preset.vars, ...semanticVarsFor(preset.isDark) },
      };
    }

    activeApplied = { skin, palette, nativeOnly: Boolean(opts.nativeOnly) };

    if (opts.nativeOnly && skin !== "custom") {
      clearVarsOnTargets();
    } else {
      setVarsOnTargets(palette.vars, skin);
    }

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme && palette.themeColor) {
      metaTheme.setAttribute("content", palette.themeColor);
    }

    let saved = { skin, color, active: skin === "custom", updatedAt: prev.updatedAt };
    if (opts.persist !== false) {
      saved = saveState({ skin, color, updatedAt: opts.updatedAt });
    }

    if (opts.silent !== true) {
      try {
        window.dispatchEvent(
          new CustomEvent("clean-custom-skin-change", {
            detail: { skin: saved.skin, active: saved.skin === "custom", color: saved.color, isDark: palette.isDark },
          })
        );
      } catch {}
    }
    return saved;
  }

  // Backward-compatible shims
  function apply(hex, opts = {}) {
    return applySkin("custom", hex, opts);
  }

  function clear(opts = {}) {
    clearVarsOnTargets();
    activeApplied = null;
    if (opts.persist !== false) {
      saveState({ skin: detectDefaultSkin(), color: getState().color });
    }
  }

  function applyFromStorage(opts = {}) {
    const st = getState();
    const hasSaved = Boolean(localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_CUSTOM_KEY));
    if (!hasSaved) return st;
    applySkin(st.skin, st.color, { persist: false, silent: true, nativeOnly: opts.nativeOnly });
    return st;
  }

  // Silent cross-app apply via Cloudflare D1 (/api/studio/skin) — NEVER opens another app or redirects!
  async function applyToAllApps(skinOverride, colorOverride) {
    const cur = getState();
    const skin = normalizeSkinId(skinOverride, cur.skin);
    const color = normalizeHex(colorOverride) || cur.color || DEFAULT_COLOR;
    const saved = saveState({ skin, color });

    let token = "";
    try {
      const dev = JSON.parse(localStorage.getItem(STUDIO_DEVICE_KEY) || "null");
      if (dev && typeof dev.token === "string") token = dev.token;
    } catch {}

    if (!token) {
      return { ok: true, synced: false, message: "Skin saved on this app. Link this device to sync across all apps." };
    }

    try {
      const res = await fetch("/api/studio/skin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Studio-Device-Token": token,
        },
        body: JSON.stringify({ skin, customColor: skin === "custom" ? color : "" }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data && data.ok) {
        saveState({ skin: data.skin || skin, color: data.customColor || color, updatedAt: data.updatedAt || saved.updatedAt });
        return { ok: true, synced: true, message: "Skin applied to all Clean Studio apps!" };
      }
      return { ok: false, synced: false, message: data.error || "Saved locally, but could not sync right now." };
    } catch {
      return { ok: false, synced: false, message: "Saved locally (offline — will sync when online)." };
    }
  }

  // Called whenever /api/studio/policy returns deviceSkin from D1
  function syncFromRemote(deviceSkin, opts = {}) {
    if (!deviceSkin || typeof deviceSkin !== "object" || !deviceSkin.skin) return false;
    const remoteSkin = normalizeSkinId(deviceSkin.skin, "");
    if (!remoteSkin) return false;
    const remoteColor = normalizeHex(deviceSkin.customColor) || getState().color || DEFAULT_COLOR;
    const remoteUpdated = String(deviceSkin.updatedAt || "");
    const local = getState();
    const localUpdated = String(local.updatedAt || "");

    const isNewer = !localUpdated || (remoteUpdated && remoteUpdated > localUpdated);
    const isDiff = local.skin !== remoteSkin || (remoteSkin === "custom" && local.color !== remoteColor);
    if (!isNewer || !isDiff) return false;

    applySkin(remoteSkin, remoteColor, {
      persist: true,
      updatedAt: remoteUpdated || new Date().toISOString(),
      nativeOnly: opts.nativeOnly,
    });
    return true;
  }

  // Helper to populate any <select> with the exact consistent Skins options list
  function populateSelect(selectEl, selectedId) {
    if (!selectEl) return;
    selectEl.textContent = "";
    const cur = normalizeSkinId(selectedId, getState().skin);
    for (const opt of SKIN_OPTIONS) {
      const el = document.createElement("option");
      el.value = opt.id;
      el.textContent = opt.label;
      if (opt.id === cur) el.selected = true;
      selectEl.appendChild(el);
    }
  }

  // Ensure body receives variables once parsed if script ran in <head>
  document.addEventListener("DOMContentLoaded", () => {
    if (activeApplied && !activeApplied.nativeOnly) {
      setVarsOnTargets(activeApplied.palette.vars, activeApplied.skin);
    } else {
      const st = getState();
      const hasSaved = Boolean(localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_CUSTOM_KEY));
      if (hasSaved && st.skin === "custom") {
        const pal = derivePalette(st.color);
        setVarsOnTargets(pal.vars, "custom");
      }
    }
  });

  window.addEventListener("clean-studio-skin-synced", () => {
    applyFromStorage();
    const st = getState();
    try {
      window.dispatchEvent(
        new CustomEvent("clean-custom-skin-change", {
          detail: { skin: st.skin, active: st.skin === "custom", color: st.color },
        })
      );
    } catch {}
  });

  window.CleanStudioCustomSkin = {
    STORAGE_KEY,
    DEFAULT_COLOR,
    SKIN_OPTIONS,
    normalizeSkinId,
    normalizeHex,
    derivePalette,
    getState,
    applySkin,
    apply,
    clear,
    applyFromStorage,
    applyToAllApps,
    syncFromRemote,
    populateSelect,
  };

  // Apply immediately before first paint if user already chose a skin
  applyFromStorage();
})();
