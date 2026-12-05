# 可选自托管

开源仓的常规 Actions 只做检查。阅读样刊只需静态文件；按 README 构建后，将 frontend/dist 发布到自己选择的站点根路径。静态资源可独立工作，实时 AI 需要另行配置服务端。

## Cloudflare Pages

如需 Pages Functions，在自己的 Cloudflare 账号建立 Pages 项目。在 GitHub 新建名为 pages 的 Environment，设置变量 CLOUDFLARE_ACCOUNT_ID 和 CLOUDFLARE_PROJECT_NAME、密钥 CLOUDFLARE_API_TOKEN（仅授予目标账号所需 Pages 部署权限）。在默认分支手动运行 Deploy reviewed edition。工作流使用默认构建模式，部署该分支的静态内容与 frontend/functions。README 的 --mode demo 用于纯静态样刊体验；如需实时 AI，请用默认构建并配置自己的服务端。请在启用实时服务前在自己的 Pages 环境配置服务端密钥及 ACCESS_PASSCODE。

## 可选出刊

在本地 backend 目录运行 `.\.venv\Scripts\python.exe -m app.cli run-daily --date YYYY-MM-DD` 可使用已配置的模型生成刊物。本地调度默认关闭。GitHub 的 Generate edition artifact 工作流只接受手动调用，需要配置自己的 GEMINI_API_KEY；生成结果作为短期 artifact 供审阅。准备再发行时，核实每篇内容和词典数据的授权，审阅后手动将相应 JSON 和索引同步到两个 editions 目录，再决定是否部署。
