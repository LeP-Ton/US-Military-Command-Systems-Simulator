import { FleetPicker } from "@usaf/fleet";
import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Caption } from "@usaf/sim-core";
import {
  CampaignNetwork, EnemyEffects, CollapsibleSection, FleetTerminal, I18nProvider, ViewportScaler, baseArea, createFlightPlan, createSortie,
  editFlightPlan, playable, getIntelAccessTier, hasTotalIntel, IntelAccessIndicator, MissionBriefing, missionEffectKey, missionPreview, useBattleClock, useFleetCampaign, useI18n,
} from "@usaf/tactical";
import type { FleetTacticalView } from "@usaf/tactical";
import "@usaf/tactical/styles.css";
import {
  available, baseIds, campaignStatus, capacityUsed, dispatch, editAirborneRoute, endAction,
  freshCampaign, healthOf, battlefieldFor, missionSeed, missionFor, networkFor, remainingStages, objectiveView, prepare, reassignRecovery, recoveryAvailable,
  restoreCampaign, executeSupport, supportAvailable, enemyFor, secondsLeft, sites, start, tick, updateDraft,
} from "./game";
import { closureThreshold } from "./baseSupport";
import type { BaseId, DeploymentDraft, MissionId } from "./game";

const chapterTitle: Caption = ["F-35B 战术指挥系统", "F-35B Tactical Command System"];
// 旧版存档使用空军前缀，迁移军种时保留原键以便续玩。
const saveKey = "usaf:f35b:campaign";

