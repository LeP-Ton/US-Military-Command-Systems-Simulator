import { FleetPicker } from "@usaf/fleet";
import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Caption } from "@usaf/sim-core";
import {
  CampaignNetwork, EnemyEffects, CollapsibleSection, FleetTerminal, I18nProvider, ViewportScaler, baseArea, createSortie,
  getIntelAccessTier, hasTotalIntel, IntelAccessIndicator, MissionBriefing, missionEffectKey, missionPreview,
  playable, useBattleClock, useFleetCampaign, useI18n,
} from "@usaf/tactical";
import type { FleetTacticalView } from "@usaf/tactical";
import "@usaf/tactical/styles.css";
import {
  available, editRoute, enemyFor, serviceBays, freshCampaign, home, missionSeed, networkFor, serviceTime, objectiveView, planFor, prepare, previewOperation, recall,
  restoreCampaign, selectedObjective, start, tick, updateOrder,
} from "./game";
import type { FrameId, MissionId } from "./game";

const chapterTitle: Caption = ["F-35A 战术指挥系统", "F-35A Tactical Command System"];
const saveKey = "usaf:f35a:campaign";

function App() {
  const { copy, language } = useI18n();
  const t = (zh: string, en: string) => language === "zh" ? zh : en;
  const label = (caption: Caption) => t(...caption);
  const [state, setState] = useFleetCampaign(saveKey, freshCampaign, restoreCampaign);
  const network = networkFor(state);
  const nextMission = network.nodes.find(playable)?.id ?? "final";
  const [selected, setSelected] = useState<MissionId>(state.operation?.mission ?? nextMission);
  const [aircraftId, setAircraftId] = useState<FrameId>("A-01");
  const [inspection, setInspection] = useState<ReturnType<typeof previewOperation>>();
  const [speed, setSpeed] = useState(8);
  const active = state.operation;
  const result = !active && state.result?.snapshot && !state.result.dismissed ? state.result : null;
  const op = active ?? result?.snapshot ?? inspection;
  const running = Boolean(active && active.status !== "planning");
  useBattleClock(running, speed, setState, tick);

  const tier = getIntelAccessTier(network);
  const nodes = network.nodes.map((node) => ({ ...node, label: copy.enums.missionType[node.type] }));
  const mission = nodes.find((node) => node.id === (op?.mission ?? selected)) ?? nodes[0];
  const preview = useMemo(() => missionPreview(missionSeed(state.seed, mission.id)), [state.seed, mission.id]);
  let view: FleetTacticalView | undefined;
  if (op) {
    const frame = op.frames.find(({ id }) => id === aircraftId) ?? op.frames[0];
    const tactical = frame.flight ?? createSortie(planFor(op, frame));
    const targets = objectiveView(op);
    const target = targets.find(({ id }) => id === (frame.target ?? selectedObjective(op, frame)?.id)) ?? targets[0];
    const recovery = baseArea(home);
    const selectedMode = frame.flight ? "RUNNING" : "PLANNING";
    view = {
      mission: {
        ...op.battlefield,
        status: result ? result.success ? "SUCCESS" : "FAILED" : selectedMode,
        aircraft: frame.parked ?? tactical.aircraft, engagement: tactical.engagement, route: result ? frame.lastRoute ?? tactical.route : tactical.route,
        target, extractionArea: recovery,
      },
      overlay: {
        aircraftLabel: "F-35A", baseLabel: t("回收基地", "RECOVERY BASE"), selectedAircraftId: frame.id,
        aircraft: op.frames.filter(({ phase }) => phase !== "lost").map((item) => ({
          id: item.id, active: Boolean(item.flight), state: item.flight?.aircraft ?? item.parked ?? createSortie(planFor(op, item)).aircraft,
        })),
        targets: targets.map((item) => ({ ...item, label: item.id + " · " + op.integrity[item.id] + "/" + item.integrity })),
        bases: [{ id: "home", label: t("主基地", "HOME BASE"), area: recovery, available: true }],
      },
      selectAircraft: (id) => setAircraftId(id as FrameId),
      flightTelemetry: { airborne: Boolean(frame.flight), elapsedMs: frame.flight?.elapsedMs },
      showBelief: hasTotalIntel(tier) && (Boolean(inspection) || state.fullView),
      onClosePreview: inspection ? () => setInspection(undefined) : undefined,
      canUseAiDebug: hasTotalIntel(tier),
      toggleBelief: () => setState((current) => ({ ...current, fullView: !current.fullView })),
      readOnly: Boolean(inspection || result || active?.status === "recalling" || frame.phase === "lost"),
      dispatch: (action) => setState((current) => editRoute(current, frame.id, action)),
      controls: <>
        <section className="panel-section mission-status">
          <span className="section-kicker">{copy.control.kicker}</span>
          <h2>{mission.label}</h2>
          {result && <p role="status" className="fleet-result">{result.success ? t("任务完成", "Mission complete") : t("任务失败", "Mission failed")}
            {" · "}{t("回收", "Recoveries")} {result.recoveries}{" · "}{t("损失", "Losses")} {result.losses}</p>}
          {result?.success && <p className="hint">{copy.campaign.effect[missionEffectKey(nodes, mission)]}{copy.common.sentencePeriod}</p>}
          <div className="button-row">
            {!running && <button className="primary-button return-network-button" type="button"
              onClick={() => {
                if (result?.success) setSelected(nextMission);
                setState((current) => {
                  if (current.operation && current.operation.status !== "planning") return current;
                  return { ...current, operation: null, result: current.result && { ...current.result, dismissed: true } };
                });
              }}>{copy.control.returnNetwork}</button>}
            {!running && !result && <button className="primary-button" type="button" disabled={!op.frames.some((item) => item.order.repeat)}
              onClick={() => setState((current) => start(current, mission.id))}>{copy.control.confirmRoute}</button>}
            {!running && !result && <button className="secondary-button" type="button"
              onClick={() => setState((current) => editRoute(current, frame.id, { type: "RESET" }))}>{copy.control.resetRoute}</button>}
            {running && <button className="secondary-button" type="button" disabled={op.status === "recalling"}
              onClick={() => setState(recall)}>{t("停止出动并回收", "STOP SORTIES AND RECOVER")}</button>}
          </div>
        </section>
        <CollapsibleSection title={t("出动编组", "FLIGHT ASSIGNMENT")} meta={op.frames.filter(({ flight }) => flight).length + "/" + op.frames.length}>
          <FleetPicker frames={op.frames} selected={frame.id} onSelect={setAircraftId} />
          {!result && frame.phase !== "lost" && <div className="fleet-form">
            <label className="fleet-check"><input type="checkbox" checked={frame.order.repeat} disabled={op.status === "recalling"}
              onChange={(event) => {
                const repeat = event.currentTarget.checked;
                setState((current) => updateOrder(current, frame.id, { repeat }));
              }} />{running ? t("整备后继续出动", "RELAUNCH AFTER SERVICE") : t("编入出动机群", "INCLUDE IN FLIGHT")}</label>
            <label>{t("下一轮目标", "NEXT OBJECTIVE")}<select value={frame.order.target} disabled={op.status === "recalling"}
              onChange={(event) => {
                const targetId = event.currentTarget.value;
                setState((current) => updateOrder(current, frame.id, { target: targetId }));
              }}>
              <option value="">{t("分配剩余目标", "ASSIGN REMAINING")}</option>
              {targets.map((item) => <option key={item.id} value={item.id} disabled={item.destroyed}>{item.id} · {label(item.title)}</option>)}
            </select></label>
          </div>}
          {running && op.status === "running" && !op.frames.some((item) => item.flight || (item.phase === "servicing" && item.order.repeat)) &&
            <p className="hint">{t("等待出动指令。可以重新分配目标或启用待命飞机。", "Awaiting orders. Assign a new objective or activate a standby aircraft.")}</p>}
          <p className="hint">{t("整备席位", "SERVICE BAYS")} {op.frames.filter(({ phase }) => phase === "servicing").length}/{serviceBays}</p>
        </CollapsibleSection>
      </>,
      telemetry: <CollapsibleSection title={t("目标进度", "OBJECTIVES")}>
        {targets.map((item) => <div className="fleet-objective" key={item.id}>
          <strong>{item.id} · {label(item.title)}</strong><span>{t("剩余耐久", "INTEGRITY")} {op.integrity[item.id]}/{item.integrity}</span>
        </div>)}
      </CollapsibleSection>,
    };
  }

  return <FleetTerminal chapter="F-35A" subtitle={t("美国空军 · 机群出动指挥", "U.S. AIR FORCE · SORTIE COMMAND")}
    seed={state.seed} running={running} speed={speed} onSpeed={setSpeed} view={view} onReset={(seed) => {
      if ((state.completed.length || state.result) && !window.confirm(t("开始新的行动序列？", "Start a new campaign?"))) return;
      setState(freshCampaign(seed || "LIGHTNING"));
      setInspection(undefined);
      setSelected("survey");
    }} network={<CampaignNetwork nodes={nodes} edges={network.edges} selectedId={selected} onSelect={(id) => setSelected(id as MissionId)}
      resources={<>
        <IntelAccessIndicator tier={tier} />
        <span>{t("整备席位", "SERVICE BAYS")} <strong>{serviceBays}</strong></span>
        <span>{t("整备用时", "SERVICE TIME")} <strong>{serviceTime} {copy.common.secondsUnit}</strong></span>
        <EnemyEffects enemy={enemyFor(state)} />
        {state.completed.includes("final") && <span>{copy.campaign.networkCompleted}</span>}
      </>}
      preview={<>
        <MissionBriefing nodes={nodes} selected={mission} code={mission.code} preview={preview} />
        <button className="primary-button" type="button" disabled={mission.status !== "LOCKED" && !available(state, selected)} onClick={() => {
          setAircraftId("A-01");
          if (mission.status === "LOCKED") setInspection(previewOperation(state, selected));
          else setState((current) => prepare(current, selected));
        }}>{mission.status === "COMPLETED" ? copy.campaign.missionCompleted
          : mission.status === "LOCKED" ? copy.campaign.previewMission : copy.campaign.planMission}</button>
      </>}
    />} />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><I18nProvider chapterTitle={chapterTitle}><ViewportScaler responsive><App /></ViewportScaler></I18nProvider></StrictMode>);
