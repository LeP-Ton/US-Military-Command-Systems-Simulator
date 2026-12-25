"""汇总完整战役对照。只使用 Python 标准库，原始 JSON 行来自 compare-campaigns.mjs。"""
import csv
import json
import math
import random
import sys
from pathlib import Path
from statistics import mean

ROOT = Path(sys.argv[1])
rows = {}
with (ROOT / "trials.jsonl").open() as data:
    for line in data:
        r = json.loads(line)
        key = r["model"], r["mode"], r["index"]
        assert key not in rows
        rows[key] = r

def attempts(group):
    return [a for r in group for a in r["attempts"]]

def total(seq, field):
    return sum(a[field] for a in seq)

def win(r):
    return r["cleared"] == 4

def once(r):
    return win(r) and len(r["attempts"]) == 4

def pct(a, b):
    return f"{100 * a / b:.2f}%" if b else "—"

def loss(aa):
    return f"{total(aa,'lost')}/{total(aa,'sorties')} ({pct(total(aa,'lost'),total(aa,'sorties'))})"

def pair(x, y, metric):
    up = sum(metric(a) < metric(b) for a,b in zip(x,y))
    down = sum(metric(a) > metric(b) for a,b in zip(x,y))
    return up, down

def exact(up, down):
    n = up + down
    return min(1, 2 * sum(math.comb(n, i) for i in range(min(up,down)+1)) / (2**n))

def interval(k,n):
    z = 1.96
    mid = (k + z*z/2) / (n + z*z)
    half = z * math.sqrt(k*(n-k)/n + z*z/4) / (n + z*z)
    return f"{100*max(0,mid-half):.1f}–{100*(mid+half):.1f}%"

def paired_ci(x, y, metric):
    rng = random.Random(2048)
    differences = [metric(b)-metric(a) for a,b in zip(x,y)]
    n = len(x)
    samples = sorted(sum(rng.choices(differences,k=n))/n for _ in range(10000))
    return f"{mean(differences):+.3f} [{samples[249]:+.3f}, {samples[9749]:+.3f}]"

def checks(r):
    aa = r["attempts"]
    assert r["seed"] == ("LIGHTNING" if not r["index"] else f"CAP-{r['index']:03d}")
    assert len(aa) <= 8 and sum(a["win"] for a in aa) == r["cleared"]
    stage = retry = 0
    for a in aa:
        assert a["stage"] == stage and a["retry"] == retry
        branch = (r["index"] >> stage) & 1 if stage < 3 else 0
        assert a["field"] == f"{r['seed']}:C{stage}-{branch}-M01"
        assert a["sorties"] == a["lost"] + a["recovered"]
        assert 0 <= a["covered"] <= a["scans"] and 0 <= a["prevented"] <= a["covered"]
        assert a["steps"] > 0 and a["contacts"] + a["prevented"] <= a["scans"]
        if r["mode"].startswith("flat"):
            assert not a["covered"] and a["bare"] == a["effective"]
        if a["win"]:
            stage += 1
            retry = 0
        else:
            retry += 1
    assert (stage == 4 and retry == 0) or retry == 2

def describe(mode, group):
    aa = attempts(group)
    n = len(group)
    k = sum(map(win,group))
    print(mode, "n", n, "胜", k, pct(k,n), "区间", interval(k,n), "一次过", sum(map(once,group)),
          "无损通关",sum(win(r) and total(r["attempts"],"lost")==0 for r in group),
          "过关总数",total(group,"cleared"),"尝试",len(aa),"损失",loss(aa),
          "燃尽",total(aa,"fuel"),"波次",total(aa,"waves"))
    print("关卡", [(sum(r["cleared"]>i for r in group),sum(r["cleared"]>=i for r in group)) for i in range(4)],
          "首关首次损失",loss([r["attempts"][0] for r in group]))
    print("一次尝试胜/重试胜/重试数",[(sum(a["win"] for a in aa if a["stage"]==i and not a["retry"]),
           sum(a["win"] for a in aa if a["stage"]==i and a["retry"]),
           sum(a["stage"]==i and a["retry"] for a in aa)) for i in range(4)])
    nscan, masked, bare, effective, contacts, prevented = (total(aa, k) for k in
         ("scans","covered","bare","effective","contacts","prevented"))
    print("扫描", nscan, "遮蔽", masked,pct(masked,nscan), "期望",round(bare,2),round(effective,2),
          pct(bare-effective,bare), "接触",contacts,"落空",prevented,pct(prevented,contacts+prevented))