function App() {
  const { copy, language } = useI18n();
  const t = (zh: string, en: string) => language === "zh" ? zh : en;
  const label = (caption: Caption) => t(...caption);
  const [state, setState] = useFleetCampaign(saveKey, freshCampaign, restoreCampaign);
  const network = networkFor(state);
  const nextMission = network.nodes.find(playable)?.id ?? "final";
  const [selected, setSelected] = useState<MissionId>(state.action?.mission ?? state.deployment?.mission ?? nextMission);
  const [aircraftId, setAircraftId] = useState(state.deployment?.aircraftId ?? "B-01");
  const [support, setSupport] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [speed, setSpeed] = useState(8);
  const { action, deployment } = state;
  const result = !action && !deployment && state.result?.snapshot && !state.result.dismissed ? state.result : null;
  const activeScreen = Boolean(action || deployment || result || inspecting);
  const mission = missionFor(action?.mission ?? deployment?.mission ?? result?.mission ?? selected);
  const status = campaignStatus(state);
  const running = Boolean(action);
  const tier = getIntelAccessTier(network);
  const battlefield = useMemo(
    () => action?.battlefield ?? result?.snapshot?.battlefield ??
      (deployment || inspecting ? battlefieldFor(state, mission.id) : undefined),
    [action, result, deployment, inspecting, state, mission.id],
  );
  const preview = useMemo(() => missionPreview(missionSeed(state.seed, mission.id)), [state.seed, mission.id]);
  useBattleClock(running, speed, setState, tick);

  function selectAircraft(id: string) {
    setAircraftId(id);
    setState((current) => current.deployment && current.deployment.aircraftId !== id
      ? { ...current, deployment: { ...current.deployment, aircraftId: id } }
      : current);
  }

  const targets = objectiveView(state, mission.id);
  const nodes = network.nodes.map((node) => ({
    ...node, label: copy.enums.missionType[node.type],
    status: status === "lost" && playable(node) ? "LOCKED" as const : node.status,
  }));
  const selectedNode = nodes.find((node) => node.id === selected) ?? nodes[0];
  const currentNode = nodes.find((node) => node.id === mission.id);
  const effect = currentNode
    ? copy.campaign.effect[missionEffectKey(nodes, currentNode)] + copy.common.sentencePeriod
    : t("保留实际转场和到货记录。", "Transfers and deliveries retained.");
  const spare = state.windowLimit - state.used - remainingStages(state);
  const basePanel = <div>
    {baseIds.map((id) => {
      const base = state.bases[id];
      const delivering = id === "rear" ? 0 : state.deliveries[id];
      const restricted = action ? action.restricted.includes(id) : base.activity >= closureThreshold;
      const order = !base.active ? "deploy" : !base.linked ? "connect" : "ship";
      return <div key={id} className="fleet-facility">
        <strong>{label(sites[id].title)}{base.linked && t(" · 已通联", " · LINKED")}</strong>
        <span>{base.active ? t("驻机与预约", "PARKED + RESERVED") + " " + capacityUsed(state, id) + "/" + sites[id].capacity
          + " · " + t("库存", "STOCK") + " " + base.stock + " · " + t("整备位", "BAYS") + " " + base.bays
          : t("待启用", "CLOSED")}</span>
        {restricted && <span>{action ? t("当前整备受限", "SERVICE RESTRICTED") : t("下次行动整备受限", "SERVICE RESTRICTED NEXT WINDOW")}</span>}
        {delivering > 0 && <span>{t("待到货", "SCHEDULED")} {delivering}</span>}
        {!activeScreen && id !== "rear" && <button type="button" className="secondary-button"
          disabled={!supportAvailable(state, id, order)}
          onClick={() => setState((current) => executeSupport(current, id, order))}>
          {order === "deploy" ? t("启用基地 · 1 时段 / 调入 2 包", "Open base · 1 window / move 2 packs")
            : order === "connect" ? t("建立补给线 · 1 时段", "Establish supply link · 1 window")
            : t("后方预拨 1 包 · 下个时段到货", "Send 1 pack · arrives next window")}
        </button>}
      </div>;
    })}
  </div>;

  let view: FleetTacticalView | undefined;
  if (battlefield && activeScreen) {
    const frame = state.frames.find(({ id }) => id === (deployment?.aircraftId ?? aircraftId)) ?? state.frames[0];
    const draft = deployment?.drafts[frame.id];
    const saveDraft = (next: DeploymentDraft) => setState((current) => updateDraft(current, frame.id, next));
    const liveTargets = targets.filter((object) => !object.destroyed);
    const reviewTarget = liveTargets.length === 0 && !action?.returned ? targets[0] : undefined;
    const choices = reviewTarget ? [reviewTarget] : liveTargets;
    const target = draft?.target ?? choices[0]?.id ?? "";
    const targetAvailable = !target || choices.some(({ id }) => id === target);
    const designated = targets.find((item) => item.id === (frame.flight?.objective ?? target));
    const preferred = frame.base;
    const validBase = (id: BaseId) => recoveryAvailable(state, frame, id) &&
      (Boolean(target) || (id !== frame.base && state.bases[id].active));
    const recovery = draft?.recovery ?? [preferred, ...baseIds].find(validBase);
    const recoveryAvailableNow = recovery !== undefined && validBase(recovery);
    const destination = frame.flight?.recovery ?? recovery ?? frame.base;
    const defaultRoute = createFlightPlan(sites[frame.base].point, designated?.point, sites[destination].point);
    const planned = draft?.route ?? defaultRoute;
    const sortie = frame.flight?.sortie ?? createSortie(planned);
    const canDispatch = !inspecting && !result && !action?.ending && frame.phase === "ready" && !frame.flight && targetAvailable && recoveryAvailableNow;
    const editable = !result && !action?.ending && (Boolean(frame.flight) || canDispatch);
    const scaleClock = action ? Math.ceil(secondsLeft(action)) : undefined;
    view = {
      mission: {
        ...battlefield, status: result ? result.success ? "SUCCESS" : "FAILED" : frame.flight ? "RUNNING" : "PLANNING",
        aircraft: frame.parked ?? sortie.aircraft, route: result ? frame.lastRoute ?? sortie.route : sortie.route, engagement: sortie.engagement,
        target: designated ?? targets[0] ?? battlefield.target, extractionArea: baseArea(sites[destination].point),
      },
      overlay: {
        aircraftLabel: "F-35B", baseLabel: t("起降基地", "AIR BASE"), selectedAircraftId: frame.id,
        aircraft: state.frames.filter(({ phase }) => phase !== "lost").map((item) => ({
          id: item.id, active: Boolean(item.flight),
          state: item.flight?.sortie.aircraft ?? item.parked ?? createSortie(createFlightPlan(sites[item.base].point, undefined, sites[item.base].point)).aircraft,
        })),
        bases: baseIds.map((id) => ({
          id, label: id === "rear" ? t("后方", "MAIN") : id === "east" ? t("东基地", "EAST") : t("西基地", "WEST"),
          area: baseArea(sites[id].point), available: state.bases[id].active,
        })),
        targets: targets.map((object) => ({ ...object, label: object.id + " · " + healthOf(state, mission.id, object) + "/" + object.strength })),
        supplyLines: baseIds.filter((id) => state.bases[id].linked).map((id) => ({ from: sites.rear.point, to: sites[id].point })),
      },
      selectAircraft, readOnly: !editable,
      showBelief: hasTotalIntel(tier) && (inspecting || state.fullView),
      canUseAiDebug: hasTotalIntel(tier),
      toggleBelief: () => setState((current) => ({ ...current, fullView: !current.fullView })),
      onClosePreview: inspecting ? () => setInspecting(false) : undefined,
      flightTelemetry: { airborne: Boolean(frame.flight), elapsedMs: frame.flight?.sortie.elapsedMs },
      dispatch: (command) => {
        if (!editable) return;
        if (frame.flight) setState((current) => editAirborneRoute(current, frame.id, command));
        else setState((current) => {
          const route = current.deployment?.drafts[frame.id]?.route ?? planned;
          return updateDraft(current, frame.id, {
            target, recovery,
            route: command.type === "RESET" ? undefined : editFlightPlan(route, command, false),
          });
        });
      },
      controls: <>
        <section className="panel-section mission-status">
          <span className="section-kicker">{copy.control.kicker}</span><h2>{currentNode?.label ?? t("部署调整", "Redeploy")}</h2>
          {result && <p role="status" className="fleet-result">{result.success ? t("行动完成", "Operation complete") : t("行动未完成，进展已保留", "Operation incomplete. Progress retained.")}</p>}
          {scaleClock !== undefined && <p className="hint">{t("剩余行动时间", "WINDOW REMAINING")} {scaleClock} {copy.common.secondsUnit}</p>}
          {result?.success && <p className="hint">{effect}</p>}
          <div className="button-row">
            {!running && <button className="primary-button return-network-button" type="button"
              onClick={() => {
                if (result?.success || mission.id === "redeploy") setSelected(nextMission);
                setState((current) => current.action ? current : {
                  ...current, deployment: undefined, result: current.result && { ...current.result, dismissed: true },
                });
              }}>{copy.control.returnNetwork}</button>}
            {!running && !result && <button className="secondary-button" type="button" onClick={() => setState((current) => start(current, mission.id))}>
              {t("开启行动窗口", "OPEN OPERATION WINDOW")}</button>}
            {running && <button className="secondary-button" type="button" disabled={action?.ending}
              onClick={() => setState(endAction)}>{t("结束行动并回收", "END WINDOW AND RECOVER")}</button>}
          </div>
        </section>
        <CollapsibleSection title={t("机队部署", "FLEET DEPLOYMENT")} meta={state.frames.filter(({ flight }) => flight).length + "/" + state.frames.length}>
          <FleetPicker frames={state.frames} selected={frame.id} onSelect={selectAircraft} />
          <p className="hint">{label(sites[frame.flight?.origin ?? frame.base].title)}</p>
          {!result && frame.flight && <div className="fleet-form"><label>{t("改派回收基地", "CHANGE RECOVERY BASE")}
            <select value={frame.flight.recovery} onChange={(event) => {
              const to = event.currentTarget.value as BaseId;
              setState((current) => reassignRecovery(current, frame.id, to));
            }}>
              {baseIds.map((id) => <option key={id} value={id}
                disabled={id !== frame.flight?.recovery && (!state.bases[id].active || !recoveryAvailable(state, frame, id))}>
                {label(sites[id].title)}</option>)}
            </select>
          </label></div>}
          {!result && !frame.flight && frame.phase === "ready" && <div className="fleet-form">
            <label>{t("行动目标", "OBJECTIVE")}<select value={target}
              onChange={(event) => saveDraft({ target: event.currentTarget.value, recovery: draft?.recovery })}>
              {choices.map((object) => <option key={object.id} value={object.id}>{label(object.title)}</option>)}
              {!targetAvailable && <option value={target} disabled>{designated ? label(designated.title) : target}</option>}
              <option value="">{t("仅转场", "TRANSFER ONLY")}</option>
            </select></label>
            {!targetAvailable && <p className="hint" role="status">{t("原定目标已完成，请选择新目标。", "Objective completed. Choose a new assignment.")}</p>}
            <label>{t("回收基地", "RECOVERY BASE")}<select value={recovery ?? ""}
              onChange={(event) => saveDraft({ target, recovery: event.currentTarget.value as BaseId })}>
              {!recovery && <option value="">{t("无可用回收位", "NO RECOVERY SLOT")}</option>}
              {baseIds.map((id) => <option key={id} value={id} disabled={!validBase(id)}>
                {label(sites[id].title)}</option>)}
            </select></label>
            {recovery && !recoveryAvailableNow && <p className="hint" role="status">{t("原定回收基地当前不可用。", "Planned recovery base unavailable.")}</p>}
            <button className="primary-button" type="button" disabled={!canDispatch} onClick={() => {
              if (!recovery) return;
              setState((current) => {
                const started = current.action ? current : start(current, mission.id);
                const dispatched = dispatch(started, frame.id, target, recovery, planned);
                return dispatched === started ? current : dispatched;
              });
            }}>{t("派遣 ", "DISPATCH ") + frame.id}</button>
            <button className="secondary-button" type="button" disabled={!editable}
              onClick={() => saveDraft({ target, recovery })}>{copy.control.resetRoute}</button>
          </div>}
          {frame.phase === "waiting" && state.bases[frame.base].stock === 0 && <p className="hint">{t("当地暂无保障包", "NO LOCAL SERVICE PACKS")}</p>}
        </CollapsibleSection>
      </>,
      telemetry: <CollapsibleSection title={t("基地与保障", "BASES AND SERVICE")}>{basePanel}</CollapsibleSection>,
    };
  }

  return <FleetTerminal chapter="F-35B" subtitle={t("美国海军陆战队 · 前进基地指挥", "U.S. MARINE CORPS · FORWARD BASE COMMAND")}
    seed={state.seed} running={running} speed={speed} onSpeed={setSpeed} view={view} onReset={(seed) => {
      if (state.used && !window.confirm(t("开始新的行动序列？", "Start a new campaign?"))) return;
      setState(freshCampaign(seed || "CROSSWIND"));
      setInspecting(false);
      setAircraftId("B-01");
      setSelected("east-open");
      setSupport(false);
    }} network={<CampaignNetwork nodes={nodes} edges={network.edges} selectedId={selected} onSelect={(id) => { setSupport(false); setSelected(id as MissionId); }}
      resources={<>
        <IntelAccessIndicator tier={tier} />
        <EnemyEffects enemy={enemyFor(state)} />
        <span>{t("剩余行动时段", "WINDOWS REMAINING")} <strong>{state.windowLimit - state.used}/{state.windowLimit}</strong></span>
        <span>{t("剩余阶段", "STAGES LEFT")} <strong>{remainingStages(state)}</strong></span>
        <span>{t("后方保障包", "MAIN BASE PACKS")} <strong>{state.bases.rear.stock}</strong></span>
        {status !== "running" && <span>{status === "won" ? t("战役完成", "CAMPAIGN COMPLETE") : t("战役终止", "CAMPAIGN ENDED")}</span>}
      </>}
      preview={<>
        <div className="fleet-pick campaign-tabs">
          <button type="button" aria-pressed={!support} onClick={() => setSupport(false)}>{t("作战任务", "MISSIONS")}</button>
          <button type="button" aria-pressed={support} onClick={() => setSupport(true)}>{t("基地保障", "BASE SUPPORT")}</button>
        </div>
        {status === "lost" && <p role="status">{state.frames.every((item) => item.phase === "lost")
          ? t("机队全部损失。", "All aircraft lost.")
          : t("剩余时段不足以完成所有阶段。", "Too few windows to finish the remaining stages.")}</p>}
        {!support ? <>
          <MissionBriefing nodes={nodes} selected={selectedNode} code={selectedNode.code} preview={preview} />
          <button className="primary-button" type="button"
            disabled={selectedNode.status !== "LOCKED" && !available(state, selected)}
            onClick={() => {
              if (selectedNode.status === "LOCKED") setInspecting(true);
              else setState((current) => prepare(current, selected));
            }}>{selectedNode.status === "COMPLETED" ? copy.campaign.missionCompleted
              : selectedNode.status === "LOCKED" ? copy.campaign.previewMission : copy.campaign.planMission}</button>
        </> : <>
          <span className="section-kicker">{t("富余时段", "SPARE WINDOWS")} · {Math.max(0, spare)}</span>
          {basePanel}
          <button type="button" className="secondary-button redeploy" title={t("使用一个行动时段转移驻机或接收预拨物资。", "Spend one window to move aircraft or receive scheduled supplies.")}
            disabled={!available(state, "redeploy")} onClick={() => setState((current) => prepare(current, "redeploy"))}>
            {t("转场与待运 · 1 时段", "Transfer or wait · 1 window")}
          </button>
          {state.log[0] && <p role="status">{label(state.log[0])}</p>}
          <p>{t("启用、开线和转场只占用富余时段。基地休整一个时段后解除整备限制。",
            "Opening, linking and transfers use spare windows. One idle window clears service restrictions.")}</p>
        </>}
      </>}
    />} />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><I18nProvider chapterTitle={chapterTitle}><ViewportScaler responsive><App /></ViewportScaler></I18nProvider></StrictMode>);
