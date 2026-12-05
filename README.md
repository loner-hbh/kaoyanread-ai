# KaoyanRead AI · 考研英语精读工作台

**单篇样刊体验版**提供一篇固定的原创双语文章，在线试读和 Windows 离线样刊内容相同。**完整工作台（自行部署）**支持建立自己的期刊库，并可接入模型进行实时精解与摘要批改。

**[下载 Windows 完整工作台安装包](https://github.com/loner-hbh/kaoyanread-ai/releases/download/v0.1.0/KaoyanRead-Setup-x64.exe) · [在线体验单篇样刊](https://kaoyanread-demo.pages.dev/) · [下载 Windows 离线样刊](https://github.com/loner-hbh/kaoyanread-ai/releases/download/v0.1.0/KaoyanRead-Sample-Windows-x64.zip) · [部署完整工作台](#full-workbench)**

| 功能 | 单篇样刊体验版（网页 / Windows） | 完整工作台（自行部署） |
|---|---|---|
| 内容与更新 | 固定 1 篇《图书馆该数什么？》，没有每日更新 | 首次启动附同一篇样刊；可导入自己的期刊，或配置模型和出刊任务生成新刊。个人站历史期刊不随源码分发 |
| 查词与翻译 | 本篇 104 种词形有预写释义；选中短语或跨句文字可看预置译文 | 可安装扩展词库；配置模型后可针对选区实时解析语境、短语和句法 |
| 摘要练习 | 对照预写参考摘要自评，不提供个人评分 | 配置模型后可提交中英文摘要，获得评分、纠错、改写建议和修改记录 |
| 朗读 | 本文附英美两套录音；Windows 样刊可断网播放 | 可朗读自行导入的文章，使用设备语音或配置的语音服务 |
| 使用条件 | 打开网址或解压样刊包，无需密钥 | 运行前后端；实时 AI、扩展词库和自动出刊按需配置 |

![单篇样刊体验版的文章界面](docs/reader.png)

## 用样刊试一次

1. 点第一段的 **change**，看它在这里指哪项新规。标题和正文共收录 104 种不同词形，正文中的每个单词均有释义。
2. 在第二段拖选跨越句号的一段文字，查看两句完整译文。在触屏设备上也可以开启「连选短语」，依次点选起止词。
3. 点第二段左侧的喇叭，试听英音或美音，暂停后可从原处继续。读完末段，再对照文章结构分析里的参考摘要。

## Windows 离线样刊

在 ZIP 上点右键，选择 **全部解压**，再双击 **开始阅读.exe**。默认浏览器会打开样刊；阅读期间可最小化启动窗口，结束后关闭它。同一浏览器和个人资料可找回已读记录。发布页提供 ZIP 的 SHA-256 校验值。

<a id="source"></a>

## 从源码运行单篇样刊（仅前端）

安装 Node.js 22 和 npm。在项目根目录打开 Windows PowerShell 5.1，执行：

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run build -- --mode demo
npm.cmd run preview -- --host 127.0.0.1 --port 4173
```

打开 http://127.0.0.1:4173 。点选第一段的 **figure**，看它指哪一个数字；再切到「逐段对照」，比较第二段中的总数与比例。第三段练习分析定语从句，参考摘要在文章结构分析中。纯静态模式从同源 JSON 读取，阅读状态保存在当前浏览器。

<a id="full-workbench"></a>

## Windows 完整工作台（推荐）

1. 在版本附件下载 **KaoyanRead-Setup-x64.exe**，运行安装程序，然后从桌面打开 **KaoyanRead AI**。安装包内含前端、Python 和本地服务，适用于 Windows 10/11 x64。
2. 点 **开始阅读** 即可在浏览器打开原创样刊。点 **导入期刊 JSON** 可添加符合项目格式的期刊。阅读时保持启动窗口开启。
3. 按需下载基础词库。要使用实时精解和摘要批改，在启动窗口填入自己的 Gemini 密钥，点 **测试连接**，再点 **保存并重启工作台**。可勾选每天 06:30 自动出刊，届时电脑须开机且工作台正在运行。
4. 点 **打开数据目录** 可找到期刊、SQLite 数据库和本机配置。关闭工作台后可备份整个 `%LOCALAPPDATA%\KaoyanRead`；配置文件可能含个人密钥，请妥善保管。覆盖安装和常规卸载均保留此目录。

Windows 安装版运行本机 FastAPI，提供与源码本地部署相同的阅读、导入和 AI 接口。每位读者从自己的期刊库开始。个人站的历史文章、密钥和云端定时任务均由站主管理。要从手机或 iPad 访问自己的网站，请参阅 [云部署说明](CLOUD_DEPLOY.md)。

## 从源码部署完整工作台（本地 FastAPI）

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
