# KaoyanRead AI · 考研英语精读工作台

在一篇文章里查词、对照译文、跟读，再用自己的话概括作者的论点。首版附原创样刊《图书馆该数什么？》，打开即可读，无需账号或模型密钥。

**[在线试读](https://kaoyanread-demo.pages.dev/) · [下载 Windows x64 免安装版](https://github.com/loner-hbh/kaoyanread-ai/releases/download/v0.1.0/KaoyanRead-Windows.zip) · [从源码运行](#source)**

![样刊逐段对照与 figure 的文中义](docs/reader.png)

## 用样刊试一次

1. 点第一段的 **change**，看它在这里指哪项新规。标题和正文共收录 104 种不同词形，正文中的每个单词均有释义。
2. 在第二段拖选跨越句号的一段文字，查看两句完整译文。在触屏设备上也可以开启「连选短语」，依次点选起止词。
3. 点第二段左侧的喇叭，试听英音或美音，暂停后可从原处继续。读完末段，再对照文章结构分析里的参考摘要。

| 能力 | 浏览器试读 | Windows x64 便携版 | 自行配置的完整服务 |
|---|---|---|---|
| 原创双语样刊 | 打开网址即可读 | 解压后离线读 | 首次启动导入样刊 |
| 样刊查词、选区句译、英美音录音 | 随刊提供 | 随包提供，可断网使用 | 使用完整阅读器的词典与语音服务 |
| 实时 AI 精解与摘要批改 | 提供预写讲解和参考摘要 | 提供预写讲解和参考摘要 | 配置自己的服务端模型后使用 |
| 已读标记 | 保存在当前浏览器 | 保存在打开阅读器的浏览器 | 本地 FastAPI 模式保存在 SQLite |

## Windows 用户

在 ZIP 上点右键，选择 **全部解压**，再双击 **开始阅读.exe**。默认浏览器会打开样刊；阅读期间可最小化启动窗口，结束后关闭它。同一浏览器和个人资料可找回已读记录。发布页提供 ZIP 的 SHA-256 校验值。

<a id="source"></a>

## 从源码试读：只用前端

安装 Node.js 22 和 npm。在项目根目录打开 Windows PowerShell 5.1，执行：

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run build -- --mode demo
npm.cmd run preview -- --host 127.0.0.1 --port 4173
```

打开 http://127.0.0.1:4173 。点选第一段的 **figure**，看它指哪一个数字；再切到「逐段对照」，比较第二段中的总数与比例。第三段练习分析定语从句，参考摘要在文章结构分析中。纯静态模式从同源 JSON 读取，阅读状态保存在当前浏览器。

## 使用本地 FastAPI

需要 Python 3.12、Node.js 22 和 npm。另开 PowerShell，从项目根目录执行：

```powershell
py -3.12 -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
Push-Location frontend
npm.cmd ci
Pop-Location
powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
```

打开 http://127.0.0.1:5173 。启动脚本生成本地配置，首次向空 SQLite 库导入样刊；重复启动保留阅读状态和现有期刊。后端监听 127.0.0.1:8000。按 Ctrl+C 结束。两种模式的数据分别保存在 SQLite 和浏览器中。

## 可选能力

- 文章重点词自带释义。需要扩大查词范围时，可自行核对数据许可后运行 `backend\.venv\Scripts\python.exe backend\scripts\init_dictionary.py --mode mini`。该操作联网并重建本地词典数据库。
- 默认提供手动 AI 协作提示。实时生成、精解和批改需要自行在服务端配置模型，按提供方条款及额度使用；提交的文本可能发送给对应服务。朗读可能请求第三方音频，也受浏览器语音可用性影响。
- 自托管说明见 [CLOUD_DEPLOY.md](CLOUD_DEPLOY.md)。可选的数据生成产物需自行确认使用和分发权限。
- 贡献前可运行 `npm.cmd run build`（frontend 目录），并参照 PR 工作流运行后端检查。报告问题请描述运行模式、系统和复现步骤。

代码与原创样刊采用 [MIT](LICENSE)。另见[素材及第三方说明](THIRD_PARTY_NOTICES.md)和[安全报告方式](SECURITY.md)。
