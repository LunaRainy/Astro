// Reading order is intentional. IDs refer to collections, never deployment URLs.
export const homePicks = ['stm32-dual-app-iap', 'image-output-debugging'];

export const topics = [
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
