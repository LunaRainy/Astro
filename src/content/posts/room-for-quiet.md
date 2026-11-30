---
title: 本站音乐台的取舍：完整曲目，手动播放
description: 音乐台保留五首已上传的完整歌曲，不混入试听片段；默认静音、按需加载，播放控件可以收起。
publishedAt: 2026-11-22
updatedAt: 2026-12-01
kind: life
category: 音乐
tags: [音乐, Summer Pockets, 日常]
draft: false
featured: true
demo: false
tone: sand
---

音乐台优先保证三件事：点开能听完整，曲目版本认得清楚，阅读时可以随时暂停或收起。歌单数量排在这三项之后。

因此，本站只保留红叶清雨上传的五首完整歌曲。试听片段已经移除；只有名称和封面、没有可播放文件的条目，也不进入歌单。

## 当前歌单与版本

| 曲目 | 对应专辑 |
| --- | --- |
| Summer Pockets | Summer Pockets Original SoundTrack |
| 青き此方 | アスタロア／青き此方／夏の砂時計 |
| 夏恋 | OTOKAZE |
| RING RING RING! | Little Busters! Original SoundTrack |
| Sea, You & Me | Summer Pockets Original SoundTrack |

《青き此方》这里采用完整歌曲的单曲专辑信息；REFLECTION BLUE 原声专辑中另列有 Game Size 版本，不能混写。《夏恋》来自 Otokaze 的专辑，不应归到 Key 原声中。这些信息分别可以在 [Summer Pockets 音乐页](https://key.visualarts.gr.jp/summer/sound.html)、[REFLECTION BLUE 音乐页](https://key.visualarts.gr.jp/summer_rb/sound.html)、[Little Busters! 原声页](https://key.soundslabel.com/ksl_html/ksl0035/ksl0035.html)与 [Otokaze 专辑页](https://otokaze-music.bandcamp.com/album/o-t-o-k-a-z-e)核对。

同名音乐可能有游戏长度版、完整演唱版和重新编曲版。专辑字段应说明实际提供的版本，不能为了统一封面而把它们当成同一份文件。

## 默认不响，播放之后也能收起

读者打开文章时，没有表达听歌的意愿。默认不自动播放，可以直接避免打断；音频使用 `preload="none"`，在主动播放前不加载曲目媒体。进入站点不应先为整张歌单付出流量。

开始播放后，迷你控件可以收起，保留封面、播放/暂停和展开入口。进入正文后仍能控制声音，同时减少对阅读区域的占用。

站内客户端导航会保留当前播放。刷新或离开站点后，需要再次手动开始。这一行为由播放器的生命周期决定，页面会保存有效进度，但不会承诺离站后声音仍能延续。

## 新歌的加入标准

后续加歌，先检查完整文件能否加载、播放和拖动进度，再核对曲名、版本和封面，最后补齐歌单信息。随机和顺序播放都要能走到新曲目。缺少实际音频的条目先不发布。

我希望这里是一份数量不多、每一项都能用的歌单。维护好现有五首，比继续填入打不开的名字更有价值。

[打开音乐台](../../music/) · [查看《Summer Pockets》半音阶口琴谱](../../music/scores/)
