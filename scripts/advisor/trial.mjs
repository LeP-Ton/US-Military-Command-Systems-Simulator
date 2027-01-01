import { parentPort } from "node:worker_threads";
import assert from "node:assert/strict";
import * as api from "../../packages/tactical-v2/src/game/gameReducer";
import { flightCommand } from "../../packages/tactical-v2/src/game/useGameController";
import { proposalId } from "../../packages/tactical-v2/src/game/advisorLeg";
import { assess } from "../../packages/tactical-v3/src/advisor/adviceState";
import { missionTerrain } from "../../packages/tactical-v2/src/domain/terrain";
import { weatherMosaic, inWeather } from "../../packages/tactical-v2/src/domain/weatherMosaic";
import * as shadow from "../../packages/tactical-v2/src/domain/shadow";
import { simulationStepSeconds } from "@usaf/tactical";
import { player } from "./player.mjs";

const tick = { type: "TICK", deltaSeconds: simulationStepSeconds };
const delay = Math.round(2 / simulationStepSeconds);
const result = (f) => ({
  win: f.status === "SUCCESS",
  hit: f.target.destroyed,
  reason: f.events.findLast((e) => e.type === "MISSION_FAILED")?.data.reason ?? "",
  elapsed: Math.round(f.elapsedMs),
});

function campaign(sample) {
  let state = api.createRun(sample.seed);
  const memory = new Map();
  const { planner, rankNode } = player(api, { ...shadow, missionTerrain, weatherMosaic, inWeather }, memory);
  const act = (action) => {
    state = api.gameReducer(state, action);
  };
  const attempts = [];
  let cleared = 0;

  function fly(node, retry, tried) {
    const m = { node: node.id, stage: node.layer, retry, steps: 0, changes: [], warnings: 0, options: 0 };
    act({ type: "SELECT_CAMPAIGN_NODE", nodeId: node.id });
    const f = state.currentMission;
    const choose = planner(f, m, tried);
    const a = f.extractionArea;
    for (const position of choose.path("solo", f, [
      f.aircraft.position,
      f.target.position,
      { x: a.x + a.width / 2, y: a.y + a.height / 2 },
    ]))
      act({ type: "ADD_WAYPOINT", position });
    act({ type: "START" });
    const metrics = { offers: [], signals: 0 };
    const starts = new Map();

    // 同一帧拒绝该方案，保留后续独立决策。恢复手动规划器的全部可变状态。
    function reject(id, serial) {
      const saved = state,
        last = choose.lastMove,
        counters = { ...m };
      const maps = [memory, choose.plans, choose.risks];
      const copies = structuredClone(maps);
      m.changes = [];
      act(tick);
      play(id, serial);
      const out = result(state.currentMission);
      state = saved;
      choose.lastMove = last;
      Object.assign(m, counters);
      maps.forEach((map, i) => {
        map.clear();
        copies[i].forEach((v, k) => map.set(k, v));
      });
      return out;
    }

    function play(blocked, serial = 0) {
      const main = !blocked;
      let previous, pending, applied;
      while (state.currentMission.status === "RUNNING") {
        assert(++m.steps < 900 / simulationStepSeconds);
        const before = state.currentMission;
        choose.update("solo", before, before, (index, position) => {
          act({ type: "MOVE_WAYPOINT", index, position });
          serial++;
        });
        const field = state.currentMission,
          route = field.route,
          w = route.waypoints;
        const cur = route.activeWaypointIndex,
          key = serial + "/" + cur;
        const frame = assess(field, key, previous);
        previous = frame.state;
        const { review } = previous;
        const { advice } = frame;
        const ready = advice.kind === "insert" && !review.issue;
        const id = ready && proposalId(route, advice.after, advice.point);
        const active =
          sample.legacy &&
          applied &&
          applied.after >= cur &&
          w[applied.after]?.position === applied.from &&
          w[applied.after + 2]?.position === applied.to;
        if (main) {
          if (!["UNDETECTED", "SUSPECTED"].includes(field.engagement.stage)) metrics.alert ??= m.steps;
          if (review.focus?.sites || review.focus?.slow) metrics.risk ??= m.steps;
          if (review.focus?.risk === "high") metrics.high ??= m.steps;
          if (!review.issue && (advice.kind === "preview" || (ready && !active))) metrics.hint ??= m.steps;
          if (advice.kind === "preview") metrics.outlook ??= m.steps;
          const begun = metrics.offers.find((e) => e.wp === w[cur]?.id);
          if (begun) begun.began ??= m.steps;
        }
        if (!ready || active || blocked === id) pending = undefined;
        else {
          if (pending?.id !== id || pending.key !== key) {
            pending = { id, key, shown: m.steps };
            if (main) metrics.signals++;
          }
          if (m.steps - pending.shown >= delay) {
            const cmd = {
              type: "INSERT_AFTER_ACTIVE",
              expected: field,
              position: advice.point,
              after: advice.after,
            };
            const entry = {
              id,
              shown: pending.shown,
              at: m.steps,
              after: advice.after,
              cur,
              reason: advice.reason,
            };
            if (main) entry.skip = reject(id, serial);
            const saved = state;
            state = flightCommand(state, cmd, 3);
            const points = state.currentMission.route.waypoints;
            assert.equal(points.length, w.length + 1);
            assert.equal(state.currentMission.route.activeWaypointIndex, cur);
            entry.wp = points[advice.after + 1].id;
            if (main) {
              starts.set(entry, [saved, state]);
              metrics.offers.push(entry);
            }
            choose.inserted(advice.after + 1);
            serial++;
            applied = advice;
            pending = undefined;
          }
        }
        act(tick);
      }
    }

    play();
    const outcome = result(state.currentMission);
    // 仅对胜负翻转的建议补跑冻结后续编辑的两条分支，区分独立复现与后续操作影响。
    for (const [e, pair] of starts) {
      if (e.skip.win === outcome.win) continue;
      e.fixed = pair.map((run) => {
        while (run.currentMission.status === "RUNNING") run = api.gameReducer(run, tick);
        return result(run.currentMission).win;
      });
    }
    act({ type: "RETURN_CAMPAIGN" });
    return { node: m.node, stage: m.stage, retry, ...outcome, ...metrics };
  }

  for (let stage = 0; stage < 4; stage++) {
    const nodes = state.campaign.nodes.filter((n) => n.layer === stage);
    const ratings = stage < 3 ? nodes.map((n) => rankNode(state, n)) : [0];
    const history = [];
    for (let retry = 0; retry < 2; retry++) {
      const pick = ratings.indexOf(Math.min(...ratings));
      const node = nodes[pick];
      const t = fly(node, retry, history.filter((id) => id === node.id).length);
      attempts.push(t);
      if (t.win) {
        cleared++;
        break;
      }
      history.push(node.id);
      ratings[pick] += t.hit ? 105 : 380;
    }
    if (cleared !== stage + 1) break;
  }
  assert.equal(cleared === 4, state.status === "VICTORY");
  return { ...sample, cleared, attempts };
}
parentPort.on("message", (sample) => parentPort.postMessage(campaign(sample)));
