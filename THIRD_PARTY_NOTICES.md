# 素材及第三方说明

根目录 MIT 许可适用于 KaoyanRead AI 项目自有代码、本版新绘制的书本图标和原创样刊《What Should a Library Count?》。样刊含虚构情境、英文原文、中文译文、释义、语法讲解、表达和参考摘要。两个 editions 目录中的样刊为同一份内容。样刊词条没有附带实测真题频次；数值 0 表示没有随刊频次记录。

## 依赖与资源

- 前端通过 npm 安装 React（MIT）、Vite（MIT）、Tailwind CSS（MIT）、TypeScript（Apache-2.0）和 Lucide React（ISC，部分 Feather 图标沿用 MIT）。具体版本与依赖见 frontend/package-lock.json，适用声明随各包提供。Vite 构建产物附前端依赖许可汇总。字体使用 CSS 声明的系统字体。
- 后端通过 backend/requirements.txt 安装独立发行的依赖，许可与声明随相应 Python 包提供。
- 可选词典安装脚本从 [ECDICT 上游](https://github.com/skywind3000/ECDICT) 下载数据。发布包仅含读取和导入代码。自备 MDX、词频表和词库按其各自授权使用。
- 抓取器中的站点名称和 RSS 地址用于来源识别。运行者应逐项核实内容抓取、模型处理、翻译与再分发权限。第三方模型、音频和 API 受各自服务条款约束。

公开试读与 Windows 便携版共用的英音与美音 WAV 由 eSpeak NG 的英语合成音色离线生成，文本为本项目原创样刊。时间表根据合成器给出的词边界生成；个别连读虚词使用插值定位。
