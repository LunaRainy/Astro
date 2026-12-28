import { site } from './site';

/** Fixed left/list layout. Other appearance choices are local to each visitor. */
export const presentation = {
  sidebar: { position: 'left' as const, tablet: 'left' as const },
  posts: { defaultMode: 'list' as const, pageSize: 5 },
  wallpaper: {
    mode: 'solid' as const,
    scene: 'coast' as const,
    day: { small: 'images/shore-day-800.webp', large: 'images/shore-day-1600.webp' },
    night: { small: 'images/shore-night-800.webp', large: 'images/shore-night-1600.webp' },
  },
  hue: 205,
  font: 'system',
  footer: { replaceDefault: false },
  fonts: [
    {
      id: 'system',
      label: '现代黑体',
      family:
        'Inter, MiSans, "HarmonyOS Sans SC", "Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
    },
  ],
  navbar: {
    logo: 'favicon.png',
    title: site.title,
  },
};

export const appearanceDefaults = {
  paletteVersion: 2 as const,
  sidebar: presentation.sidebar.position,
  layout: presentation.posts.defaultMode,
  wallpaper: presentation.wallpaper.mode,
  scene: presentation.wallpaper.scene,
  solid: false,
  hue: presentation.hue,
  font: presentation.font,
};
