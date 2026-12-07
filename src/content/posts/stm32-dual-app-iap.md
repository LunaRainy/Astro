---
title: 'STM32F407 Bootloader + A/B 双 APP IAP：升级闭环与异常回滚'
description: '从 Flash 分区、Image Header、BCB 双副本到串口升级协议和 IWDG 回滚，梳理一套可验证的 STM32 双 APP 固件升级实现。'
publishedAt: '2026-12-07'
kind: tech
category: 工程实践
tags: [STM32, Bootloader, IAP, A/B分区, CRC32, 固件升级]
draft: false
demo: false
---

## 1. 项目背景

原有主 APP / 副 APP 升级流程存在两个实际问题：

- 固件 CRC 不能随构建产物自动生成，版本、镜像长度和校验值需要人工处理；
- 升级流程没有形成完整闭环，写入完成后缺少统一的镜像提交、启动确认和失败回滚机制。

改造后采用 Bootloader + A/B 双 APP 架构。设备始终保留一个可启动槽位，新固件写入非运行槽，校验通过后才切换启动目标。新 APP 首次启动还需要完成确认，超时则由 Bootloader 回滚。

系统由四部分组成：

| 模块 | 主要职责 |
|---|---|
| Bootloader | 读取 BCB、校验 A/B 镜像、选择启动槽、处理回滚 |
| APP | 串口升级、非运行槽写入、镜像提交、启动确认 |
| 上位机 | 解析升级包、选择目标槽、分片传输、查询升级状态 |
| 构建工具 | A/B 分别编译、提取版本、计算 CRC、生成镜像和发布包 |

## 2. Flash 分区与 A/B 链接地址

Flash 采用以下布局：

| 区域 | 地址 | 大小 | 用途 |
|---|---:|---:|---|
| Bootloader | `0x08000000` | 32 KB | 启动决策和镜像校验 |
| BCB0 | `0x08008000` | 16 KB | 启动状态副本 0 |
| BCB1 | `0x0800C000` | 16 KB | 启动状态副本 1 |
| Slot A | `0x08010000` | 192 KB | A 槽镜像 |
| Slot B | `0x08040000` | 192 KB | B 槽镜像 |

每个 APP 槽开头预留 512 字节 Image Header：

| 项目 | Slot A | Slot B |
|---|---:|---:|
| 槽基址 | `0x08010000` | `0x08040000` |
| Image Header | 512 B | 512 B |
| 向量表 / Payload 起点 | `0x08010200` | `0x08040200` |
| Payload 最大长度 | `0x2FE00`（196096 B） | `0x2FE00`（196096 B） |

A、B 使用不同链接地址，因此同一份源码需要分别链接成两个固件。仅把 A 槽 BIN 复制到 B 槽地址，不能保证程序中的绝对地址和向量表引用正确。

工程中维护两份链接脚本：

- Slot A：FLASH 起始地址为 `0x08010200`；
- Slot B：FLASH 起始地址为 `0x08040200`。

Boot 跳转时也会根据槽位选择对应的向量表地址。

## 3. Image Header：描述 APP 镜像

每个槽位开头固定放置 512 字节 Image Header，APP Payload 从偏移 `0x200` 开始。

| 偏移 | 大小 | 字段 | 作用 |
|---:|---:|---|---|
| `0x00` | 4 B | `magic` | 镜像标识，`0x494D4147`（IMAG） |
| `0x04` | 2 B | `header_version` | Header 格式版本，当前为 1 |
| `0x06` | 2 B | `header_size` | 固定 512 |
| `0x08` | 1 B | `slot_id` | 0=A，1=B |
| `0x09` | 1 B | `image_type` | 0=APP，1=Bootloader |
| `0x0C` | 4 B | `firmware_version` | 固件版本 |
| `0x10` | 4 B | `image_size` | Payload 长度，不含 Header |
| `0x14` | 4 B | `image_crc32` | Payload CRC32 |
| `0x18` | 488 B | reserved | 保留区 |

结构体使用 `#pragma pack(push, 1)` 固定字段布局，并通过 `_Static_assert` 检查结构体大小必须为 512 字节。

