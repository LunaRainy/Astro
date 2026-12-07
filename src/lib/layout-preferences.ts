export const wallpaperModes = ['banner', 'fullscreen', 'transparent', 'solid'] as const;
export const sceneModes = ['coast', 'mist', 'paper'] as const;
export interface DisplayPreference {
  paletteVersion: 2;
  sidebar: 'left';
  layout: 'list';
  wallpaper: (typeof wallpaperModes)[number];
  scene: (typeof sceneModes)[number];
  solid: boolean;
  hue: number;
  font: string;
}
export const displayDefaults: DisplayPreference = {
  paletteVersion: 2,
  sidebar: 'left',
  layout: 'list',
  wallpaper: 'solid',
  scene: 'coast',
  solid: false,
  hue: 205,
  font: 'system',
};
/** Pure and embedded before paint: storage never supplies CSS, URLs or HTML. */
export function parseDisplay(
  raw: string | null,
  defaults: DisplayPreference = displayDefaults,
  fontIds: readonly string[] = ['system'],
): DisplayPreference {
  let value;
  try {
    value = JSON.parse(raw || '{}');
  } catch {
    /* Use configured defaults. */
  }
  const choose = <T extends string>(options: readonly T[], candidate: unknown, fallback: T): T =>
    options.includes(candidate as T) ? (candidate as T) : fallback;
  return {
    paletteVersion: 2,
    sidebar: 'left',
    layout: 'list',
    wallpaper: choose(
      ['banner', 'fullscreen', 'transparent', 'solid'],
      value?.wallpaper,
      defaults.wallpaper,
    ),
    scene: choose(['coast', 'mist', 'paper'], value?.scene, defaults.scene),
    solid: typeof value?.solid === 'boolean' ? value.solid : defaults.solid,
    hue:
      value?.paletteVersion !== 2 && value?.hue === 165
        ? defaults.hue
        : typeof value?.hue === 'number' && Number.isFinite(value.hue)
          ? Math.round(Math.max(0, Math.min(359, value.hue)))
          : defaults.hue,
    font: fontIds.includes(value?.font) ? value.font : defaults.font,
  };
}
export function displayBootstrap(
  key: string,
  defaults: DisplayPreference,
  fonts: readonly { id: string; family: string }[],
) {
  const config = JSON.stringify({ key, defaults, fonts }).replaceAll('<', '\\u003c');
  return `(()=>{const c=${config};const session=globalThis.__shijianAppearance;if(session?.key===c.key){session.apply();return}let raw;try{raw=localStorage.getItem(c.key)}catch{}const p=(${parseDisplay.toString()})(raw,c.defaults,c.fonts.map(f=>f.id));const root=document.documentElement;for(const k of ['sidebar','layout','wallpaper','scene','solid','font'])root.dataset[k]=String(p[k]);root.style.setProperty('--theme-hue',String(p.hue));root.style.setProperty('--site-font',c.fonts.find(f=>f.id===p.font)?.family||c.fonts[0].family)})()`;
}
