export interface SiteConfig {
  title: string;
  homeTopic: string;
  homeDescription: string;
  author: string;
  description: string;
  avatar: string;
  social: { label: string; url: string }[];
  focus: string[];
  interests: string[];
  timeline: { year: string; text: string }[];
  defaultTheme: 'system' | 'light' | 'dark';
}

const focus = ['社会科学研究', '劳动者权益调查'];
const homeTopic = focus.join('与');
const author = '红叶清雨';
const introduction = author + '的个人博客，关注' + homeTopic;

export const site: SiteConfig = {
  title: 'Qing Notes',
  homeTopic,
  homeDescription: introduction + '，谈就业、工时、收入和普通人的日常生活。',
  author,
  description: introduction + '，也写生活随笔，分享半音阶口琴谱。',
  avatar: 'images/avatar-user.webp',
  social: [{ label: 'GitHub', url: 'https://github.com/LunaRainy' }],
  focus,
  interests: ['半音阶口琴', 'CS'],
  timeline: [],
  defaultTheme: 'system',
};
