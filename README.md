# Talishar Replay

[English guide](README.en.md) · [下载播放器](https://github.com/luolb000/Talishar-Replay/archive/refs/heads/main.zip)

Talishar Replay 是一款支持**简体中文和英文界面**的离线对战录像播放器。将从 [Talishar](https://talishar.net/) 下载的 V2 录像 ZIP 拖入浏览器，就能按回合复盘 **Flesh and Blood** 对局，查看双方手牌、装备、场上卡牌、生命值、战斗链和同步日志。

界面默认使用简体中文。可在面板标题栏或底部控制栏的下拉菜单中选择「中文」或「English」。切换语言会保留播放进度，浏览器允许本地存储时会记住选择。两种界面都使用英文卡图，对战日志保留录像原文。

这是非官方的社区工具。无需登录、部署游戏后端或上传录像。

## 第一次使用

1. [下载项目 ZIP](https://github.com/luolb000/Talishar-Replay/archive/refs/heads/main.zip) 并**解压整个项目**。请保留 HTML 旁边的脚本、样式和资源文件。
2. 用 Edge 或 Chrome 打开 `Talishar Replay.html`，点击「选择录像」或拖入**未解压的对战 ZIP**。没有卡图时仍可按英文卡名查看牌局。
3. 想看完整牌面，请按下方步骤下载一次英文卡图。之后断网也可以直接打开 HTML 播放。

## 下载和更新英文卡图

卡图库不随源码分发。初次同步约 7,800 张、357 MiB，请预留至少 500 MiB。数量和体积随上游更新而变化。

**Windows** 用户先安装 [Python 3](https://www.python.org/downloads/)，确认终端能运行 `python --version`。在解压后的项目目录打开 PowerShell，执行一次以下命令。

```powershell
python -m pip install -r requirements.txt
```

双击 `Talishar Replay.cmd`，在自动打开的浏览器页面点击「更新卡图」。等检查完成后再关命令行窗口。以后有新卡时重复这一步即可。如果系统只有 `py` 命令，可以用 `py -3 -m pip install -r requirements.txt` 和 `py -3 start.py`。

**macOS / Linux** 用户可以在项目目录用虚拟环境启动同一页面。

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python start.py
```

更新器从 Talishar 在 GitHub 维护的英文目录获取文件名和校验值。**卡面只从 `images.talishar.net` 下载**，不跟随重定向，不从其他镜像补图。校验失败时保留原文件，稍后可以重试。更新器只补充新增、缺失或有变化的图片。升级时保留 `english/` 可避免重复下载。牌背由 CSS 绘制。

## 播放操作

| 操作 | 用法 |
| --- | --- |
| 全屏 | 点击「全屏」或按 F 进入，按 F 或 Esc 退出。播放控件会移到底部，点「回放面板」可查看日志和更多选项 |
| 播放和暂停 | 点击播放键或按空格。勾选「空格键单步前进」后，每次空格只推进一步 |
| 快进和回看 | 用 ← / → 单步移动，或拖动进度条。速度可选 0.5× 至 3× 共八档 |
| 定位回合 | 点时间轴、上回合、下回合或下拉列表。相同回合号用玩家名区分 |
| 战斗链 | 悬停链节编号预览攻防，点击暂停并查看该节，点击最右侧编号回到最新链节。上方数字是攻击，下方是防御。装备上的链条表示当前仍在链上，关链后可拖回之前的步骤查看 |
| Pitch 放回牌库底 | 录像进入选牌步骤时，金框标出这一步放回的牌。多张一起放回时，数字从 1 开始标明顺序。若下一帧无法确认顺序，则只显示候选牌 |
| 查看牌面 | 场上卡牌采用方形裁切，鼠标悬停查看完整牌面。切换视角可将另一位玩家放在下方 |
| 英雄与装备 | 英雄左下角显示 Soul 张数。装备中央的盾牌显示防御修正，左下角的叠牌数量包含当前装备。悬停展开底牌的牌名，点击查看整叠 |
| Pitch 区 | 最多展示四张叠放的牌，点击可查看全部。放回牌库底时，暗置的牌在查看窗口中也会隐藏 |
| 墓地与放逐区 | 点击任一方的牌堆暂停录像，按从牌顶到牌底的顺序查看全部卡牌。悬停或点按可放大，按 Esc 或点击弹窗外部关闭 |
| 堆叠 | 浮窗按结算层显示，最右侧为栈顶。连续相同且同一玩家控制的卡牌合并显示数量。拖动标题可移动浮窗 |
| 隐藏信息 | 「隐藏对手手牌」会遮住对方手牌、暗置的备牌和暗置放逐的牌，也会在放回牌库底时遮住对方的 Pitch 牌。日志仍可能出现牌名 |
| 声音 | 勾选「静音」关闭抽牌和交战提示音 |

## 兼容性和常见问题

- **导入失败**　仅支持含 `replayFormat.json` 的 V2 `state-snapshots` 录像，ZIP 上限 64 MiB，最多 10,000 步。旧版纯指令录像、缺失快照或校验失败的文件无法播放。请从网站重新下载原始录像。
- **更新按钮提示启动服务**　直接打开 HTML 时浏览器不能写入旁边的目录。请从启动器打开的新页面更新。若浏览器没有自动打开，复制终端中显示的本机地址即可。
- **卡图仍显示文字**　确认服务运行，检查 GitHub 和 Talishar 图片服务器的网络连接，重新更新后刷新页面。更新为 0 张通常表示本地已是最新，请同时查看失败数。
- **播放时间与实战不同**　进度 0 为开局，之后按已保存的快照顺序播放。1× 每秒一步，不含真实思考时长。个别特殊效果、临时提示和动画可能与在线界面不同。

## 隐私与来源

堆叠和战斗链解析参考 Talishar 的 BuildGameState.php、GetPopupAPI.php 及 Talishar-FE 的 ActiveLayersZone、ChainLinks、ChainLinkSummary。金色链条、命中、在链、龙族、攻防、资源、生命图标及行动点背景取自 Talishar-FE 的 src/img。更新卡图时也会从 Talishar 下载九张阶段图，已有卡面无需重新下载。

卡图 © Legend Story Studios。请遵守 [LSS 游戏素材和知识产权使用条款](https://legacy.fabtcg.com/en/resources/terms-use-licensed-assets/)。第三方应用许可可被撤销，且有商业主体和变现限制。请勿将本项目的开源许可理解为对卡图、自有品牌或服务带宽的授权。

录像在浏览器内解析。更新服务只监听本机 `127.0.0.1`，更新图片时访问 GitHub 和 Talishar 图片服务器。录像可能包含双方手牌、牌序和玩家名。**隐藏手牌不会修改 ZIP**，公开分享前请检查文件内容，报告问题时请勿直接附上私人录像。

- [Talishar-FE](https://github.com/Talishar/Talishar-FE/tree/d00b1fc18eef9c03aef9d53546aa4754f565714e) 提供牌桌基础网格、回放面板样式、默认桌垫和音效。`upstream.css` 摘自 GridBoard 与 ReplayPanel 样式，离线布局和交互由本项目适配。
- [Talishar](https://github.com/Talishar/Talishar/tree/563bea3be98db04f04f18f35f0c69330416c2bf9) 的 ReplayLibraries、ParseGamestate 和 Constants 是快照解析的参考。[CardImages](https://github.com/Talishar/CardImages) 提供英文图片清单。
- 播放器代码采用 [GPL-3.0](LICENSE)。随附的 [fflate 0.8.2](https://github.com/101arrowz/fflate) 使用 [MIT 许可](fflate.LICENSE)。Flesh and Blood 的卡图、角色及商标归 Legend Story Studios 等相应权利人所有。代码许可不涵盖这些内容。本项目与 Talishar 或 Legend Story Studios 无官方关联。
