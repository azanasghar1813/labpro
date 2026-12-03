// Persisted UI zoom & text-size helper.
// - UI Zoom scales the root `html` font-size (16px * uiScale/100), scaling all
//   `rem`-based layout, spacing, cards, and modals without breaking fixed positioning.
// - Text Size sets `--ui-text-scale` (textScale/100) so text across all screens
//   can be made larger or smaller independently of layout zoom.

export const UI_SCALE_KEY = 'labpro_ui_scale';
export const DEFAULT_UI_SCALE = 75;
export const MIN_UI_SCALE = 65;
export const MAX_UI_SCALE = 125;

export const TEXT_SCALE_KEY = 'labpro_text_scale';
export const DEFAULT_TEXT_SCALE = 100;
export const MIN_TEXT_SCALE = 85;
export const MAX_TEXT_SCALE = 135;

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function getUiScale(): number {
  if (typeof window === 'undefined') return DEFAULT_UI_SCALE;
  try {
    const raw = window.localStorage.getItem(UI_SCALE_KEY);
    return raw ? clamp(Number(raw), MIN_UI_SCALE, MAX_UI_SCALE, DEFAULT_UI_SCALE) : DEFAULT_UI_SCALE;
  } catch {
    return DEFAULT_UI_SCALE;
  }
}

export function applyUiScale(scale: number): number {
  const clamped = clamp(scale, MIN_UI_SCALE, MAX_UI_SCALE, DEFAULT_UI_SCALE);
  if (typeof document !== 'undefined') {
    const px = (16 * clamped) / 100;
    document.documentElement.style.fontSize = `${px.toFixed(2)}px`;
  }
  return clamped;
}

export function setUiScale(scale: number): number {
  const clamped = applyUiScale(scale);
  if (typeof window !== 'undefined') {
    try { window.localStorage.setItem(UI_SCALE_KEY, String(clamped)); } catch { /* ignore */ }
  }
  return clamped;
}

export function getTextScale(): number {
  if (typeof window === 'undefined') return DEFAULT_TEXT_SCALE;
  try {
    const raw = window.localStorage.getItem(TEXT_SCALE_KEY);
    return raw ? clamp(Number(raw), MIN_TEXT_SCALE, MAX_TEXT_SCALE, DEFAULT_TEXT_SCALE) : DEFAULT_TEXT_SCALE;
  } catch {
    return DEFAULT_TEXT_SCALE;
  }
}

export function applyTextScale(scale: number): number {
  const clamped = clamp(scale, MIN_TEXT_SCALE, MAX_TEXT_SCALE, DEFAULT_TEXT_SCALE);
  if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty('--ui-text-scale', (clamped / 100).toFixed(2));
  }
  return clamped;
}

export function setTextScale(scale: number): number {
  const clamped = applyTextScale(scale);
  if (typeof window !== 'undefined') {
    try { window.localStorage.setItem(TEXT_SCALE_KEY, String(clamped)); } catch { /* ignore */ }
  }
  return clamped;
}

export function initUiScale(): void {
  applyUiScale(getUiScale());
  applyTextScale(getTextScale());
}

export function autoAdjustDisplay(): { uiScale: number; textScale: number; summary: string } {
  const w = typeof window !== 'undefined' ? window.innerWidth : 1366;
  const h = typeof window !== 'undefined' ? window.innerHeight : 768;
  const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;

  let targetUi = DEFAULT_UI_SCALE;
  let targetText = DEFAULT_TEXT_SCALE;
  let profile = 'Compact Laptop';

  if (w <= 480) {
    targetUi = 90;
    targetText = 105;
    profile = 'Small Mobile';
  } else if (w <= 768) {
    targetUi = 85;
    targetText = 105;
    profile = 'Mobile / Large Phone';
  } else if (w <= 1024) {
    targetUi = 80;
    targetText = 105;
    profile = 'Tablet';
  } else if (w <= 1380 || (dpr >= 1.25 && w <= 1550)) {
    targetUi = 75;
    targetText = 105;
    profile = 'Laptop / Scaled Display';
  } else if (w <= 1920) {
    targetUi = 80;
    targetText = 100;
    profile = 'Full HD Desktop';
  } else {
    targetUi = 95;
    targetText = 105;
    profile = 'Large / 2K–4K Monitor';
  }

  const uiScale = setUiScale(targetUi);
  const textScale = setTextScale(targetText);
  return {
    uiScale,
    textScale,
    summary: `Detected ${w}×${h} (${dpr.toFixed(2).replace(/\.00$/, '')}x) · ${profile} → Zoom ${uiScale}%, Text ${textScale}%`,
  };
}
