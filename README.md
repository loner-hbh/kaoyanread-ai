# KaoyanRead AI · 考研英语精读工作台

从一篇文章练习三件事：读懂作者的论证，查清单词在句中的含义，用自己的话概括主旨。开源版自带原创双语样刊《图书馆该数什么？》，含三段对照、四个语境词条、一条写作表达和一份参考摘要。读样刊无需账号或模型密钥。

## Windows 用户：解压后双击阅读

本版提供 Windows x64 便携包 `KaoyanRead-Windows.zip`。下载维护者提供的 ZIP，右键选择“全部解压”，再双击 **开始阅读.exe**。浏览器会自动打开原创样刊。阅读期间保持启动窗口开启；关闭窗口即可退出。使用同一浏览器的同一份个人资料重开可保留已读记录。

阅读、译文和随刊查词无需安装环境。实时 AI 精解、批改需要另外运行已配置的服务。候选包由维护者提供；正式发行后可在本仓库 Releases 下载。

## 从源码试读：只用前端

安装 Node.js 22 和 npm。在项目根目录打开 Windows PowerShell 5.1，执行：

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run build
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
