import { FleetPicker } from "@usaf/fleet";
import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Caption } from "@usaf/sim-core";
import {
  CampaignNetwork, EnemyEffects, CollapsibleSection, ReturnNetworkButton, FleetTerminal, I18nProvider, ViewportScaler, baseArea, createSortie,
  getIntelAccessTier, hasTotalIntel, IntelAccessIndicator, MissionBriefing, MissionControlHeader, missionEffectKey, missionPreview,
  playable, useBattleClock, useFleetCampaign, useI18n,
} from "@usaf/tactical";
import type { FleetTacticalView } from "@usaf/tactical";
import "@usaf/tactical/styles.css";
import {
  available, canDispatch, confirmRoutes, dispatchableFrames, editRoute, enemyFor, freshCampaign, home, missionSeed, networkFor,
  objectiveView, planFor, prepare, previewOperation, endMission, hasRoute, model, restoreCampaign, tick,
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
  const active = state.operation;
  const result = !active && state.result?.snapshot && !state.result.dismissed ? state.result : null;
  const op = active ?? result?.snapshot ?? inspection;
  const running = Boolean(active && active.status !== "planning");
  const simulation = useBattleClock(running, setState, tick);

  const tier = getIntelAccessTier(network);
  const nodes = network.nodes.map((node) => ({ ...node, label: copy.enums.missionType[node.type] }));
  const mission = nodes.find((node) => node.id === (op?.mission ?? selected)) ?? nodes[0];
  const preview = useMemo(() => missionPreview(missionSeed(state.seed, mission.id)), [state.seed, mission.id]);
  let view: FleetTacticalView | undefined;
  if (op) {
    const frame = op.frames.find(({ id }) => id === aircraftId) ?? op.frames[0];
    const planning = active?.status === "planning";
    const dispatchable = dispatchableFrames(op);
    const airborneCount = op.frames.filter((item) => item.flight).length;
    const count = planning ? dispatchable.length : airborneCount;
    const tactical = frame.flight ?? createSortie(planFor(frame), model);
    const targets = objectiveView(op);
    const awaitingRecovery = running && targets.every((item) => item.destroyed);
    const ready = active && frame.phase === "ready" && !awaitingRecovery;
    const recovery = baseArea(home);
    const selectedMode = result
      ? (result.success ? "SUCCESS" : "FAILED")
      : (frame.flight ? "RUNNING" : "PLANNING");
    // 待命机可单独规划。目标清空或选中损失飞机时，跟随仍在空中的机群显示执行状态。
    const controlStatus = running && !ready && airborneCount > 0 ? "RUNNING" : selectedMode;
    view = {
      mission: {
        ...op.battlefield,
        status: selectedMode,
        aircraft: !result && frame.phase === "ready" ? tactical.aircraft : frame.parked ?? tactical.aircraft,
        engagement: tactical.engagement, route: result ? frame.lastRoute ?? tactical.route : tactical.route,
        extractionArea: recovery,
      },
      overlay: {
        aircraftLabel: model, baseLabel: t("回收基地", "RECOVERY BASE"), selectedAircraftId: frame.id,
        aircraft: op.frames.filter(({ phase }) => phase !== "lost").map((item) => ({
          id: item.id, active: Boolean(item.flight), state: item.flight?.aircraft ?? item.parked ?? createSortie(planFor(item), model).aircraft,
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
      readOnly: Boolean(inspection || result || (!frame.flight && !ready)),
      dispatch: (action) => setState((current) => editRoute(current, frame.id, action)),
      controls: <>
        <section className="panel-section mission-status">
          <MissionControlHeader missionType={mission.type} status={controlStatus} />
          {result && <p className="fleet-result">
            {t("回收", "Recoveries")} {result.recoveries}{" · "}{t("损失", "Losses")} {result.losses}</p>}
          {result?.success && <p className="hint">{copy.campaign.effect[missionEffectKey(nodes, mission)]}{copy.common.sentencePeriod}</p>}
          <div className="button-row">
            <ReturnNetworkButton running={running} onReturn={() => {
              if (result?.success) setSelected(nextMission);
              setState((current) => current.operation?.status === "running" ? endMission(current) : {
                ...current, operation: null, result: current.result && { ...current.result, dismissed: true },
              });
            }} />
            {active && <button className="primary-button" type="button" disabled={!dispatchable.length}
              onClick={() => setState(confirmRoutes)}>{copy.control.confirmRoute}</button>}
          </div>
          {active && dispatchable.length > 0 && <p className="hint">
            {t("确认后出动", "Launch on confirmation")} · {dispatchable.map((item) => item.id).join(", ")}
          </p>}
        </section>
        <CollapsibleSection title={planning ? t("航线规划", "ROUTE PLANNING") : t("机群状态", "FLEET STATUS")} meta={count + "/" + op.frames.length}>
          <FleetPicker frames={op.frames} selected={frame.id} onSelect={setAircraftId}
            isPlanned={planning ? canDispatch : undefined} />
          {awaitingRecovery && <p className="hint">{t("目标已全部摧毁，等待在空飞机返航。", "All objectives destroyed. Awaiting recovery.")}</p>}
          {ready && !hasRoute(frame) && <p className="hint">{t("点击地图设置导航航点。", "Click the map to add waypoints.")}</p>}
          {running && frame.phase === "lost" && !airborneCount &&
            <p className="hint">{t("等待出动指令。请选择待命飞机。", "Awaiting orders. Select a ready aircraft.")}</p>}
        </CollapsibleSection>
      </>,
      telemetry: <CollapsibleSection title={t("目标进度", "OBJECTIVES")}>
        {targets.map((item) => <div className="fleet-objective" key={item.id}>
          <strong>{item.id} · {label(item.title)}</strong><span>{t("剩余耐久", "INTEGRITY")} {op.integrity[item.id]}/{item.integrity}</span>
        </div>)}
      </CollapsibleSection>,
    };
  }

  return <FleetTerminal chapter={model} subtitle={t("美国空军 · 机群出动指挥", "U.S. AIR FORCE · SORTIE COMMAND")}
    seed={state.seed} running={running} simulation={simulation} view={view} onReset={(seed) => {
      if ((state.completed.length || state.result) && !window.confirm(t("开始新的行动序列？", "Start a new campaign?"))) return;
      setState(freshCampaign(seed || "LIGHTNING"));
      setInspection(undefined);
      setSelected("survey");
    }} network={<CampaignNetwork nodes={nodes} edges={network.edges} selectedId={selected} onSelect={(id) => setSelected(id as MissionId)}
      resources={<>
        <IntelAccessIndicator tier={tier} />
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
