import { site } from './site';

/** Build-time defaults. Visitor overrides live only in their own browser. */
export const presentation = {
  sidebar: { position: 'left' as const, tablet: 'left' as const },
  posts: { defaultMode: 'list' as const, columnWidth: 280, gap: 12, pageSize: 5 },
  wallpaper: {
    mode: 'solid' as const,
    scene: 'coast' as const,
    image: 'images/coastal-summer.webp',
    responsive: {
      small: 'images/coastal-summer-800.webp',
      large: 'images/coastal-summer-1280.webp',
    },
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
    logo: site.avatar,
    title: site.title,
    links: site.navigation,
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
