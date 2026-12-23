import { OPTICAL_PRESETS, resolveOpticsSettings } from "./optics.js";

/** Why a cut is shown in this material. A bare refractive index never counts as
 * a stated material: most archive drawings carry 1.54 as a default. */
export const MATERIAL_BASIS_LABELS = Object.freeze({
  stated: "图纸写明",
  researched: "资料匹配",
  default: "图纸未写明，按无色钻石展示",
});

const DEFAULT_MATERIAL = Object.freeze({ preset: "diamond", basis: "default" });

/** `entry` is one record of `presets/materials.json`; absent means default diamond. */
export function presetMaterial(entry = DEFAULT_MATERIAL) {
  const preset = OPTICAL_PRESETS[entry.preset];
  if (!preset) throw new TypeError(`Unknown preset material: ${entry.preset}`);
  const bodyColor = entry.bodyColor ?? preset.bodyColor;
  return {
    ...entry,
    settings: { ...preset, preset: preset.id, bodyColor },
    label: preset.label,
    // Colourless is the material itself, not an assumption about its hue.
    colorAssumed: entry.basis === "stated" && entry.color !== "stated" && bodyColor !== "#ffffff",
  };
}

/** Keep the drawing's index beside the display material, so exports still state it. */
export function withPresetMaterial(document, material) {
  const { material: resolved, advanced } = resolveOpticsSettings({ material: material.settings });
  return { ...document, metadata: { ...document.metadata,
    optics: { refractiveIndex: document.metadata?.optics?.refractiveIndex, material: resolved, advanced } } };
}
