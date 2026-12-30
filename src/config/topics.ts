// Reading order is intentional. IDs refer to collections, never deployment URLs.
const laborReading = [
  'social-reflections',
  'employment-and-wage-competition',
  'history-memory-and-social-progress-revised',
  'life-in-the-ai-era',
];
export const homePicks = laborReading.slice(0, 2);
export const homeReadingTags = ['劳动关系', '就业', '收入分配'];
export const laborTopicId = 'work-and-life';
const laborQuestion = '找工作时，谁有余地谈待遇？';

export const topics = [
  {
    id: laborTopicId,
    title: '劳动与生活',
    question: laborQuestion,
    summary: laborQuestion + '社会发展的成果，怎样才能落到普通劳动者的生活里？',
    aliases: ['劳动者权益调查', '劳动者权益', '劳动权益', '社会科学研究', '劳工权益'],
    posts: laborReading,
    projects: [],
  },
  {
    id: 'firmware',
    title: '固件升级与故障定位',
    summary: '从构建配置到 A/B 双分区，检查镜像如何生成、写入、启动和回滚。',
    posts: ['image-output-debugging', 'stm32-dual-app-iap', 'a-debugging-note'],
    projects: ['linux-device-manager'],
  },
  {
    id: 'serial',
    title: '串口与设备通信',
    summary: '先让 STM32 和 ESP32 正确收发字节，再看 Linux 守护进程怎样管理设备会话。',
    posts: ['work001', 'stm32-dual-app-iap'],
    projects: ['embedded-smart-home', 'linux-device-manager'],
  },
  {
    id: 'astro',
    title: '博客工程实践',
    summary: '从 Markdown 内容管理到跨页播放，再到自动化测试与发布。',
    posts: ['from-markdown-to-blog', 'one-audio-element', 'ci-checks-that-matter'],
    projects: [],
  },
];
