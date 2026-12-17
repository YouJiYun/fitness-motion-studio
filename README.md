# 衡动 · Motion Atlas Studio

把一段训练录像变成可以逐次回看的动作记录：在同一时间轴上对照原片、骨架、关节角与杠铃轨迹，点一下提醒就回到对应画面。支持**徒手深蹲、传统硬拉和地面杠铃高翻**，适用于固定机位、单人入镜的录像。姿态推理在浏览器内完成，不需要云端识别账号。

![动作复盘台总览：原片、采样骨架、时间轴与复核面板](docs/images/studio-overview.png)

图 1 · 动作复盘台。视频叠加、同步曲线和导出的复盘视频使用同一组关节颜色：髋为橙色、膝为绿色、踝为青色。每处读数同时标明关节名称；`≈` 表示估计值。原片：[DVIDS《Barbell Deadlift》](https://www.dvidshub.net/video/548431/barbell-deadlift)，Capt. Matthew Holfinger / USMC。分析叠加由本项目生成，不代表官方背书。

## 开始使用

需要 **Node.js 22.18+ 或 24 LTS、npm、curl、tar**，以及支持视频帧时间戳的新版浏览器（建议桌面 Chrome 或 Edge）。安装本机 **FFmpeg** 可启用兼容转码与带原声的标准 MP4 导出；它与随应用准备的浏览器版 FFmpeg/WASM 不同。

```shell
npm ci
npm run dev
```

打开 <http://127.0.0.1:5187/>，按 Ctrl+C 停止。首次安装、启动需要联网：npm 安装锁定依赖，启动前准备 Google 与 OpenMMLab 的模型及 WASM；就绪后由本站提供，不向模型提供方提交视频。下载中断可运行 `npm run assets` 再启动。

1. **导入**：从「训练素材库」选择或拖入一段不超过 3 分钟的录像，优先使用 H.264 MP4。如不希望保存，请在导入前勾选「仅本次（不入库）」。
2. **分析**：选择动作与侧面或正面机位，点击「开始分析」。建议固定相机、接近髋高，保留从头到脚及杠片的完整画面。侧拍才能复核屈伸角；高翻宜用高帧率原片。
3. **复核**：从曲线标记进入原片，切换慢放或步进采样帧；在「逐次数据」修正重复边界。先确认动作和阶段，再比较数值。没有足够证据时指标留空。
4. **保存**：顶栏「导出复盘视频」生成横版或竖版成品；「逐次数据」可单独归档评估报告。两者在「成品与归档」分开管理。

开发验证：`npm test`；生产构建：`npm run build`。构建后可用 `npx vite preview --host 127.0.0.1 --port 5187 --strictPort` 本机预览。直接静态托管 `dist` 不含本机媒体服务；不要双击 HTML，也不要把本机服务暴露到公网。

## 工作台特性

- **同屏回放**：原片的二维骨架和可旋转三维骨架共用时间轴。可跳到最近有骨架的时刻；可选的 133 点精细二维模式用于局部查看手、足等部位，不替换快速模式的三维结果。
- **背侧参考链与遮挡**：五个节点连接髋至颈肩，髋角画在尾段与股骨之间。杠片挡住足踝时，程序以个人骨长、可信鞋位和相邻帧约束补全；几何证据不足就留空。虚线或 `≈` 区分估计和直接观测。
- **逐次复核**：看髋、膝、踝、肩、肘的同帧读数，按重复比较节奏、深度和自选目标；高翻的自动候选必须回到画面人工确认。
- **杠轨与标记**：侧面观察移动杠片端面，正面可尝试定位杆的投影中点。自动定位不可靠时，可暂停点选可见位置再追踪；缺口不是测量值。
- **复用与导出**：可恢复原片和已保存的姿态、分段与人工标记，无需为导出重新识别。支持 1280 × 720 横版和 720 × 1280 竖版，叠加骨架、杠轨、曲线与提醒；实际格式和音轨以完成提示为准。

![二维与三维同屏：在同一时刻核对原片投影与模型骨架](docs/images/split-2d-3d.png)

图 2 · 同一采样时刻的原片与模型估计。原片：[DVIDS《Barbell Deadlift》](https://www.dvidshub.net/video/548431/barbell-deadlift)，Capt. Matthew Holfinger / USMC；骨架不是原发布方的标注。

![导出视频中的一帧：可在工作台之外查看原片与分析叠加层](docs/images/exported-video-frame.png)

图 3 · 合成视频截帧。原片：[DVIDS《Barbell Deadlift》](https://www.dvidshub.net/video/548431/barbell-deadlift)，Capt. Matthew Holfinger / USMC；画幅与分析图层来自本工具。

![成品与归档：合成视频与结构化评估报告分开管理](docs/images/archive-library.png)

图 4 · 同一素材的成品库。原片：[DVIDS《Barbell Deadlift》](https://www.dvidshub.net/video/548431/barbell-deadlift)，Capt. Matthew Holfinger / USMC；此界面是本项目的归档示例。

## 从录像到复盘

```mermaid
flowchart TD
    A[选择本地录像与拍摄视角] --> B[验证首帧或生成兼容副本]
    B --> C[按媒体时间戳采样]
    C --> D[MediaPipe 姿态与可见度]
    D --> E[背侧分割与遮挡运动学重建]
    E --> F[内夹角测量与分阶段提醒]
    E --> G[同步显示原片与模型三维]
    C --> H[杠片追踪与可选精细二维]
    F --> I[峰值定位与 0.25 倍速复核]
    G --> I
    H --> I
    I --> J[归档报告或导出 JSON]
    I --> K[绘制颜色与透明度双图层]
    K --> L[FFmpeg 顺序合成有声 MP4]
```

## 角度与复核速查

三点记法的**中点是角的顶点**。角度先还原到原片像素再算；下表的侧面关节角都是 0–180° 的二维内夹角，不是以直立为零的屈曲角。

| 读数 / 场景 | 如何读 | 回到原片核对什么 |
|---|---|---|
| 侧面髋与膝 | 髋：躯干参考链邻髋节点–髋–膝；中立直线时等同肩–髋–膝。膝：髋–膝–踝，伸直约 180°。 | 侧别、髋点和躯干参考链是否可信；不要把体表线看成椎骨。 |
| 侧面踝、肩、肘 | 踝：膝–踝–前脚尖；肩：髋–肩–肘；肘：肩–肘–腕。 | 脚跟和前脚尖是否可分辨，手臂是否被躯干或杠片遮住。 |
| 躯干倾角与深蹲深度 | 肩髋连线相对向上垂线的无符号夹角；髋相对膝的垂直落差以投影股长归一，正值表示髋中心低于膝中心。 | 机位是否水平、底部时刻是否正确；不是比赛判深或腰椎角。 |
| 正面膝部投影 | 看膝距与踝距之比，以及双侧膝踝水平偏移的差异；不输出侧面屈伸角。 | 双脚是否同平面、镜头是否倾斜。投影差异不等于膝内外翻。 |
| 背侧等效弧度 | 在人体分割掩码内检查九个截面，逐截面扣除直立基线，再从净弓高换算等效两线折转角。 | 直立锁定不报弓背；遮挡或缺少可靠基线时留空。它不是椎骨屈曲角。 |
| 深蹲三关节同步差 | 在完整下降段，将髋、膝、踝按各自角度变化幅度换算为进度；看同帧最大进度差（百分点）。 | 幅度过小或采样不连续时不比较，不能据此判断发力。 |
| 分段、节奏与提醒 | 深蹲看下降与起立；硬拉看身体伸展与回落；高翻区分伸展、承接观察点和站起。 | 自动候选不证明离地或接杠；`≈`、虚线或空心点提示估计，无提示也不代表合格。 |

[架构与方法说明](docs/architecture-and-methodology.md)给出采样与拒测条件、补全和精细推理的区别、提醒规则示例、目标评分分母，以及编码、缓存和导出的实际路线。

## 隐私与使用边界

- **本地不等于不留存。** 普通模式把原片、兼容副本和完整复盘存入当前站点的 IndexedDB；手动归档的报告摘要（含文件名）保存在 localStorage。仅本次模式不入库，临时成品必须在关闭前另存。导出文件不是匿名数据：画面、声音和文件名都可能识别个人。
- **磁盘与浏览器分开管理。** 本机服务默认把成品放在项目的 `exports` 目录；纯静态模式可保存在浏览器内。删除成品不删除原片；清理站点数据不删除已导出的磁盘文件。本机下载地址不是公开分享链接。只导入和传播有权使用的录像。
- **这是复核工具，不是诊断。** 三维是单目模型估计，二维轨迹没有物理标定；不输出损伤概率、肌肉发力、真实杠速或功率。不要单凭一个角度、颜色或分数判断动作安全。视角、遮挡、宽松衣物及不同身体比例都可能影响读数。

## 公开素材与出处

四张图均使用同一部 [Barbell Deadlift](https://www.dvidshub.net/video/548431/barbell-deadlift)。另有用于复核的公开视频 [Body Weight Squat](https://www.dvidshub.net/video/548443/body-weight-squat) 与 [Power Clean](https://www.dvidshub.net/video/692525/power-clean)，不是这四张图的来源。三部作品均署名 **Capt. Matthew Holfinger，U.S. Marine Corps Training and Education Command**，经 DVIDS 发布。工作台界面、骨架、曲线和文字叠加由本项目生成，不是原发布方的分析。

上述作品页标注为 **PUBLIC DOMAIN**，使用仍须遵守 [DVIDS 版权、商标与隐私／肖像条款](https://www.dvidshub.net/about/copyright)；不意味着权利人放弃肖像、商标或第三方权利，也不代表任何机构为本工具背书。

> The appearance of U.S. Department of War (DoW) visual information does not imply or constitute DoW endorsement.

姿态模型：[MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker/web_js)、[OpenMMLab RTMPose / RTMW](https://github.com/open-mmlab/mmpose/tree/main/projects/rtmpose)。运行时：[ONNX Runtime Web](https://onnxruntime.ai/docs/get-started/with-javascript/web.html)、[FFmpeg](https://ffmpeg.org/)、[ffmpeg.wasm](https://ffmpegwasm.netlify.app/)。第三方代码、模型与媒体各自适用其上游条款。

力量训练与运动学背景：NSCA《Essentials of Strength Training and Conditioning》、[Myer 等：Back Squat Assessment](https://pmc.ncbi.nlm.nih.gov/articles/PMC4262933/)、[Escamilla 等：传统与相扑硬拉三维分析](https://pubmed.ncbi.nlm.nih.gov/?term=Escamilla+2000+sumo+conventional+deadlifts)、[Catalyst Athletics：Power Clean](https://www.catalystathletics.com/exercise/67/Power-Clean/)。[Sports2D](https://github.com/davidpagnon/Sports2D) 是可对照阅读的二维视频运动学项目，不是本工具的推理依赖。这些资料不构成本项目提醒阈值的验证。