CRC32 使用 CRC-32/MPEG-2：

```text
Polynomial : 0x04C11DB7
Init       : 0xFFFFFFFF
Input      : MSB first
Final XOR  : 0x00000000
```

校验范围是整个 APP Payload：

```text
[SlotBase + 512, SlotBase + 512 + image_size)
```

Image Header 不参与 Payload CRC32 计算。

## 4. BCB：启动状态账本

BCB（Boot Control Block）记录设备当前启动状态。结构体固定为 52 字节，保存两份，分别位于 BCB0 和 BCB1。

### 4.1 字段布局

| 偏移 | 大小 | 字段 | 作用 |
|---:|---:|---|---|
| `0x00` | 4 B | `magic` | BCB 标识 |
| `0x04` | 4 B | `sequence` | 单调递增序号 |
| `0x08` | 4 B | `bcb_crc32` | 整个 BCB 的 CRC32 |
| `0x0C` | 1 B | `active_slot` | 当前启动目标 |
| `0x0D` | 1 B | `previous_slot` | 上一个槽，回滚目标 |
| `0x0E` | 1 B | `update_state` | 升级状态 |
| `0x0F` | 1 B | `last_error` | 最近错误码 |
| `0x10` | 1 B | `boot_pending` | 新 APP 等待启动确认 |
| `0x11` | 3 B | reserved | 保留 |
| `0x14` | 16 B | `slot_a` | A 槽状态、版本、长度、CRC |
| `0x24` | 16 B | `slot_b` | B 槽状态、版本、长度、CRC |

每个 `slot_info` 占 16 字节：

```text
state       1 B
reserved    3 B
version     4 B
size        4 B
crc32       4 B
```

### 4.2 双副本读写算法

启动读取时：

1. 读取 BCB0 和 BCB1；
2. 检查 `magic`；
3. 将 `bcb_crc32` 清零，计算整个 52 字节结构体的 CRC32；
4. 两份都有效时，选择 `sequence` 较大的一份；
5. 只有一份有效时，使用有效副本；
6. 两份都无效时，初始化默认 BCB，默认启动槽为 A。

更新时始终写入当前有效副本的另一份：

```text
读取当前有效 BCB
      │
      ▼
目标地址 = 另一个 BCB 副本
      │
      ▼
sequence = sequence + 1
      │
      ▼
bcb_crc32 = 0，计算整块 CRC32
      │
      ▼
擦除目标扇区
      │
      ▼
按 32-bit Word 写入 52 字节
      │
      ▼
读回并 memcmp
      │
      ▼
更新 RAM 中的活动副本地址
```

52 字节正好是 13 个 32-bit Word。写入完成后通过读回比较确认内容一致，再切换当前活动副本。

这样更新 BCB 时不会先擦除唯一一份有效记录。写入新副本期间发生掉电，下一次启动仍可读取旧副本。

### 4.3 BCB 状态值

`update_state`：

| 值 | 状态 | 含义 |
|---:|---|---|
| 0 | IDLE | 无升级事务 |
| 1 | ERASING | 保留 |
| 2 | DOWNLOADING | 保留 |
| 3 | VERIFYING | 保留 |
| 4 | READY | 升级已提交，等待新 APP 确认 |
| 5 | ERROR | Boot 层启动异常 |

当前升级进度由上位机维护，MCU 侧主要使用 IDLE、READY 和 ERROR。

Boot 错误码：

| 值 | 含义 |
|---|---|
| `0x20` | 候选镜像启动校验失败，切换备用槽 |
| `0x21` | 新槽启动确认超时，IWDG 触发自动回滚 |

## 5. 升级包：MB01 格式

现场 IAP 使用的升级包由一个 64 字节索引头和 A/B 两个镜像段组成：

```text
┌─────────────────────────────┐
│ MB01 索引头                 │ 64 B
├─────────────────────────────┤
│ Slot A                      │
│   Image Header              │ 512 B
│   APP Payload               │ N B
├─────────────────────────────┤
│ Slot B                      │
│   Image Header              │ 512 B
│   APP Payload               │ M B
└─────────────────────────────┘
```

64 字节索引头包含：

