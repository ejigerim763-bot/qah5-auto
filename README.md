# 智慧树问答（qah5）自动回答脚本

在 `qah5.zhihuishu.com` 课程问答页自动答题的 Tampermonkey 用户脚本，文件为 `qah5-auto.user.js`。作者：Mike。

## 功能

- 自动识别题目列表，进入题目详情并点击「我来回答」
- 按题目关键词（呼吸、热身、补水、营养、拉伤、关节、心血管、中暑、疲劳、心态、久坐、卫生、医务监督、体育课等 20+ 主题）生成切题回答
- 以题目标题哈希去重，每题只提交一次；已答过的题自动跳过
- 累计 100 次自动停止，进度保存在 `localStorage`，刷新不丢
- 右下角状态面板：开始 / 停止 / 重置 / 诊断
- 目标次数、停顿时间、卡片选择器可通过 `localStorage` 的 `bai_qah5_cfg` 修改

## 安装

### 方式一：Tampermonkey 安装链接

直接打开下面的链接即可安装：

```text
https://www.tampermonkey.net/script_installation.php#url=https%3A%2F%2Fcdn.jsdelivr.net%2Fgh%2Fejigerim763-bot%2Fqah5-auto%40main%2Fqah5-auto.user.js
```

脚本直链（jsDelivr 镜像，国内可访问）：

```text
https://cdn.jsdelivr.net/gh/ejigerim763-bot/qah5-auto@main/qah5-auto.user.js
```

备用直链（任选一个）：

```text
https://fastly.jsdelivr.net/gh/ejigerim763-bot/qah5-auto@main/qah5-auto.user.js
https://gh-proxy.com/https://raw.githubusercontent.com/ejigerim763-bot/qah5-auto/main/qah5-auto.user.js
https://raw.githubusercontent.com/ejigerim763-bot/qah5-auto/main/qah5-auto.user.js
```

### 方式二：手动安装

1. 打开 Tampermonkey 管理面板 → 「添加新脚本」
2. 清空模板，粘贴 `qah5-auto.user.js` 的全部内容，`Ctrl+S` 保存
3. 打开 qah5 课程问答页并登录智慧树，刷新页面
4. 右下角出现 `Bai · qah5 自动回答 v1.4.0` 面板即安装成功，1.5 秒后自动开始

### 方式三：不装扩展

在 qah5 页面按 `F12` → `Sources` → `Snippets` → `New snippet`，粘贴脚本全文后 `Ctrl+Enter` 运行；不要刷新页面。

> Edge / Chrome 用户需在 `edge://extensions` → Tampermonkey → 详细信息 中打开 **「允许用户脚本」**，否则脚本不会注入页面；并确认 Tampermonkey 中只保留一个本脚本副本。
