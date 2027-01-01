// 固定上一轮模拟玩家的规划、手动改线、失败记忆与分支选择。两版共用同一份策略。
export function player(api, preview, memory) {
  const ensure = (ok, message) => {
    if (!ok) throw Error(message);
  };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  // 只用游戏内普通视图，不读实际站点、未来天气真值、对手状态或随机抽签。
  function planner(field, m, tried) {
    let lastMove = -999;
    const terrain = true,
      weather = true;
    const surface = preview.missionTerrain(field, "F-117");
    const sites = preview
      .visibleSites(field, false)
      .filter((s) => s.range)
      .map((s) => ({ ...s, layer: terrain ? preview.estimateShadow(surface, s) : null }));
    const speed = 3.6;
    const risks = new Map();
    const plans = new Map();
    m.adjusted = 0;
    m.revise = 0;
    m.forecastChanges = 0;
    m.length = 0;
    m.baseLength = 0;
    m.samples = 0;
    m.wet = 0;
    function score(p) {
      const key = Math.round(p.x / 4) + Math.round(p.y / 4) * 251;
      if (risks.has(key)) return risks.get(key);
      const q = { x: 4 * (key % 251), y: 4 * Math.floor(key / 251) };
      let total = 0;
      for (const s of sites) {
        const r = dist(q, s.position) / s.range;
        if (r >= 1) continue;
        const k = s.layer ? s.layer(q) : "clear";
        total += (1 - 0.82 * r * r) * (k === "masked" ? 0.45 : k === "uncertain" ? 0.83 : 1);
      }
      if (tried) {
        let penalty = 0;
        for (const old of memory.get(m.node) || [])
          penalty = Math.max(penalty, Math.max(0, 1 - dist(q, old) / 85) * old.weight);
        total += penalty;
      }
      risks.set(key, total);
      return total;
    }
    function sky(f) {
      const sec = f.elapsedMs / 1000;
      const tiles = (cell, ms, kind) => ({ box: cell, grid: preview.weatherMosaic(cell, surface, ms), kind });
      const live = f.weather.map((c) => tiles(c, f.elapsedMs, c.kind));
      const maps = new Map([[sec, live]]);
      for (const item of f.weatherForecast) {
        const t = item.horizonSeconds;
        if (t <= sec) continue;
        const cell = f.weather.find((c) => c.id === item.weatherId);
        if (!cell) continue;
        const projection = { ...cell, kind: item.kind, ...item.estimatedPosition, ...item.estimatedSize };
        if (!maps.has(t)) maps.set(t, []);
        maps.get(t).push(tiles(projection, t * 1000, item.kind));
      }
      const at = [...maps.keys()];
      return (p, lead) => {
        if (lead > 100) return 1;
        const t = at.reduce((a, b) => (Math.abs(b - sec - lead) < Math.abs(a - sec - lead) ? b : a));
        const weight = t === sec ? Math.max(0, 1 - lead / 85) : t === 30 ? 0.9 : t === 60 ? 0.72 : 0.55;
        let benefit = 0;
        for (const { box: c, grid: g, kind } of maps.get(t)) {
          const x = (p.x - c.x) / c.width,
            y = (p.y - c.y) / c.height;
          if (x < 0 || x >= 1 || y < 0 || y >= 1) continue;
          if (!g.levels[Math.floor(y * g.rows) * g.columns + Math.floor(x * g.columns)]) continue;
          // 近似读图：抵扣速度损失后的游戏内天气收益估计。
          benefit = Math.max(benefit, { CLOUD: 0.11, FOG: 0.1, RAIN: 0.12, STORM: 0.21 }[kind] * weight);
        }
        return 1 - benefit;
      };
    }
    function evaluate(nodes, offset, forecast) {
      let risk = 0.0,
        d = 0;
      for (let j = 1; j < nodes.length; j++) {
        const a = nodes[j - 1],
          b = nodes[j],
          length = dist(a, b),
          n = Math.max(1, Math.ceil(length / 15));
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n,
            p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
          const amount = score(p);
          const factor = forecast && amount ? forecast(p, (offset + d + t * length) / speed) : 1;
          risk += ((0.34 + amount * factor) * length) / n;
        }
        d += length;
      }
      return { risk, d };
    }
    function path(id, f, goals) {
      const length = goals.slice(1).reduce((s, b, i) => s + dist(goals[i], b), 0);
      const forecast = weather ? sky(f) : null;
      const available = 1990 - length;
      let passed = 0;
      const route = [goals[0]],
        knots = [];
      for (let l = 1; l < goals.length; l++) {
        const a = goals[l - 1],
          b = goals[l],
          d = dist(a, b);
        if (d < 155) {
          route.push(b);
          passed += d;
          continue;
        }
        const scale = Math.min(105, d * 0.23);
        const pt = (t, k) => ({
          x: a.x + t * (b.x - a.x) + (k * scale * (b.y - a.y)) / d,
          y: a.y + t * (b.y - a.y) - (k * scale * (b.x - a.x)) / d,
        });
        const choices =
          tried >= 2
            ? [
                [0.9, -0.7],
                [-0.9, 0.7],
                [1.8, 0.35],
                [-1.8, -0.35],
                [0.2, 1.9],
                [-0.2, -1.9],
                [2.1, 2.1],
                [-2.1, -2.1],
              ]
            : tried
              ? [
                  [0.6, 0.6],
                  [-0.6, -0.6],
                  [1.5, 1.5],
                  [-1.5, -1.5],
                  [0.4, 1.3],
                  [-0.4, -1.3],
                  [1.3, 0.4],
                  [-1.3, -0.4],
                ]
              : [
                  [0, 0],
                  [1, 1],
                  [-1, -1],
                  [2, 2],
                  [-2, -2],
                  [0, 1],
                  [0, -1],
                  [1, 0],
                  [-1, 0],
                ];
        let best, base;
        for (const [j, k] of choices) {
          const p = pt(0.33, j),
            q = pt(0.67, k),
            nodes = [a, p, q, b];
          if (nodes.some((v) => v.x < 0 || v.y < 0 || v.x > 1000 || v.y > 1000)) continue;
          const dry = evaluate(nodes, passed, null);
          if (dry.d > d + (Math.max(0, available) * d) / length + 0.0001) continue;
          const wet = forecast ? evaluate(nodes, passed, forecast) : dry;
          const opt = { p, q, j, k, d: dry.d, risk: wet.risk, dry: dry.risk };
          if (!base || opt.dry < base.dry) base = opt;
          if (!best || opt.risk < best.risk) best = opt;
        }
        if (!best) {
          route.push(b);
          passed += d;
          continue;
        }
        if (best !== base) m.forecastChanges++;
        if (best.j || best.k) m.adjusted++;
        knots.push(route.length, route.length + 1);
        route.push(best.p, best.q, b);
        passed += best.d;
      }
      m.length += passed;
      m.baseLength += length;
      plans.set(id, { knots, edited: new Set(), responded: new Set() });
      return route.slice(1);
    }
    function update(id, f, flight, move, watch = true) {
      if (!flight) return;
      const { route, aircraft } = flight;
      if (m.steps % 300 === 0) {
        m.samples++;
        if (f.weather.some((c) => preview.inWeather(aircraft.position, c, surface, f.elapsedMs))) m.wet++;
      }
      if (watch && m.steps % 120 === 0) {
        const { stage } = flight.engagement;
        const severe = stage === "LOCKED" || stage === "MISSILE_INBOUND";
        if (severe || stage === "TRACKED") {
          m.warnings++;
          const plan = plans.get(id),
            cur = route.activeWaypointIndex;
          const pos = aircraft.position,
            points = route.waypoints.map((w) => w.position);
          const spot = { x: pos.x, y: pos.y, weight: severe ? 1.4 : 0.8 };
          const log = memory.get(m.node) || [];
          if (!log.some((p) => p.weight >= spot.weight && dist(p, spot) < 48)) {
            log.push(spot);
            memory.set(m.node, log);
          }
          const k = cur + 1;
          if (plan.knots.includes(k) && !plan.responded.has(k) && m.steps - lastMove >= 480) {
            const a = points[cur],
              q = points[k],
              b = points[k + 1];
            const ahead = dist(pos, a);
            if (ahead < speed * 55 && dist(a, b) > 0) {
              m.options++;
              const forecast = sky(f),
                start = evaluate([a, q, b], ahead, forecast);
              let left = ahead;
              for (let n = k; n < points.length; n++) left += dist(points[n - 1], points[n]);
              const value = (p, opt) =>
                opt.risk + Math.max(0, 150 - dist(p, pos)) * (severe ? 1.5 : 0.85) + opt.d * 0.1;
              let best = value(q, start),
                choice;
              for (const off of [-90, -45, 45, 90]) {
                const p = { x: q.x + (off * (b.y - a.y)) / dist(a, b), y: q.y - (off * (b.x - a.x)) / dist(a, b) };
                if (p.x < 0 || p.y < 0 || p.x > 1000 || p.y > 1000) continue;
                const opt = evaluate([a, p, b], ahead, forecast);
                if (left + opt.d - start.d > aircraft.fuelRemaining - 5) continue;
                const next = value(p, opt);
                if (next < best - 1) {
                  best = next;
                  choice = { p, opt };
                }
              }
              if (choice) {
                move(k, choice.p);
                lastMove = m.steps;
                plan.responded.add(k);
                plan.edited.add(k);
                m.length += choice.opt.d - start.d;
                m.changes.push({ id, t: m.steps / 60, stage, k, cur });
                return;
              }
            }
          }
        }
      }
      if (!weather || m.steps % 1200 !== 0) return;
      const plan = plans.get(id),
        cur = route.activeWaypointIndex;
      const nodes = route.waypoints.map((t) => t.position);
      const k = cur + 1;
      if (!plan.knots.includes(k) || plan.edited.has(k)) return;
      const a = nodes[cur],
        q = nodes[k],
        b = nodes[k + 1];
      const start = dist(aircraft.position, a);
      if (start + dist(a, q) > speed * 95) return;
      const forecast = sky(f);
      const ref = evaluate([a, q, b], start, forecast);
      const dry = evaluate([a, q, b], start, null);
      let left = start;
      for (let n = cur + 1; n < nodes.length; n++) left += dist(nodes[n - 1], nodes[n]);
      let best = ref,
        chosen;
      for (const off of [-60, -30, 30, 60]) {
        const p = { x: q.x + (off * (b.y - a.y)) / dist(a, b), y: q.y - (off * (b.x - a.x)) / dist(a, b) };
        if (p.x < 0 || p.y < 0 || p.x > 1000 || p.y > 1000) continue;
        const opt = evaluate([a, p, b], start, forecast);
        if (left + opt.d - ref.d > aircraft.fuelRemaining - 5 || opt.risk >= best.risk - 1) continue;
        const without = evaluate([a, p, b], start, null);
        if (without.risk - opt.risk <= dry.risk - ref.risk + 1) continue;
        best = opt;
        chosen = p;
      }
      if (chosen) {
        move(k, chosen);
        plan.edited.add(k);
        m.revise++;
        m.length += best.d - ref.d;
      }
    }
    // 原有手动航点跟随序号平移，AI 新增点不属于模拟玩家最初的可移动中间点。
    function inserted(index) {
      const plan = plans.get("solo");
      const shift = (k) => (k >= index ? k + 1 : k);
      plan.knots = plan.knots.map(shift);
      for (const k of ["edited", "responded"]) plan[k] = new Set([...plan[k]].map(shift));
    }
    return {
      path,
      update,
      inserted,
      plans,
      risks,
      get lastMove() {
        return lastMove;
      },
      set lastMove(x) {
        lastMove = x;
      },
    };
  }
  // 两个可选节点只读规划页中目标、回收区和雷达报告，预览不启动模拟。
  function rankNode(state, node) {
    const f = api.gameReducer(state, { type: "SELECT_CAMPAIGN_NODE", nodeId: node.id }).currentMission;
    ensure(f, "缺少预览");
    const sites = preview.visibleSites(f, false).filter((s) => s.range);
    const start = f.aircraft.position;
    const end = {
      x: f.extractionArea.x + f.extractionArea.width / 2,
      y: f.extractionArea.y + f.extractionArea.height / 2,
    };
    const goals = [f.target.position];
    const line = (a, b) => {
      let sum = 0;
      for (let i = 1; i <= 12; i++) {
        const p = { x: a.x + ((b.x - a.x) * i) / 12, y: a.y + ((b.y - a.y) * i) / 12 };
        for (const site of sites) sum += Math.max(0, 1 - dist(p, site.position) / site.range);
      }
      return dist(a, b) * (0.45 + sum / 12);
    };
    const load = goals.reduce((n, p) => n + line(start, p) + line(p, end), 0) / goals.length;
    return Math.round(load - ({ INTEL: 75, STRIKE: 55, SEAD: 110, COMMAND_STRIKE: 55 }[node.type] || 0));
  }
  return { planner, rankNode };
}