- `magic`：ASCII `MB01`；
- `header_size`：64；
- `slot_count`：2；
- `header_crc32`：索引头 CRC32；
- A/B 两个 24 字节段描述项，记录段偏移、段大小、版本和 Payload CRC32。

上位机先解析索引头，再检查 A/B 段的边界、Image Header、Payload 长度和 CRC32。校验完成后，根据设备当前运行槽选择另一个槽，只传输目标段中 512 字节 Header 后面的 Payload。

一次实机联调包的大小为 196864 字节：

```text
64 B MB01 索引头
+ 2 × (512 B Image Header + 97888 B Payload)
= 196864 B
```

串口实际传输的是一个槽的 97888 字节 Payload，不会把整个 MB01 文件、另一个槽镜像或 512 字节 Image Header 发给 MCU。

## 6. USART1 IAP 通信协议

串口参数固定为 115200、8-N-1。

每帧固定 58 字节：

| 偏移 | 长度 | 字段 | 说明 |
|---:|---:|---|---|
| 0 | 2 B | Sync | `A5 5A` |
| 2 | 1 B | Type | IAP 为 `0x02` |
| 3 | 1 B | OP | SET 为 `0x01`，GET 为 `0x02` |
| 4 | 1 B | Cmd | 命令号 |
| 5 | 1 B | Dir | 请求 1，应答 2 |
| 6 | 1 B | SensorID | IAP 固定为 0 |
| 7 | 4 B | Address | 大端，WRITE 使用 Flash 绝对地址 |
| 11 | 1 B | Length | 有效数据长度，0～44 |
| 12 | 44 B | Data | Value[24] 与 Reserved[20] 连续组成 |
| 56 | 2 B | CRC16 | 大端 |

### 6.1 命令表

| Type | OP | Cmd | 功能 | 关键参数 |
|---|---|---|---|---|
| 0x02 | SET | 0x05 | WRITE | 地址 + 1～44 字节 Payload |
| 0x02 | SET | 0x06 | 切槽/回滚 | 0=A，1=B，0xFF=previous |
| 0x02 | SET | 0x07 | FINISH | 目标槽、Payload 长度、CRC32 |
| 0x02 | GET | 0x08 | GET_SLOT | 返回运行槽和目标槽 |
| 0x02 | GET | 0x09 | GET_STATE | 返回 24 字节状态 |
| 0x17 | SET | 0x01 | 软复位 | 设备复位 |

### 6.2 WRITE：每帧最多 44 字节

假设当前运行 Slot A，目标槽为 Slot B，Payload 起始地址是 `0x08040200`。

每个 WRITE 帧包含：

```text
Address = 0x08040200 + offset
Length  = 本帧有效数据长度（1～44）
Data    = payload[offset : offset + Length]
CRC16   = CRC16(Data[0 : Length])
```

CRC16 参数：

```text
Init = 0xFFFF
Poly = 0x1021
MSB first
```

只有收到成功 ACK 后，上位机才增加已确认传输进度。最后一帧按实际剩余长度发送，例如剩 17 字节，Length 就是 17。

### 6.3 FINISH：提交整个镜像

SET 0x07 的 Length 固定为 9：

| Value 偏移 | 长度 | 内容 | 字节序 |
|---|---|---|---|
| 0 | 1 B | 目标槽 | - |
| 1～4 | 4 B | Payload 长度 | Big Endian |
| 5～8 | 4 B | Payload CRC32 | Big Endian |

MCU 收到 FINISH 后执行：

1. 检查目标槽必须是非运行槽；
2. 从 Flash 读取已经写入的 Payload；
3. 重新计算整段 CRC32；
4. 扫描 Payload 中的固件版本标签；
5. 写入 512 字节 Image Header；
6. 更新 BCB：`previous_slot` 保存旧槽，`active_slot` 切换到目标槽；
7. 设置 `update_state = READY`、`boot_pending = 1`；
8. 返回提交结果。

只有 FINISH 返回成功，上位机才进入复位阶段。

## 7. 从构建到升级的完整流程

### 7.1 固件构建

A/B 使用独立链接脚本：

