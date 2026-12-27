export interface SiteConfig {
  title: string;
  homeTopic: string;
  homeDescription: string;
  author: string;
  description: string;
  avatar: string;
  social: { label: string; url: string }[];
  interests: string[];
  timeline: { year: string; text: string }[];
  defaultTheme: 'system' | 'light' | 'dark';
}

export const site: SiteConfig = {
  title: 'Qing Notes',
  homeTopic: '嵌入式与 Linux 博客',
  homeDescription:
    '红叶清雨的个人博客，记录 STM32、ESP32 和 Linux 的开发笔记与项目实践，也收录个人日志与口琴谱。',
  author: '红叶清雨',
  description: '红叶清雨的个人博客，收录技术文章、项目、日志与口琴谱。',
  avatar: 'images/avatar-user.webp',
  social: [{ label: 'GitHub', url: 'https://github.com/LunaRainy' }],
  interests: ['STM32', 'ESP32', 'Linux', '半音阶口琴'],
  timeline: [],
  defaultTheme: 'system',
};
