# 智慧树问答（qah5）自动回答脚本

一个 Tampermonkey 用户脚本：在 `qah5.zhihuishu.com` 的课程问答页里自动进入题目 → 点击「我来回答」→ 按题目关键词生成切题回答 → 点击「立即发布」→ 返回列表，每题只提交一次，累计 100 次自动停止。

- 脚本文件：`qah5-auto.user.js`
- 适配站点：`https://qah5.zhihuishu.com/*`
- 当前版本：`1.4.0`

## 功能

- 自动识别题目卡片（支持 `li.question-item` 等选择器，并带“从回答按钮反推卡片”的兜底）
- 点击标题后自动在当前标签页进入题目详情（覆盖 `window.open`，避免被新标签页打断）
- 没有「我来回答」按钮的题目，自动判定为“已答过/不可答”并跳过
- 回答内容根据题目关键词从 20+ 个运动健康主题（呼吸、热身、拉伸、补水、营养、拉伤、关节、心血管、中暑、疲劳、过量、心态、体质、风险、久坐、卫生、医务监督、健康、体育课、运动不足、强度频率等）中抽取要点组织，不套用通用模板
- 以题目标题的哈希作为去重键，每题只提交一次；进度与已答记录保存在 `localStorage`
- 达到 `targetCount`（默认 100）自动停止
- 右下角状态面板：开始 / 停止 / 重置 / 诊断

## 安装

### 方式 A：Tampermonkey 安装链接（推荐用于发布）

1. 把 `qah5-auto.user.js` 上传到一个公开可访问的地址（GitHub Raw、jsDelivr、Gist、Greasy Fork 均可）；
2. 用下面格式拼出安装链接（`#url=` 后面是 URL 编码后的脚本直链）：

```text
https://www.tampermonkey.net/script_installation.php#url=https%3A%2F%2Fraw.githubusercontent.com%2F<USER>%2Fqah5-auto%2Fmain%2Fqah5-auto.user.js
```

3. 在装有 Tampermonkey 的浏览器里打开这个链接，点「安装」。

PowerShell 生成安装链接：

```powershell
$raw = 'https://raw.githubusercontent.com/<USER>/qah5-auto/main/qah5-auto.user.js'
'https://www.tampermonkey.net/script_installation.php#url=' + [uri]::EscapeDataString($raw)
```

### 方式 B：手动安装

1. 打开 Tampermonkey 管理面板 → 「添加新脚本」；
2. 清空模板，粘贴 `qah5-auto.user.js` 的全部内容；
3. `Ctrl+S` 保存，确认脚本开关为绿色；
4. 刷新 `qah5.zhihuishu.com` 页面。

### 方式 C：不装扩展（DevTools Snippet）

1. 在 qah5 页面按 `F12` → `Sources` → 左侧 `Snippets` → `New snippet`；
2. 粘贴脚本全文，`Ctrl+Enter` 运行；
3. 脚本的 `window.open` 覆盖会让页面内跳转保持在当前标签页（qah5 是 SPA，哈希路由不刷新页面），脚本存活直到 100/100；**不要刷新页面**。

### Edge / Chrome 版 Tampermonkey 必须打开“允许用户脚本”

Edge 159 / Chrome 159 对应 Chromium MV3 扩展，Tampermonkey 需要在扩展详情页打开 **「允许用户脚本 / Allow User Scripts」**，否则脚本能保存但不会注入页面：

`edge://extensions` → Tampermonkey → 详细信息 → 允许用户脚本（找不到时先打开左侧“开发人员模式”）。

同时请确认 Tampermonkey 里**只有一个**本脚本的副本（旧版本 v1.0.0 / v1.2.0 会与新版共用 `__BAI_QAH5__` 标志，先运行的那个会生效）。

## 使用

1. 打开目标页（需已登录智慧树，落在 `login.zhihuishu.com` 时不会运行脚本）：

```text
https://qah5.zhihuishu.com/qa.html#/web/home/1000008810?role=2&recruitId=468366&fromUrl=https%3A%2F%2Fstudywisdomh5.zhihuishu.com%2Fstudy%2Findex%3FrecruitAndCourseId%3D4e5e515b435f4859454a5859584d514258&VNK=200fe777
```

2. 右下角出现面板 `Bai · qah5 自动回答 v1.4.0`，1.5 秒后自动开始；
3. 状态行示例：`进度 21/100｜运行中｜已答 33｜跳过 0`；
4. 到 100 自动停止。进度与去重记录存在 `localStorage` 的 `bai_qah5_state_v3`，刷新不丢；点「重置」清空后重新计数。

## 配置

在 qah5 页面控制台写入 `localStorage` 后刷新即可覆盖默认值：