```text
APP 源码
   │
   ├── Slot A linker script
   │       └── APP_A.bin
   │
   └── Slot B linker script
           └── APP_B.bin
```

构建和打包工具分工如下：

| 工具 | 工作 |
|---|---|
| Makefile | 组织编译、链接和 objcopy |
| A/B linker script | 分别指定两个槽的链接地址 |
| `merge_flash.c` | 读取 A/B BIN，提取版本、计算 CRC，生成 Image Header、BCB 和合并镜像 |
| `build_merged.sh` | 串联 clean、编译、镜像合并和版本化归档 |
| `fwpack_mb100.py` | 生成供上位机使用的 MB01 自描述升级包 |
| Jenkins | 执行自动构建和产物归档 |

固件内使用 8 字节 `FWV1` 标签：

```text
magic   = 0x31565746  // "FWV1"
version = uint32，Little Endian
```

打包工具扫描实际 BIN 中的标签，提取版本写入 Image Header 和 BCB。APP 升级提交时也会扫描已经写入 Flash 的 Payload，版本信息以实际固件内容为准。

这里有两种用途不同的产物：

- 合并烧录镜像：包含 BCB 和 A/B 两个槽，供初次烧录或整片恢复使用；
- MB01 IAP 包：供上位机在线升级，包含索引头和 A/B 镜像段。

### 7.2 在线升级时序

```text
上位机连接 USART1
       │
       ▼
GET_SLOT + GET_STATE
       │
       ▼
解析 MB01，校验索引头和 A/B 镜像
       │
       ▼
选择非运行槽
       │
       ▼
SET 0x05：按 44B 分片写入 Payload
       │
       ▼
每帧 CRC16 + ACK
       │
       ▼
SET 0x07：MCU 重新计算 Payload CRC32
       │
       ▼
写 Image Header
       │
       ▼
更新 BCB，设置 boot_pending=1
       │
       ▼
软复位
       │
       ▼
Boot 校验目标槽并跳转
       │
       ▼
APP 启动后调用 iap_confirm_boot()
       │
       ▼
清除 boot_pending，update_state=IDLE
       │
       ▼
上位机重新查询状态，确认升级完成
```

## 8. Bootloader 启动、校验与回滚

### 8.1 镜像校验

Boot 读取候选槽的 Image Header 和 Payload，依次检查：

1. Header magic、版本和长度；
2. 镜像类型、槽位和 Payload 长度；
3. 初始 MSP 是否位于合法 RAM 范围且 8 字节对齐；
4. Reset_Handler 是否带 Thumb 位；
5. Reset_Handler 是否落在当前镜像范围；
6. Payload CRC32 是否匹配。

BCB 中的 Slot 信息用于记录状态和版本，实际启动前仍会读取 Flash 中的镜像重新校验。

### 8.2 跳转 APP

跳转前执行以下操作：

- 关闭全局中断；
- 停止 SysTick；
- 将 RCC 恢复到默认状态；
- 清除 NVIC 中断使能和 pending；
- 设置 `SCB->VTOR` 为目标 APP 向量表；
- 设置 MSP；
- 恢复线程模式使用 MSP；
- 跳转到 Reset_Handler。

A/B 的向量表地址分别是 `0x08010200` 和 `0x08040200`。

### 8.3 过渡 IWDG：新固件启动确认

只有 `boot_pending = 1` 时，Boot 才启动过渡 IWDG。

当前配置：

| 项目 | 值 |
|---|---|
| 时钟源 | LSI |
| 预分频 | LSI / 128 |
| 估算计数频率 | 约 250 Hz |
| 重装值 | 4095 |
| 超时时间 | 约 16 秒 |

Boot 启动看门狗后跳转到新 APP。新 APP 必须在正常启动后持续喂狗，并调用 `iap_confirm_boot()`：

```text
boot_pending = 0
update_state = IDLE
last_error = 0
```

### 8.4 新 APP 启动失败时自动回滚

如果新 APP 卡死或无法完成确认，IWDG 超时复位。

Boot 读取复位原因和 BCB：

