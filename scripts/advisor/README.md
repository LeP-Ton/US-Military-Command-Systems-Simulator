# 第三代 F-117 辅助指挥配对评测

在仓库根目录执行，沿用工作区已安装的 Node.js、esbuild 和游戏代码。两个版本各模拟一次完整战役集合。要复核现有结果，只需要最后一条命令和两份逐行 JSON 数据。

```sh
mkdir -p .temp/decision
ADVISOR_SNAPSHOT=.temp/decision/old node scripts/advisor/run.mjs 4 > .temp/decision/before.jsonl
node scripts/advisor/run.mjs 4 > .temp/decision/after.jsonl
node scripts/advisor/evaluate.mjs .temp/decision/before.jsonl .temp/decision/after.jsonl .temp/decision
```

- 基线是本轮修改前的本地主动研判版。对照包内的 `.temp/decision/old/` 保存了旧源码，运行器仅读取其中的 adviceState.ts、recommend.ts 和 useGameController.ts，其他依赖共用当前工作区。原版没有持久拒绝按钮，评测统一由模拟玩家拒绝。此适配器只用于本次两种接口。
- 第一个数字是并行数，第二个可选数字限制取前多少个样本。只跑一例可用 `node scripts/advisor/run.mjs 1 1`。并行运行输出按完成顺序排列，汇总按 cases.json 的行动代码配对，拒绝重复、缺失、尝试顺序错误或提前终止的数据。
- cases.json 固定上一轮两组各 64 个代码，各组八种地域各八个。player.mjs 固定动态玩家策略。trial.mjs 每秒推进 60 步，四阶段每阶段最多两次，允许改选和失败记忆。航前自主规划，飞行时可手动修正，可采纳方案连续显示 2 个游戏秒后点击。两版使用相同的决策规则，通关进度、具体任务、操作和出动总数允许不同。
- 主动风险覆盖按架次统计。首次被跟踪或更高级别告警前，航线摘要出现已报告站点覆盖或天气减速即计入。全程无告警时观察到任务结束。另列有告警架次的覆盖率。提示可针对远段，不保证与实际威胁同源。预览、可采纳、已采纳和新增航点成为当前目的地分别记录。
- 每次采纳都从该帧另跑一次任务，模拟玩家持续跳过两端航点标识、两端坐标及候选坐标相同的方案，保留后续其他建议和手动操作。此处统一在玩家层过滤，不模拟点击两版不同的界面按钮。反事实分支的编辑和记忆不写回主战役。采纳胜、拒绝败计转胜，反向计转败。两率均以本次任务内去重后所有已采纳建议为分母，含执行前结束的建议。评测校验同一架次无重复采纳。
- 对胜负翻转的条目，再从采纳前后分别停止所有后续编辑推进到结算。仍同向翻转计入 directGain 或 directLoss，其余结果依赖后续操作。只对翻转条目做此次补跑，无法据此计算全部建议在冻结情形下的胜率。多条建议可能共同影响一个任务，禁止累加当作战役收益。
- summary.json 给出全组、两分组、通关变化的代码，以及按行动代码整对重抽 10000 次的差值区间 paired95pp（百分点）。campaigns.csv 每个代码一行，offers.csv 每次采纳一行，1 和 0 分别表示是和否。冻结复现列留空表示两分支胜负相同，未补跑。所有诊断只用于离线评测，不进入正式游戏。
