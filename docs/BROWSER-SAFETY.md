# Windows 浏览器测试与账户锁定排查

2026-12-05。状态：配置修复与无浏览器检查已完成；本机 Security 日志验证尚未完成，不能宣称账户锁定问题已消失。

## 原因与证据边界

Chromium [562403601](https://issues.chromium.org/issues/562403601) 记录了新用户配置触发 Windows 空密码状态检查的回归：Autofill 初始化进入设备重新认证能力检查，最终调用 `LogonUser`。非空密码账户可能产生 4625；反复创建新配置会累积失败计数。相关跟踪见 [541310282](https://issues.chromium.org/issues/541310282)。这与用户报告的 Chrome 4625、随后 4740 相符，是本次最符合现象的原因；尚不能凭项目日志确认两次锁定的直接调用链。

本会话记录确认：

- 临时截图脚本使用 `chromium.launch({channel:'chrome',headless:true})`。每次脚本调用启动一个浏览器，再复用多个 context。一次 144 张截图不是 144 个 Chrome，但多轮脚本确实反复启动了浏览器。
- 旧 Playwright 配置为单 worker。通常一个 worker 复用一个浏览器，测试失败后 worker 会重启。多次运行、失败重跑会增加启动次数；不是每个测试都会新建浏览器。
- 上述默认启动使用 Playwright 的临时用户配置。旧 `measure-performance.mjs` 则分别调用 Lighthouse CLI 测量手机与桌面，形成两次独立 Chrome 启动及临时配置。
- 本轮没有调用浏览器 MCP，也没有直接调用 `Puppeteer.launch`。Lighthouse 内部使用 Puppeteer 连接；此前已退出进程的完整命令行没有被保留，不能事后冒充“实际参数已全部捕获”。
- 排查时本机 Chrome 为 `158.0.8127.89`。存活的日常 Chrome 已带两个禁用项，未修改其进程、快捷方式或配置文件。

读取 Security 时出现 `Attempted to perform an unauthorized operation`。带筛选的第一次查询返回“没有匹配事件”，进一步读取日志元数据和最新事件才明确发现权限不足。因此没有把空查询当作零失败证据。用户暂时无法运行管理员监测，后续本地浏览器启动保持阻止。

## 持久化修复

`scripts/browser-policy.mjs` 是统一入口：

- 将所有已有 `--disable-features` 值与 `AutofillAiWalletPrivatePasses,AutofillAmbientAutofill` 合并、去重，只输出一个开关。保留 chrome-launcher 默认禁用项与其他启动参数。
- 使用 `reports/test-browser/profile` 专用配置。`browser-session.mjs` 只负责一个受控 Chrome；再次运行测试复用其本地 CDP 端口。锁文件阻止多个启动器同时占用配置。
- Playwright worker 通过 `tests/browser/fixtures.mjs` 连接，不再负责启动 Chrome。每个测试仍创建隔离 context，原有断言、存储隔离和测试数量保留。
- 连接后调用 `Browser.getBrowserCommandLine` 检查实际参数。配置正确但实际命令行缺项时仍拒绝测试。
- Lighthouse 改用 Node API 连接同一个端口，手机、桌面顺序测量，连接失败不会退回自动启动。Windows 上禁止旧 LHCI 自动启动路径；Ubuntu CI 的既有 LHCI 检查保持原样。
- 临时视觉审查脚本也改为连接同一入口。后续代理约束写入仓库和工作区 `AGENTS.md`。

新增的 `chrome-launcher` 直接开发依赖固定为已有传递依赖版本 `1.2.3`，没有增加网站运行时依赖。

## 安全日志验证流程

在管理员 PowerShell 运行：

```powershell
& '.\scripts\windows-security-watch.ps1' -WatchSeconds 1800
```

脚本先验证 Security 可读且启用，记录基线 RecordId，导出过去 24 小时的相关事件摘要，再每秒读取新增 4625/4740。只导出时间、记录号、进程、状态码、登录类型，不导出账户名或完整事件文本。

普通项目终端再运行：

```powershell
npm run browser:start
npm run test:e2e
npm run measure:performance
npm run browser:stop
```

监测缺失、超过 10 秒未更新、读取失败、出现首个新的 Chrome 4625 或任意 4740，均阻止测试。运行中的专用实例会在下一次检查时停止；不继续尝试、不探测账户锁定阈值。只有已创建的测试进程会被关闭，显式专用配置目录会保留。

报告位于忽略提交的 `reports/windows-security/`，专用实例的参数、PID、版本和配置路径记录在 `reports/test-browser/session.json`。完成验证需要同时确认实际命令行、复用的 PID/配置路径，以及完整观测窗口内新增 Chrome 4625 与 4740 均为 0。一次通过也只是该版本、该机器、该测试窗口内的结果。

## 本次实际检查

- 参数合并、非法参数拒绝、监测时效/权限/首个失败阻断、入口防回退、配置目录初始化、启动中途失败清理：6 项 Node 测试通过。
- PowerShell 脚本通过语法解析。没有在无权限条件下假装执行日志验证。
- Playwright 发现 61 项浏览器测试；原有测试只改用共享 fixture，没有删除或降低断言。
- `browser:start`、E2E、性能脚本在当前无监测条件下均已实际在启动前拒绝；拒绝记录随本轮工作输出保存。前后进程检查只有同一个日常 Chrome 主进程，没有新增测试主进程。
- `npm run verify` 通过：156 项 Node 测试、类型/架构检查、68 个静态页面和构建产物契约均通过。
- `npm run verify:pages -- --repo=LunaRainy/Astro` 通过根路径、项目子路径与自定义域名三个场景。
- Ubuntu CI 已实际验证：命令行检查通过，61 项 E2E、44 张全页截图和两轮 Lighthouse 复用同一个 Chrome 159 进程，日志记录一次启动与一次按请求停止。首次 CI 暴露专用目录未创建的问题，随后补上初始化与中途启动失败清理，并增加对应测试；没有删除或放宽原测试。
- **Windows 尚未验证**：本机修复后 Chrome 的实际启动、跨完整测试的复用和真实 4625/4740 增量。需有可读 Security 监测后完成。Ubuntu 的通过结果不作为 Windows 账户锁定已经消失的证据。

未修改 Windows 账户锁定策略，未清除安全日志，未删除或改动日常浏览器配置。
