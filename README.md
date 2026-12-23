<div align="center">

<img src="public/brand/logo-header.webp" width="64" alt="SUVA" />

# OpenGemCutting

<a href="https://www.youtube.com/watch?v=ZoIJ1JPzLFc"><img src="https://i.ytimg.com/vi/ZoIJ1JPzLFc/hqdefault.jpg" width="640" alt="观看 OpenGemCutting 产品介绍视频 / Watch the OpenGemCutting introduction on YouTube" /></a>

**[▶ 观看产品介绍 / Watch the introduction](https://www.youtube.com/watch?v=ZoIJ1JPzLFc)**

**官方团队：SUVA / 地质大学博士说AI / 苏哇科技**

[技术支持与测试群](https://yuyou-dev.github.io/OpenGemCutting/#support) · [报告问题](https://github.com/yuyou-dev/OpenGemCutting/issues/new?template=bug_report.yml) · [交流想法](https://github.com/yuyou-dev/OpenGemCutting/discussions) · [源码与使用许可](docs/legal/LICENSING.md)

<sub>遇到问题或有设计想法，欢迎反馈。软件内各页顶部的“技术支持”提供团队介绍、测试群与诊断信息；扫码加入文末的余博士开源技术群。无需离开当前设计，反馈由你选择提交。</sub>

### 从一句想法，到一颗可编辑的宝石。

**多分度参数化琢型工作台 · 对话创作 · 浏览器本地运行**

A source-available gemstone faceting workbench. Design through conversation, refine every cut.

> **v2.1.1 许可迁移 / Licensing transition:** 新原创内容限个人非商业自用，禁止商用与二次分发；包括接单设计及商业生产。旧版 MIT 授权和第三方许可继续有效，公共 GitHub 的站内 fork 权利保留。New original material first released under the new license is for personal non-commercial use only, without redistribution. Earlier MIT grants and third-party licenses remain valid. See [许可范围 / Licensing scope](docs/legal/LICENSING.md).

[![Version](https://img.shields.io/badge/version-2.3.0-ed225d?style=flat-square)](CHANGELOG.md)
[![License](https://img.shields.io/badge/license-Personal%20Noncommercial-222222?style=flat-square)](LICENSE)
[![Browser](https://img.shields.io/badge/browser-local_first-38755d?style=flat-square)](#start)

**[立即体验 ↗](https://yuyou-dev.github.io/OpenGemCutting/)**　·　**[用 Codex 创作](#install)**　·　[中文手册](public/manual/facet-96-operation-manual.pdf) · [English manual](public/manual/facet-96-operation-manual-en.pdf)　·　[参与贡献](.github/CONTRIBUTING.md)

<br>

<img src="docs/manual/screenshots/highlight-workspace.jpg" width="100%" alt="OpenGemCutting：真实宝石模型、参数化切割序列与同步正交视图" />

<sub>真实工作台 · 参数、工序和三维模型始终对应同一份设计</sub>

</div>

<br>

## 让每一次修改，都看得见

说出轮廓、比例和刻面节奏，让 Codex 构建真实模型；看过方案，再决定采用。也可以随时回到工作台亲手调整参数，沿着同一份设计继续创作。

| **用对话构思** | **用几何判断** | **把设计留下** |
| :--- | :--- | :--- |
| 从文字、草图或预设开始 | 三维与顶、底、侧视对照 | JSON 保留完整参数化工序 |
| 比较方案，继续提出修改 | 多分度（默认 96 齿）、重复、镜像与 Meet | PDF 切割报告便于沟通 |
| 预览后采用，也能撤销 | 光学仿真观察材质与亮暗 | 格式中心与 GemCAD、Gem Cut Studio 互通 |

**[琢型图库 · Cut gallery →](https://yuyou-dev.github.io/OpenGemCutting/cuts/)** 浏览 594 款公有领域琢型，成品与线框对照，选定后直接在工作台打开。Browse 594 public-domain cuts, each finished stone beside its facet lines, and open any of them in the workbench.

<table>
<tr>
<td width="50%"><img src="docs/manual/screenshots/round-optics.jpg" alt="真实光学仿真视图" /></td>
<td width="50%"><img src="docs/manual/screenshots/assistant-stepping.jpg" alt="切割助手展示当前工序与下一刀" /></td>
</tr>
<tr>
<td><b>看清造型与光线</b><br>在相同观察条件下比较材质、冠亭比例和亮暗。</td>
<td><b>理解每一道工序</b><br>逐刀或逐组回放；暂停、观察，再回到编辑。</td>
</tr>
</table>

## 2.3.0 · 2026-12-23

新增[琢型图库](https://yuyou-dev.github.io/OpenGemCutting/cuts/)：594 款公有领域琢型，成品与线框对照，选定后在工作台新建为独立项目。修复个别刻面缺角；预设库撤下 13 款带版权声明的图纸，现为 239 款；更新依赖安全补丁。PDF 手册仍适用于 2.2.0。

Adds a [cut gallery](https://yuyou-dev.github.io/OpenGemCutting/cuts/) of 594 public-domain cuts, each finished stone beside its facet lines and ready to open as a new project. Fixes missing facet corners, withdraws 13 presets whose drawings reserve rights (239 remain) and updates dependency security patches. The PDF manuals still describe 2.2.0.

## 2.2.0 · 2026-10-22

新增尺寸／重量换算、可命名材质、加工几何参考图与中英文加工 PDF。试算可往返保留，采用尺寸可撤销，切割助手提供只读入口；不含设备平台升降适配。中英文手册更新为 40 页。

Adds finished-size and weight calculations, named materials, geometric machining references and bilingual PDF export. Calculator trials survive panel switching; adopting a size is undoable. Machine platform adaptation is outside this release. Both manuals now have 40 pages.

## 2.1.0 · 2026-10-08

新增复合刀具与统一切割操作区；凹切先预览、确认后入序列；快捷光学默认台面并在松手后渲染；助手先平切再逐层凹切；图案实验默认关闭磨砂细边。MCP 补齐 18 把圈层／花式刀具的创建和参数编辑。中英文操作手册与依赖安全补丁同步更新。

Released as v2.1.0. This update adds composite tools and unified cut controls, explicit concave-cut confirmation, a release-to-render optical preview, planar-then-concave playback, and opt-in frosted borders in the pattern lab. Bilingual manuals and dependency security patches are included. See [changes](CHANGELOG.md) and [validation](docs/validation.md).

<details>
<summary><b>2.0 更新 · What's new in 2.0</b>（v2.0.0，汇总 1.0 以来的全部新增）</summary>

- **起点贴近设备**：新建时先选切磨分度盘（32–360 齿共 11 种），绿灯／红灯显示能否整齿加工；默认起点可选圆柱并指定腰棱数，或直接从正方形开始。
- **整组刻面一次生成**：环切把 L 边母形的每条边换成一组扇形面；弧切把边鼓成圆弧、各面深度按弧线联动；构成器的顶视示意在切下去之前画出外形。
- **凹切与磨砂**：球形、圆弧槽、V 形尖槽、细槽与三角柱尖槽，可重复、旋转、启停；磨砂面在切割助手、光学仿真与 PDF 中都有对应表达。
- **两个实验室**：图案实验室试做表面图案，冠亭预设实验室用阶梯、错层等配方生成冠亭变体，检查后带回为新项目。
- **格式中心**：读写 GemCAD（.asc，.gem 只读）与 Gem Cut Studio（.gcs），转换前逐项说明保留、简化或丢失的信息，导出后读回核对。
- **检查与交付**：交点检查列出值得复核的会合；已知比例显示毫米尺寸，PDF 标注单位；WebGPU 光学（不可用时回退 WebGL2）。
- **中英双语**：界面、帮助、PDF 报告与 38 页图解手册均有中文和英文版。
- **编辑器与实验室数据一致**：能在编辑器打开的设计都能带入实验室；整体升降、比例、旋转或换分度盘后，磨砂、组件分组与实验记录跟着切面走，各处数到同样的有效面。

Multi-index wheels and square or chosen-count starts; ring and arc cuts with a live top-view sketch; concave tools and frosted finishes; pattern and crown/pavilion labs; a GemCAD / Gem Cut Studio format center; meetpoint inspection, millimetre sizes and WebGPU optics; a fully bilingual interface, reports and manual. Details: [CHANGELOG](CHANGELOG.md).

</details>

<sub>展示琢型：PC 01.338 Eight Main Highlight，Long, R H &amp; Steele, N W；来源 Facet Design v5 (1984) pC12。可在预设库按名称载入。[来源与许可](docs/legal/THIRD_PARTY_NOTICES.md)。</sub>

<a id="start"></a>

## 选择你的开始方式

| | **浏览器单机版** | **Codex 对话版** |
| :--- | :--- | :--- |
| 适合 | 立即体验，亲手调整切型 | 描述目标，让 AI 构建与修改 |
| 准备 | 打开网页即可 | 已安装并登录 Codex |
| 能力 | 参数编辑、预设、仿真、保存与导出 | 全部手动能力，加上对话设计 |
| 入口 | **[打开 Live Demo →](https://yuyou-dev.github.io/OpenGemCutting/)** | **[复制安装提示词 ↓](#install)** |

单机版不需要 Codex、MCP、账号或 API Key。两种方式共用设计内核，AI 是可选的创作入口。

## 用熟悉的语言设计 · Chinese / English

顶栏提供 **跟随系统 / 简体中文 / English**。切换后继续同一份设计，参数、名称与撤销记录保持连续；界面、帮助和 PDF 工艺报告随之切换。语言偏好保存在当前浏览器和站点。

Choose your language in the top bar. Continue the same design with unchanged geometry, names and undo history. Interface text, help and PDF reports follow your selection. Both languages work in the standalone browser edition.

专业人士可核对 [中英术语审阅表](docs/i18n/README.md)，其中包含语境、参考来源和意见栏。译稿尚待专业审核，欢迎提交带语境的修订。

<a id="install"></a>

## 复制一句话，准备对话工作台

在可以正常对话的 Codex 中粘贴：

```text
请按照 https://github.com/yuyou-dev/OpenGemCutting/blob/main/INSTALL.md 安装完整 OpenGemCutting，配置运行环境、设计插件、MCP 和 skill，在 Codex 内置浏览器中打开工作台并确认连接。完成后告诉我如何直接开始琢型创作。
```

Codex 会检查依赖、配置设计组件，并核实对话对应的网页与项目。macOS 已实测；Windows 提供安装入口，实机支持进度见 [支持与验收](docs/validation.md)。首次加载工具时，客户端可能提示刷新或新开任务。

<details>
<summary><b>已经装好了？复制升级提示词</b></summary>

```text
请按照 https://github.com/yuyou-dev/OpenGemCutting/blob/main/UPGRADE.md 升级我的 OpenGemCutting 和对话设计组件，先保存并导出重要设计，保留本地修改，完成后重新连接内置浏览器，让我继续创作。
```

安装、升级和卸载各有一个维护入口：[INSTALL](INSTALL.md) · [UPGRADE](UPGRADE.md) · [UNINSTALL](https://github.com/yuyou-dev/OpenGemCutting/blob/main/UNINSTALL.md)。

</details>

<a id="create"></a>

## 你的第一颗宝石

在安装好的项目中，新开 Codex 任务并发送“打开工作台，开始对话设计”。随后像和设计伙伴讨论一样提出要求：

**01 · 建立起点**

> 帮我做一颗圆形、八向对称、台面清楚的基础琢型。可以从预设开始，先给我看真实模型。

**02 · 比较修改**

> 冠部再低一点，保留整体轮廓。给我看修改前后的差异，等我选择。

**03 · 留下方案**

> 采用这个方案。请保存，并给我一份以后能继续修改的设计文件。

也可以上传有权使用的草图，说明最在意的两三处特征。复杂参考需要多轮核对；模型预览、工序和导出文件才是判断结果的依据。

[五个对话体验任务](docs/mcp/designer-acceptance.md)　·　[手动练习与示例文件](docs/manual/README.md)　·　[完整操作手册 PDF](public/manual/facet-96-operation-manual.pdf)

<a id="source"></a>

## 给开发者和自部署团队

使用 Node.js 20.19+（20.x）或 22.12+：

```bash
git clone https://github.com/yuyou-dev/OpenGemCutting.git
cd OpenGemCutting
npm ci
npm run dev
```

打开终端打印的本机地址。`npm run build` 生成独立前端 `dist/client/`；GitHub Pages 使用 `npm run build:pages`。Linux 可按此源码路径运行。

需要对话能力时，执行 `node setup/cli.mjs install`。仓库包含完整设计 skill、MCP、安装模块和设计插件；Codex 应用、模型服务及账号另行准备。其他 MCP 客户端也可启动 `mcp/server.mjs`，浏览器接入方式见 [接口文档](docs/mcp/README.md)。

```text
src/domain + src/application  →  同一套几何与设计规则
              ↑                         ↑
        浏览器手动编辑             可选本地 MCP
```

```bash
npm run check          # 文档、领域、安装、插件与静态构建
npm ci --prefix mcp
npm run check:mcp      # 加上 MCP 的连接与版本检查
```

[架构与能力文档](docs/mcp/architecture.md)　·　[开发规范](AGENTS.md)　·　[文档索引](docs/README.md)

## 在开始前了解这些

- **请保留设计文件。** 项目保存在当前浏览器与地址下；更换浏览器、端口或清理浏览器数据不会自动迁移项目。重要设计请导出 JSON。
- **保留真实原石形状。** 支持闭合 OBJ，保留凹槽、孔和分离组件；导入上限与交换限制见 [文件与设计边界](docs/limits.md)。
- **仿真帮助比较。** 显示效果不代表实际切磨收益或材料光学等级。实验室的专业界面目前为中文。
- **当前版本 2.3.0。** 版本记录见 [CHANGELOG](CHANGELOG.md)，欢迎按 [Issues](https://github.com/yuyou-dev/OpenGemCutting/issues) 反馈。
- **支持按实测说明。** 本机功能已通过设计师验收；跨平台、浏览器与线上状态见 [支持与验收](docs/validation.md)，不以源码版本推断站点已更新。

## 一起完善这张工作台

欢迎提交可复现的问题、切型案例和聚焦改进。[Discussions](https://github.com/yuyou-dev/OpenGemCutting/discussions) 用于交流，[Issues](https://github.com/yuyou-dev/OpenGemCutting/issues) 用于缺陷，[贡献指南](.github/CONTRIBUTING.md) 说明代码参与方式。

可选的 **OpenGemCutting Companion** 帮你整理社区反馈和贡献草稿，与设计插件分别安装；任何公开发送前都会展示内容并请求确认。[了解 Companion](plugins/opengemcutting-companion/LIFECYCLE.md)。

### 交流与联系

<table>
<tr>
<td width="220" align="center"><a href="docs/assets/community/wecom-open-source-group.jpg"><img src="docs/assets/community/wecom-open-source-group.jpg" width="200" alt="企业微信二维码：加入余博士开源技术群" /></a></td>
<td><b>余博士开源技术群</b><br><br>扫描左侧企业微信二维码加入群聊，一起交流使用经验与开源技术。<br><sub>点击二维码可查看大图。</sub></td>
</tr>
</table>

---

<div align="center">

**OpenGemCutting** · SUVA / Facet 96

[Personal Non-Commercial License](LICENSE) · [第三方来源](docs/legal/THIRD_PARTY_NOTICES.md) · [品牌说明](docs/legal/TRADEMARKS.md) · [更新记录](CHANGELOG.md)

</div>