def compare(a,b):
    assert len(a) == len(b)
    x,y = a,b
    assert [r["seed"] for r in x] == [r["seed"] for r in y]
    up,down = pair(x,y,win)
    print(x[0]["mode"],"→",y[0]["mode"],len(x),"仅后者胜、仅前者胜",up,down,"p",round(exact(up,down),4),
          "进度升降",pair(x,y,lambda r:r["cleared"]),"进度差",paired_ci(x,y,lambda r:r["cleared"]))
    def index(g):
        return {(r["index"],a["stage"],a["retry"]):a for r in g for a in r["attempts"]}
    one,two = index(x),index(y)
    common = sorted(one.keys() & two.keys())
    for k in common:
        assert one[k]["field"] == two[k]["field"]
    print("共同尝试",len(common),*[loss([d[k] for k in common]) for d in (one,two)])
    print("胜利变化",[(r["seed"],r["cleared"],s["cleared"]) for r,s in zip(x,y) if win(r)!=win(s)])

def group(model, mode, n):
    return [rows[model, mode, i] for i in range(n)]

def validate():
    assert len(rows) == 768
    for r in rows.values():
        checks(r)
    for model in ["F117","F35A"]:
        print(model)
        classic,contours,flat,flat1 = [group(model,mode,64) for mode in ("classic","contours","flat","flatClassic")]
        assert [r["attempts"] for r in flat] == [r["attempts"] for r in flat1], "移除遮蔽后两代不一致"
        for g in [classic,contours,flat]:
            describe(g[0]["mode"],g)
        compare(classic,contours)
        compare(flat,classic)
        compare(flat,contours)
        preview = group(model,"preview",64)
        reports = group(model,"reports",64)
        describe("只看报告",reports)
        describe("读图",preview)
        compare(contours,preview)
        compare(reports,preview)
        detail(model)

def export():
    headings = ["行动代码","机型","组别","过关数","通关","一次过","任务尝试","出动架次","损失","耗尽","回收","有效扫描",
                "有遮蔽扫描","原地去遮蔽期望接触","实际倍率期望接触","实际接触","同抽签被挡次数","各次任务"]
    labels = {"classic":"一代","contours":"二代","flat":"二代无遮蔽","flatClassic":"一代无遮蔽","preview":"二代含遮蔽选路","reports":"二代只按报告圈选路"}
    with (ROOT / "campaigns.csv").open("w",encoding="utf-8-sig",newline="") as f:
        writer = csv.writer(f,lineterminator="\n")
        writer.writerow(headings)
        for key,r in sorted(rows.items()):
            aa = r["attempts"]
            writer.writerow([r["seed"],r["model"],labels[r["mode"]],r["cleared"],int(win(r)),int(once(r)),len(aa),
              *[round(total(aa,k),4) for k in ("sorties","lost","fuel","recovered","scans","covered","bare","effective","contacts","prevented")],
              " ".join(a["node"] + ("胜" if a["win"] else "负") for a in aa)])

def detail(model):
    a, b, c = [group(model, m, 64) for m in ("classic", "contours", "flat")]
    for g in (a,b,c):
        for i in range(4):
            aa = [m for m in attempts(g) if m["stage"]==i]
            print(model,g[0]["mode"], i+1, 'loss',loss(aa), 'covered',pct(total(aa,"covered"),total(aa,"scans")),
                  'drop', pct(total(aa,"bare")-total(aa,"effective"),total(aa,"bare")), 'contacts',total(aa,"contacts"), 'wins', sum(x["win"] for x in aa))
        print([r["seed"] for r in g if win(r)])
    for x,y in [(a,b),(c,b)]:
        print("common",x[0]["mode"],y[0]["mode"])
        for stage in range(4):
            pairs = [(r,s) for r,s in zip(x,y) if min(r["cleared"],s["cleared"])>=stage]
            print(stage+1,len(pairs),[sum(r["cleared"]>stage for r in side) for side in zip(*pairs)])
            if stage == 3 and pairs:
                for side in zip(*pairs):
                    first = [m for m in attempts(side) if m["stage"] == stage and not m["retry"]]
                    bare = total(first, "bare")
                    print(side[0]["mode"], "共同终局首次尝试的期望接触降幅", pct(bare-total(first,"effective"),bare))
    for x in (a,b):
        print("无损过关/总过关",sum(m["win"] and m["lost"]==0 for m in attempts(x)),total(x,"cleared"))
        print("过关时损失",loss([m for m in attempts(x) if m["win"]]))
        print("多轮出动的任务尝试数",sum(m["waves"]>1 for m in attempts(x)))
        print("过关且损失至少三机",sum(m["lost"]>=3 and m["win"] for m in attempts(x)))

if __name__ == "__main__":
    validate()
    export()
