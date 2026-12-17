# 美军软件模拟器

U.S. Military Software Simulator 是以虚构行动为背景的浏览器游戏系列。玩家可以从军种下的装备系列直接进入独立的指挥系统。三个现有游戏均属于 L2 部队指挥级。

| 军种 | 游戏 | 本次构建的入口 | 玩家决策 |
| --- | --- | --- | --- |
| 美国空军 USAF | [F-117](apps/usaf/f117/tactical-command/README.md) | `usaf/f117/` | 在有限情报下规划单机航线，完成打击与撤离 |
| 美国空军 USAF | [F-35A](apps/usaf/f35a/tactical-command/) | `usaf/f35a/` | 配置机群，跨多轮分配目标与安排整备 |
| 美国海军陆战队 USMC | [F-35B](apps/usmc/f35b/tactical-command/) | `usmc/f35b/` | 启用基地、调拨补给和安排跨基地回收 |

三个篇章共用 F-117 的任务网络、航点地图和战术侧栏。可以在地图上添加、拖动航点，在序列中调整顺序。F-35 的回收点跟随指定基地。各篇章使用同样的天气、燃油与雷达模型。

F-35A 可从「信号调查」开始。进入规划后切换飞机、编辑各机航线，确认出动编组。起飞后可调整未到达的航点及下一轮指令。完成两项情报行动可开启全景图层。

F-35B 可从「东区启用」或「西区启用」开始。规划时选一架待命飞机，指定目标和回收基地、编辑航线后派遣。基地启用行动允许预订即将开放的回收位。基地保障线开通后，可在规划时预拨库存，下一次行动结算后到货。

## 军种与四级应用

`apps/` 下按归属使用六个军种缩写，分别为陆军 `usa`、海军 `usn`、空军 `usaf`、海军陆战队 `usmc`、太空军 `ussf` 和海岸警卫队 `uscg`。联合指挥单列于 `joint`。各目录的 `catalog.js` 记录双语名称和应用清单。门户只显示已有游戏的分组。

| 层级 | 独立应用目录规则 | 用途 |
| --- | --- | --- |
| L4 联合指挥 | `apps/joint/command/` | 跨军种任务协调 |
| L3 军种指挥 | `apps/<军种>/command/` | 管理本军种的多支部队 |
| L2 部队指挥 | `apps/<军种>/<装备>/tactical-command/` | 指挥具体单位的任务 |
| L1 平台操作 | `apps/<军种>/<装备>/<终端>/` | 操作单个平台上的任务或维护终端 |

同一装备的 L1 与 L2 应用并列，各自拥有独立入口与构建。L1、L3、L4 目前仅有目录规则。未来添加应用时，在相应军种清单登记 `level` 和展示文案，L2 和 L1 指定 `equipment`，L1 另指定 `terminal`。运行 `npm install` 更新工作区锁文件，再运行测试和构建。

[应用清单与路径规则](apps/catalog.js)由门户、开发服务器和[静态组装脚本](scripts/assemble-pages.mjs)共用。旧网址 `f117/`、`f35a/`、`f35b/` 跳转到对应军种入口并保留查询参数和片段。原域名下继续读取旧存档，F-35B 保留历史键 `usaf:f35b:campaign`。

## 线上入口

- [系列入口](https://lep-ton.github.io/US-Military-Software-Simulator/)
- [F-117](https://lep-ton.github.io/US-Military-Software-Simulator/f117/) · [F-35A](https://lep-ton.github.io/US-Military-Software-Simulator/f35a/) · [F-35B](https://lep-ton.github.io/US-Military-Software-Simulator/f35b/)

## 本地运行

```bash
npm ci
npm run dev
```

开发服务器提供系列入口和三个篇章。也可用 `npm run dev:f117`、`npm run dev:f35a` 或 `npm run dev:f35b` 独立打开单篇章。

```bash
npm run typecheck
npm run test
npm run build
npm run preview
```

构建会将三个独立篇章和系列入口装配为根目录的静态产物 `dist/`。GitHub Pages 使用该产物，资源和篇章链接支持仓库子路径。F-117 保留原浏览器存档键并继续读取既有版本。

## 代码和规则入口

- `portal/` 为系列首页，使用军种清单生成游戏分组。
- `apps/` 提供三个篇章的入口。F-35A 和 F-35B 在各自应用中维护机群或基地规则。
- `packages/tactical/` 提供共用的战术地图、界面与战场模拟，并包含原 F-117 的战役、教程和存档。
- `packages/sim-core/` 提供可复现的随机数。
- [F-117 机制手册](docs/game-mechanics.md)和[需求索引](.agentdocs/index.md)记录现行规则及设计历史。
