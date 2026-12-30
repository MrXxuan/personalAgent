<img src="web/kitten.svg" width="108" align="right" alt="桌面伙伴小橘">

# 小橘 · 个人助理 v0.8

在一处读每日简报、追踪论文、查看岗位和管理常用应用。想把一项研究讲给别人听，可以从论文详情直接制作带字幕和旁白的短视频。

[快速开始](#快速开始)　·　[论文讲解](#从论文到视频)　·　[创作工坊](#创作工坊)　·　[自动测试](#自动测试)

## 从论文到视频

![在创作工坊预览讲解视频和文档摘录，图中使用虚构的观测记录](docs/film.png)

1. **选取论文。** 打开「论文追踪」的一篇论文，点「制作视频讲解」。在「创作工坊 → 论文讲解」也可以刷新最近收录的论文，选择单篇或最多三篇的合集。
2. **补充证据。** 论文列表提供摘要。桌面端选择单篇 arXiv 论文时，可点「从 arXiv 补充正文节选」。应用用论文编号请求对应的公开 HTML 页面，再从不同章节选取正文。获取失败会保留摘要。公式、表格、图像和附录可能缺失，请查阅原文。
3. **或导入自己的文件。** Mac 支持可复制文字的 PDF、TXT 和 Markdown。浏览器支持 UTF-8 的 TXT 和 Markdown。PDF 上限 128 MB，文本文件上限 16 MB。长文件从前 12 万字中跨段节选，预览和模型材料最多 12,000 字。可以手动换成要讲的章节。扫描件请先做文字识别。
4. **选择深度。** 默认「自适应」会去掉重复句，结合材料长度、方法、实验、数据和局限估算分镜数与时长。想快读可选「速览」，想拆开讲技术细节可选「深入讲解」。多篇合讲会按各篇信息量分配篇幅。
5. **写讲稿。** 默认先在本机摘取原句，不调用模型。生成中文解读时请核对预览和提供商，点「确认发送」。模型会接收所选文字、公开论文标题、讲解深度及建议镜头数。实际分镜可按证据增减。切换深度不会自动发送材料，已手动编辑的讲稿会保留到再次生成或摘句。
6. **逐镜核对。** 拖动进度条或点击序号跳转，检查数字、比较条件和材料编号。可以增删分镜，修改标题、图示词和旁白。更改讲稿会重新估时。系统在片尾停下，可以重播。
7. **保存。** Mac 可用系统中文或本机音色导出带配音的 H.264 MP4，分辨率为 960 × 540，帧率为 24 fps。画面预览无声，导出时按每段实际配音长度排时间，导出后保存讲稿可得到对应时间点。浏览器支持无声 WebM 或 MP4。为控制本机资源，每次最多 60 镜，每镜 80 字，成片最长 20 分钟。更长的内容可以按章节分次制作。

画面由本机代码绘制，含动态插图和字幕，无需开通云端视频服务。导入材料与分镜只在当前窗口中保留，关闭前请保存需要的内容。发送模型前先移除敏感信息，并确认有权分享相应材料。

## 快速开始

### Apple 芯片 Mac

安装 Xcode 命令行工具和 Go 1.23 或更高版本，在仓库根目录运行以下命令。构建会测试 Go 代码，并在 `release/` 下生成 macOS 应用和 Windows x64 程序。

```bash
bash scripts/build.sh
open "release/个人助理.app"
```

要启用可自定义时间的每日提醒，先将应用放到 `~/Applications/个人助理.app`，再运行 `bash scripts/register-daily.sh`。如果该目录已有同名版本，先退出并备份再替换。使用系统语音无需安装 Python 或下载模型。

### Windows x64

安装 Go 1.23 或更高版本，在仓库根目录用 PowerShell 运行以下命令。

```powershell
go build -trimpath -o PersonalAssistant-Windows-x64.exe .
.\PersonalAssistant-Windows-x64.exe
```

手机端通过电脑应用的「连接手机」打开局域网网页。仅在可信网络中开启，使用结束后关闭访问。

Mac 构建使用临时签名，未经过 Apple 公证。Windows 版为未签名的交叉编译程序，运行时需保留服务窗口。iPhone 和 Android 可用移动网页版，偏好和收藏保存在各自浏览器中。

## 按自己的兴趣阅读

在「偏好设置」中修改应用名称和称呼。新安装不会预填特定的论文方向、求职关键词或个人跟踪对象。

| 设置 | 会改变什么 |
| --- | --- |
| 兴趣与日报 | 选择每天汇总的栏目、优先话题和关键词。未勾选的栏目仍可单独浏览 |
| 论文方向 | 最多六个方向。可自定中文名称，检索词填英文词组或 arXiv 分类号。留空时浏览综合热门 |
| 求职偏好 | 按岗位或技能关键词、阶段和城市筛选。点技能条形图可查看具体职位 |
| 每日简报提醒 | 自选当地时间或暂停提醒。已过提醒时间或当天已经弹出过时，下一次在次日 |

首页先显示最多三条重点，展开查看详情、专题报告和来源。简报存档保留本机最近 90 期。点「更新本期」会更新当天记录。Mac 注册定时任务后可在登录状态下唤起应用，睡眠或离线可能导致延迟。Windows 和手机端需保持页面开启。

论文来自 [Hugging Face Daily Papers](https://huggingface.co/papers) 和 [arXiv](https://arxiv.org/)。自定义检索会把英文检索词或分类号发送给 arXiv。来源失效时请查看缓存时间或导入文件。

求职统计基于公开招聘样本，含腾讯招聘动态抽样和注明日期的历史样本。可选「仅动态采集」。技能提及率以筛选后的样本为分母，包含选修和加分条件，申请前请核对官网。Steam 热门榜与新发售分开显示。动漫栏目区分哔哩哔哩榜单与 Bangumi 新番日程，保留各平台的指标。

## 和小橘说话

点击小橘或爪印，输入「听简报」「挑一篇论文」「把论文做成讲解视频」「待办 整理笔记」或「打开 计算器」。在电脑上按 ⌘K 或 Ctrl K 搜索应用、文章和待办。应用库支持固定常用应用和添加 HTTPS 网站。

Mac 上可拖动桌面伙伴。⌘1 回到主窗口，⌘2 切换小橘，⌘3 打开语音设置，⌘4 打开对话，⌘Q 完全退出。点麦克风后才开始听写，先核对文字再发送。默认使用本机普通话识别，开启 Apple 联网识别后音频可能交给 Apple 处理。

## 创作工坊

![小橘摘星记和代码生成面板](docs/studio.png)

点侧栏「创作工坊」，或对小橘说「做一个能用方向键玩的采星星游戏」。内置两个可直接编辑的示例。创作功能不需要部署模型或下载权重。

| 模式 | 操作 | 输出 |
| --- | --- | --- |
| 小游戏 | 点画面或按空格开始，拖动飞船或用方向键接住 12 颗星 | 单文件 HTML，可离线打开，也可单独保存 JS |
| 短动画 | 从《极光之湖》开始，或填写镜头描述，选择 1 到 30 秒 | Mac 导出无声 H.264 MP4，960 × 540、24 fps。浏览器按支持情况录制 WebM 或 MP4，也可保存为 HTML |
| 论文讲解 | 选择论文摘要、导入文档或粘贴文字，核对分镜 | 讲稿、字幕视频，Mac 可加入旁白 |
| 云端视频 | 电脑端选服务商、填密钥、写描述，核对后再次确认 | 6 秒或 10 秒文生视频，从任务列表打开服务商成片链接 |

### 代码创作

「模型设置」中的 Codex 或 Chat Completions 兼容接口可生成 JavaScript。先描述玩法或运动，再点「生成代码」。开启「修改当前代码」会同时发送当前源码。编辑后按 ⌘/Ctrl + Enter 预览，返回箭头可切换至上一个版本。两类草稿分别保存在当前设备。请勿在描述或代码中放入密钥。

绘制入口是 `function frame(ctx, t, dt, input, state)`。坐标范围为 960 × 540，时间单位为秒。`input` 提供 x、y、down、pressed、keys，`state` 保留跨帧数据。[可用绘制方法](studio.go)包含路径、渐变、文字和变换。应用在隔离的 iframe 和 Worker 中运行代码，主界面只回放允许的画布指令，单帧最多 10,000 条，执行超时后停止。导出页面同样使用 Worker。请在分享前检查代码并试玩。

### 云端视频

在「创作工坊 → 云端视频」填写对应中国区服务的 API Key。Mac 点「保存密钥」后存入系统钥匙串，Windows 可在当前窗口暂存。两个服务各用自己的密钥，与聊天模型分开。

- [火山方舟 Seedance](https://docs.volcengine.com/docs/ark/video-generation-tutorial?lang=zh) 默认使用 `doubao-seedance-2-6-261215`，可填已开通、支持 720p 和所选时长的模型 ID 或 `ep-` 接入点。
- [MiniMax 海螺](https://platform.minimax.cn/docs/api-reference/video-generation-t2v) 支持 MiniMax-Hailuo-2.3 和 MiniMax-Hailuo-02，使用 768P。

确认后才会向所选服务提交描述和视频参数。费用、额度和模型权限以各自平台为准。任务 ID 和简短标题留在当前设备，临时成片链接只保留在内存。页面会每隔 15 秒查询当前任务，最长 20 分钟。离开页面会暂停查询，已经提交的任务仍可在云端运行。重新进入后点「查询」或用任务 ID 找回进度。若提交超时，先看服务商控制台，避免重复扣费。请在链接过期前保存成片。

## 可选的本地语音模型

**本仓库不包含模型权重。** Apple 芯片 Mac 可选用 `mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit`。请保留整个模型目录，包括 `speech_tokenizer/`。原始非 MLX 版本的文件不能直接替换此版本。

[魔搭 ModelScope 下载](https://www.modelscope.cn/models/mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit)　·　[Hugging Face 下载](https://huggingface.co/mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit/tree/main)　·　[文件清单和 SHA-256](scripts/qwen-manifest.json)

在支持 MLX 的 Mac 上备好 Python 3.12 和 uv，再执行安装脚本。脚本从清华 PyPI 镜像安装独立环境，从魔搭直连下载并校验约 2.31 GB 的模型文件。已通过校验的文件会跳过。如果选择手动下载，请先将文件按清单目录结构放到 `~/Library/Application Support/个人助理/Qwen3-TTS-1.7B/model/`，再运行脚本安装依赖。

```bash
bash scripts/install-qwen.sh
```

重新打开应用，按 ⌘3 进入「伙伴与语音」试听。安装脚本不会更改 macOS 全局语音。

- 按 ⌘3 进入「伙伴与语音」。默认用「十三」读小橘的对话，用「苏瑶」读每日简报、论文和资讯。可分别试听、选择音色并保存。也可以把「朗读引擎」改回「系统语音」。原有系统声音选项会保留。
- 按 ⌘4 打开小橘，点回复旁的扬声器或「听简报」。选择本机音色朗读、试听或导出配音时才会启动模型，打开应用、查资料和文字聊天不会启动。第一次使用可能需要等待系统初始化。生成期间可停止，播放时可暂停、继续和停止。
- 播放结束后，连续 60 秒不用会关闭语音推理进程。若在生成长文途中按停止，会直接中断计算。暂停超过 60 秒时，尚未生成完的朗读可能需要重新点播。按「释放内存」或「停止并释放」可以立即关闭进程。磁盘中的模型保留，下次使用无需重新下载。
- 朗读由本机 GPU 执行。模型使用离线模式，文字和音频经应用内进程管道传输，导出时将配音写入视频，不需要语音 API 密钥。资讯更新、AI 速读、主动问模型和可选的 Apple 联网听写各自遵循其网络设置。
- 模型及语音环境位于 `~/Library/Application Support/个人助理/Qwen3-TTS-1.7B/`。测试环境中实际磁盘占用约 2.84 GB，含模型文件 2.31 GB 及独立 Python 环境。一次合成测试的 MLX 峰值约为 3.37 GB，实际占用会随内容改变。
- 缺少该模型的 Mac 会沿用系统语音。Windows 及手机网页版仍使用浏览器朗读。

## 模型和隐私

侧栏「模型设置」提供本机 Codex、DeepSeek、OpenAI 和其他 Chat Completions 兼容服务。默认通过 [Codex CLI](https://developers.openai.com/codex/noninteractive/) 复用已有登录，模型名留空时从本地 Codex 配置读取。以临时目录、只读模式运行，关闭命令行工具、应用、钩子及网页搜索。请先在本机完成 Codex 登录，或在模型设置中选择其他服务。

如使用 [DeepSeek](https://api-docs.deepseek.com/zh-cn/)，选择 DeepSeek 后输入自己的 API Key，默认模型为 `deepseek-flash`，先测试，再保存。其他兼容服务输入基础地址和模型 ID，客户端会追加 `/chat/completions`。本机服务可用 `http://localhost`。Mac 把用户输入的密钥按服务保存至系统钥匙串，Windows 只在本次页面会话中保留。换服务前可以先移除已保存的密钥。

抓取公开内容、标签统计和个人排序由本地程序处理。开启每日 AI 速读或主动调用解读时，应用会将选中的公开摘要、标题和岗位统计交给对应模型，可能产生模型用量。识别到本机 Codex 且当前提供商为 Codex 时，普通对话默认使用 Codex。可在「模型设置」关闭「普通对话自动交给模型」。普通模型对话或点「问模型」时，本次问题与当天公开简报会一起交给所选服务。记录待办、打开应用等本地指令用回车或上箭头发送即可。问题里请勿包含密钥和私人信息。应用不会自动附上个人待办、昵称和应用列表。可在模型设置里关闭每日自动速读。手机访问不提供模型或密钥管理。

## 数据与连接

电脑端默认只监听 `127.0.0.1:17628`。手动开启手机访问后，会在选中的私有局域网地址的 `17629` 端口提供页面和公开订阅数据。手机访问使用未加密 HTTP 和随机临时链接，请勿转发或在公共网络中使用。退出应用后服务停止。桌面连接口令只用于本次启动，请勿分享控制台地址。

应用读取公开 RSS 和对应媒体的封面图片。偏好、关键词、收藏、添加的网站和待办使用浏览器或 WebKit 本地存储，清除站点数据会丢失记录。本版没有单独的应用账号或跨设备云同步。Mac 的本机用户名用作默认称呼，可以更改。

## 资讯来源

| 类型 | 订阅 |
| --- | --- |
| 数码、科技与效率 | [量子位](https://www.qbitai.com/feed)、[IT之家](https://www.ithome.com/rss/)、[爱范儿](https://www.ifanr.com/feed)、[少数派](https://sspai.com/feed) |
| 综合新闻、国际、财经 | [中新网即时](https://www.chinanews.com.cn/rss/scroll-news.xml)、[国际](https://www.chinanews.com.cn/rss/world.xml)、[财经](https://www.chinanews.com.cn/rss/finance.xml) |
| AI 和科研原文（英文） | [OpenAI](https://openai.com/news/rss.xml)、[Ars Technica](https://feeds.arstechnica.com/arstechnica/science)、[ScienceDaily](https://www.sciencedaily.com/rss/top/science.xml) |

来源与题材是两个维度，例如中文科技媒体中的 AI 新闻也会出现在「人工智能」。订阅更新频率由媒体决定。新闻、图片和摘要归各自发布者所有。

## 开源参考与实现

| GitHub 项目 | 借鉴的设计思路 |
| --- | --- |
| [Glance](https://github.com/glanceapp/glance) | 在同一屏组织不同来源的资讯和常用工具 |
| [FreshRSS](https://github.com/FreshRSS/FreshRSS) | 订阅源管理、分类阅读和本地阅读状态 |
| [Floe](https://github.com/thaw-app/Floe) 和 [Ulauncher](https://github.com/Ulauncher/Ulauncher) | 快速搜索、固定应用与键盘启动 |

上述项目作为交互设计参考。本项目的前后端独立编写。线条图标使用 [Lucide](https://github.com/lucide-icons/lucide)，许可保存在 `web/LUCIDE-LICENSE.txt`。首页海岸插图为本项目生成。小橘和四个栏目图标使用本项目原创 SVG 插画。

## 自动测试

运行 `bash scripts/check.sh` 检查 Go 和 JavaScript。在 Mac 上还会验证日报调度、PDF 与文本导入、旁白合成和音轨解码，在隔离的 WebKit 测试中渲染两种示例、导出并读回 1 秒 MP4，构建 Apple 芯片 Mac 和 Windows x64 程序。日常测试不需要密钥，不调用付费视频生成。

分镜规划测试需要 Node.js 22。浏览器测试需要 Node.js、Playwright 和 Chromium Headless Shell。安装后将 `HEADLESS_SHELL` 设为它的可执行文件路径。

```bash
npm install --no-save --no-package-lock --ignore-scripts playwright@1.56.1
npx playwright install chromium --only-shell
node scripts/test-ui.cjs
node scripts/test-studio.cjs
```

[自动检查流程](.github/workflows/test.yml)覆盖主分支更新与拉取请求。测试包括简报时间和去重、代码隔离、独立小游戏、视频导出与解码、云端任务确认和密钥存储边界。可选的真实 Codex 验证需单独运行 `TEST_STUDIO=1 go test -count=1 -run TestStudioCodex .`，会消耗已登录账户的用量。

## 继续开发

- `web/interests.js` 管理兴趣与检索设置，`web/brief.js` 和 `web/issues.js` 按当前资料组织简报和专题。`live.go` 负责缓存和并发采集。
- `article.go` 提取公开网页正文，`web/film-plan.js` 估算各篇材料需要的分镜数和时长，`web/film.js` 负责选材、确认和分镜，`web/film-player.js` 绘制画面。`film.go` 定义模型材料边界和输出要求。Mac 的文件读取、配音和导出分别在 `mac/PaperImport.swift`、`mac/Narration.swift` 和 `mac/StudioExport.swift`。
- `web/studio.js` 管理代码创作和导出，`studio.go` 描述绘图接口。`web/cloud-video.js` 与 `cloud_video.go` 负责可选的云端视频任务。
- `mac/main.swift` 管理窗口和系统桥接，`mac/DailySchedule.swift` 管理提醒。`main.go` 提供嵌入式网页、Windows 启动程序和可关闭的手机服务。
- 更改代码时可运行 `OUT_DIR=.work/build bash scripts/build.sh` 在独立目录构建。项目采用 [MIT 许可](LICENSE)。
