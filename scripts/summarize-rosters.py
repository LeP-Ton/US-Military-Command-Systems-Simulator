"""汇总二代 F-35A 的跨任务机队实验。命令与口径见需求阶段记录。"""
import csv
import json
import math
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(sys.argv[1])
# 上一轮的满编基线还要求回收，只有同一胜利条件的结果才能逐场核对。
BASELINE = Path(sys.argv[2]) if len(sys.argv) > 2 else None
MODES = {"reports": "只按报告圈选路", "preview": "含遮蔽选路", "contours": "基础规划"}
POLICIES = {"full": "补满4架", "carry": "纯继承", "floor2": "保底2架", "floor3": "保底3架", "plus1": "补1架"}
FLEET = ["A-01", "A-02", "A-03", "A-04"]


def check(row):
    index, policy = row["index"], row["policy"]
    assert row["model"] == "F35A"
    assert row["seed"] == (f"CAP-{index:03d}" if index else "LIGHTNING")
    stage = retry = 0
    roster = FLEET
    for a in row["attempts"]:
        assert stage < 4 and retry <= 1
        assert (stage, retry, roster) == (a["stage"], a["retry"], a["start"])
        branch = (index >> stage) & 1 if stage < 3 else 0
        assert a["field"] == f"{row['seed']}:C{stage}-{branch}-M01"
        assert a["sorties"] == a["recovered"] + a["lost"]
        remaining = len(a["end"])
        assert a["end"] == [k for k in roster if k in a["end"]]
        assert remaining == len(roster) - a["lost"]
        expected = a["destroyedAll"]
        if row.get("victoryRule") != "objectives":
            expected = expected and remaining > 0 and a["recovered"] > 0
        assert a["win"] == expected
        if not a["win"]:
            retry += 1
            continue
        stage += 1
        retry = 0
        size = {"full": 4, "carry": remaining, "floor2": max(2, remaining),
                "floor3": max(3, remaining), "plus1": min(4, remaining + 1)}[policy]
        roster = a["end"].copy()
        for k in FLEET:
            if len(roster) < size and k not in roster:
                roster.append(k)
        roster.sort()
    assert stage == row["cleared"] and (stage == 4 or retry == 2 or (policy == "carry" and not roster))


def tally(row, field):
    return sum(a[field] for a in row["attempts"])


def victory(row):
    return row["cleared"] == 4


def describe(mode, indices, rows):
    groups = {p: [rows[mode, p, i] for i in indices] for p in POLICIES}
    print(MODES[mode], indices)
    for policy, group in groups.items():
        aa = [a for r in group for a in r["attempts"]]
        progression = [sum(r["cleared"] > i for r in group) for i in range(4)]
        gains = sum(victory(y) and not victory(x) for x, y in zip(groups["full"], group))
        drops = sum(victory(x) and not victory(y) for x, y in zip(groups["full"], group))
        n = gains + drops
        p = min(1, 2 * sum(math.comb(n, i) for i in range(min(gains, drops) + 1)) / 2**n)
        print(policy, progression, "合计", sum(progression), "一次过",
              sum(victory(r) and len(r["attempts"]) == 4 for r in group),
              "新增/失去通关", gains, drops, "p", round(p, 5),
              "损失/出动", sum(a["lost"] for a in aa), sum(a["sorties"] for a in aa),
              "成功尝试损失", sum(a["lost"] for a in aa if a["win"]),
              "末关多波次成功", sum(a["stage"] == 3 and a["win"] and a["waves"] > 1 for a in aa))
        print("通关战役中各关成功尝试的累计损失分布", Counter(
            sum(a["lost"] for a in r["attempts"] if a["win"]) for r in group if victory(r)))
        if policy == "carry":
            for stage in range(1, 4):
                starts = [a for a in aa if a["stage"] == stage and not a["retry"]]
                wins = [a for a in aa if a["stage"] == stage and a["win"]]
                print("关卡", stage + 1, "到达/通过",
                      *[(sum(len(a["start"]) == k for a in starts),
                         sum(len(a["start"]) == k for a in wins)) for k in range(1, 5)])
            print("通关代码", [r["seed"] for r in group if victory(r)])
            print("终局失败尝试（目标全毁、剩余飞机）", Counter(
                (a["destroyedAll"], len(a["end"])) for a in aa if a["stage"] == 3 and not a["win"]))


def main():
    rows = {}
    for name in ["first", "second"]:
        with (ROOT / (name + ".jsonl")).open() as f:
            for r in map(json.loads, f):
                key = (r["mode"], r["policy"], r["index"])
                assert key not in rows
                check(r)
                rows[key] = r
    assert len({r.get("victoryRule") for r in rows.values()}) == 1
    if BASELINE:
        with BASELINE.open(encoding="utf-8-sig") as f:
            baseline = {(s["行动代码"], s["组别"]): s for s in csv.DictReader(f) if s["机型"] == "F35A"}
    assert len(rows) == 1280
    print("战役与尝试", len(rows), sum(len(r["attempts"]) for r in rows.values()))
    for mode in MODES:
        for i in range(128 if mode == "reports" else 64):
            original = rows[mode, "full", i]
            for policy in POLICIES:
                for a, b in zip(original["attempts"], rows[mode, policy, i]["attempts"]):
                    if a["start"] != b["start"]:
                        break
                    assert a == b
            if BASELINE and i < 64:
                label = "二代" + (MODES[mode] if mode != "contours" else "")
                ref = baseline[original["seed"], label]
                assert int(ref["过关数"]) == original["cleared"]
                assert int(ref["任务尝试"]) == len(original["attempts"])
                for column, field in [("损失", "lost"), ("出动架次", "sorties"), ("回收", "recovered"),
                                      ("实际接触", "contacts"), ("有效扫描", "scans")]:
                    assert int(ref[column]) == tally(original, field)
        describe(mode, range(64), rows)
    describe("reports", range(64, 128), rows)
    describe("reports", range(128), rows)
    with (ROOT / "rosters.csv").open("w", encoding="utf-8-sig", newline="") as f:
        out = csv.writer(f, lineterminator="\n")
        out.writerow(["行动代码", "规划方式", "补充方式", "过关数", "通关", "尝试数", "出动架次", "回收架次",
                      "累计损失含重试", "成功尝试损失", "各关初始架数", "每次尝试的节点、初始与剩余架数、结果、波次、目标状态"])
        for (mode, policy, _), r in sorted(rows.items()):
            aa = r["attempts"]
            out.writerow([r["seed"], MODES[mode], POLICIES[policy], r["cleared"], int(victory(r)), len(aa),
                          tally(r, "sorties"), tally(r, "recovered"), tally(r, "lost"),
                          sum(a["lost"] for a in aa if a["win"]),
                          "→".join(str(len(a["start"])) for a in aa if not a["retry"]),
                          " ".join(f"{a['node']} {len(a['start'])}→{len(a['end'])}"
                                   f"{'胜' if a['win'] else '负'}({a['waves']}轮，目标{'全毁' if a['destroyedAll'] else '未清'})" for a in aa)])


if __name__ == "__main__":
    main()