```js
localStorage.setItem('bai_qah5_cfg', JSON.stringify({
  targetCount: 100,          // 目标提交次数
  clickDelay: [900, 2200],   // 题目之间的随机停顿（毫秒）
  afterSubmit: [700, 1600],  // 提交后的随机停顿
  autoStart: true,           // 打开页面自动开始
  panel: true,               // 显示右下角面板
  cardSelectors: ['.question-item']  // 列表改版时替换卡片选择器
}));
```

## 工作原理

- **列表**：`getCards()` 仅在 `#/web/home/...` 路由下返回卡片；先按 `cardSelectors` 匹配，匹配不到时从页面上的“回答/去回答”按钮向上找卡片容器
- **去重**：`cardKey()` 优先取 `.question-content` 文本的 FNV 哈希（`q:xxxxxxxx`），避免“N回答/围观”数字变化导致同一题重复尝试
- **进入详情**：点击题目标题；注入时覆盖 `window.open`，把 qah5 的详情 URL 改成 `location.href` 同页跳转
- **答题**：等待 `.my-answer-btn`（最多 3 秒）；没有则标记“已答过”；点击后在 `.el-dialog` 的 `textarea.el-textarea__inner` 填回答，再点「立即发布」（`.up-btn`）
- **成功判定**：出现“成功/发布成功”提示，或输入弹窗消失；失败/空内容/审核未通过提示会放弃本题并跳过
- **生成回答**：`TOPICS` 数组按关键词命中，取 2~4 个要点加一句收尾；没命中时使用“运动前/中/后”通用要点并引用题干
- **返回列表**：优先点“返回”，否则 `history.back()`，最后按进入前的 hash 恢复

## 发布与自动更新

脚本内可加入以下两行，让已安装的副本在版本号递增后自动更新：

```javascript
// @updateURL    https://raw.githubusercontent.com/<USER>/qah5-auto/main/qah5-auto.user.js
// @downloadURL  https://raw.githubusercontent.com/<USER>/qah5-auto/main/qah5-auto.user.js
```

发布步骤：

1. 新建 public 仓库（例如 `qah5-auto`），上传 `qah5-auto.user.js`；
2. 复制 Raw 地址：`https://raw.githubusercontent.com/<USER>/qah5-auto/main/qah5-auto.user.js`；
3. 按上面的格式拼 `script_installation.php#url=...` 链接，发到 README 或群聊；
4. 以后更新时：改文件 → commit → 把 `@version` 加一（`1.4.0` → `1.4.1`）。

如果 `raw.githubusercontent.com` 访问不了，可用 jsDelivr 镜像：

```text
https://cdn.jsdelivr.net/gh/<USER>/qah5-auto@main/qah5-auto.user.js
```

## 调试

在 qah5 页面的控制台可用：

| 命令 | 作用 |
|---|---|
| `__baiScan()` | 输出当前页面诊断：是否加载、路由、卡片数、按钮文字、疑似元素类名 |
| `__baiLearn()` | 打印最近的候选“提交请求”和“列表请求”（URL/body/响应） |
| `__baiPost({...})` | 按抓到的模板直接 POST 一条回答（备用接口模式） |
| `BAI.state` / `BAI.CFG` | 查看当前进度、已答/跳过记录、配置 |
| `BAI.stop()` / `BAI.run()` / `BAI.resetAll()` | 手动停止 / 开始 / 重置 |
| `BAI.genAnswer('seed', '题目文本')` | 单独测试回答生成 |

## 常见问题

**装好了但页面没变化**
1. Edge/Chrome 的 Tampermonkey 详情页里「允许用户脚本」是否打开；
2. Tampermonkey 管理面板里是否有多个同名脚本（保留 v1.4.0，删掉旧版）；
3. 是否刷新过 qah5 页面；
4. 是否已登录（`login.zhihuishu.com` 不匹配脚本）；
5. 控制台执行 `!!window.__BAI_QAH5__`，`false` 表示仍未注入。

**有面板但一直“跳过”**
- 该题已答过/不可答是正常现象；如果所有题都跳过，查看控制台 `[Bai]` 日志中“没找到答题输入框/提交按钮”的提示，必要时用 `__baiScan()` 看按钮文字，改 `BUTTON_TEXTS` 或选择器。

**点“开始”没反应**
- 检查是不是在题目详情页（面板显示“已答过”循环）；点「重置」或手动返回列表页。

## 文件

| 文件 | 说明 |
|---|---|
| `qah5-auto.user.js` | 用户脚本本体（可直接发布） |
| `README.md` | 本说明 |
| `edge-qah5.mjs` | 本地调试用：用 Edge 的 junction 配置目录启动带调试端口的窗口并注入脚本 |
| `attach-qah5.mjs` | 本地调试用：附着到 9222 调试端口，向新文档注入脚本并打印状态 |
| `run-qah5.mjs` / `playwright-qah5.mjs` | 本机 Chrome / Playwright 启动脚本（零依赖 / 需 playwright） |

## 说明

脚本仅用于个人自动化学习与页面结构研究；在智慧树等平台批量提交内容可能违反平台规则，账号风险自行承担。