```text
boot_pending == 1
reset_reason == RESET_IWDG
          │
          ▼
将当前 active_slot 标记为 INVALID
          │
          ▼
update_state = ERROR
last_error = 0x21
          │
          ▼
active_slot = previous_slot
boot_pending = 0
          │
          ▼
写回 BCB
          │
          ▼
启动旧槽 APP
```

如果镜像在启动前就没有通过 Header、向量表或 CRC 校验，Boot 记录 `last_error = 0x20`，然后继续检查备用槽。

候选槽按 active、previous、另一个槽的顺序检查。两个槽都无效时，Boot 停止跳转，等待通过外部调试器重新烧录。

## 9. Flash 擦写与升级重试

APP 负责擦写非运行槽。当前实现使用懒擦除：写入目标位置前检查 Flash 内容，如果目标位置不是 `0xFF`，就擦除所在扇区，再进行写入。

这个策略减少了升级开始时的整槽擦除，但有一个实际问题：**重复 WRITE 可能破坏之前已经写入的数据。**

例如：

1. 上位机发送一个 44 字节数据块；
2. MCU 已经完成 Flash 写入；
3. ACK 在串口传输中丢失；
4. 上位机超时后重发同一个地址的数据；
5. MCU 发现目标位置已经不是 `0xFF`，再次擦除整个扇区；
6. 同一扇区内之前写入的数据也被清除。

这会导致后续整包 CRC32 失败。问题在于 Flash 写入和 ACK 重试缺少幂等性。

更合适的改法是：

- 增加 BEGIN_UPGRADE 命令；
- BEGIN 阶段一次性擦除目标槽所需扇区；
- DATA 阶段只编程，不再触发擦除；
- 收到重复块时先比较 Flash 内容，相同则直接 ACK；
- 为数据块增加 offset 或 block sequence，便于关联请求和应答。

这也是当前升级链路最值得继续改进的地方。

## 10. 板端验证

累计完成 30 余轮板端升级和回归，主要覆盖：

- A → B、B → A 槽位切换；
- Image Header 和 Payload CRC32 校验；
- 非运行槽写入；
- 升级中断后的重新升级；
- 新 APP 启动异常；
- IWDG 触发后的自动回滚；
- 升级后原有业务功能检查。

一次断电测试中，A 槽写入进行到 2332 / 97888 字节时中断供电。重新上电后，设备从 B 槽启动，随后重新写入 A 槽并完成升级。这个结果验证了升级过程中始终保留另一槽可启动固件的设计。

## 11. 这套实现的关键技术点

### 11.1 A/B 分别链接

两个槽有不同的运行地址，必须使用两份 linker script 分别生成镜像。镜像头偏移、向量表地址、VTOR 和 Reset_Handler 必须保持一致。

### 11.2 镜像头最后提交

升级先写 Payload，校验通过后写 Image Header，最后更新 BCB。Boot 通过 Header 和 CRC 判断槽位是否可启动。

### 11.3 BCB 双副本交替写

使用 CRC 和 sequence 选择最新状态，更新时写另一副本，读回一致后才切换活动记录。

### 11.4 下载成功与启动成功分开处理

FINISH 只代表镜像写入和提交成功。新 APP 还需要在 IWDG 窗口内完成启动确认，设备才清除 pending 状态。

### 11.5 构建、打包和升级共用镜像定义

Makefile、A/B linker script、merge_flash、MB01 打包器和 MCU 侧 Image Header 使用统一的槽位、版本、长度和 CRC 约定，减少构建端与设备端对镜像格式的理解偏差。

## 12. 总结

这套 IAP 的核心链路可以概括为：

```text
A/B 独立编译
    → 自动提取版本和 CRC
    → 生成 Image Header / MB01
    → 写入非运行槽
    → 整包 CRC32 校验
    → BCB 提交启动目标
    → Boot 镜像校验
    → IWDG 监督首次启动
    → APP 确认或自动回滚
```

最终实现了从固件构建、升级包生成、串口传输、Flash 写入、启动切换到异常回滚的完整流程，并完成 30 余轮板端升级与回归测试。

CRC32 用于检测传输和存储损坏。若产品需要防止固件被恶意替换，还需要在此基础上增加数字签名和 Boot 公钥验证。
