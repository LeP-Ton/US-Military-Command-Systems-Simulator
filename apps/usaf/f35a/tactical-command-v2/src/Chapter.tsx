import { coastNames } from "@usaf/sim-core";
import { FleetPicker, patrolFor } from "@usaf/fleet";
import { useMemo, useState } from "react";
import { useEdition } from "@usaf/tactical-v2/edition";
import {
  AirCampaignNetwork, CarrierStatus, CollapsibleSection, MissionControls, MissionTutorial,
  ObjectivePanel, baseArea, createSortie, hasTotalIntel, missionEffectKey, playable,
  useBattleClock, useFleetCampaign, useI18n, useMissionTutorial, type MissionSession,
} from "@usaf/tactical";
import { FleetTerminal, type FleetTacticalView } from "@usaf/tactical-v2/fleet";
import "@usaf/tactical/styles.css";
import "@usaf/tactical-v2/styles.css";
import {
  canDispatch, confirmRoutes, dispatchableFrames, editRoute, endMission, enemyFor, fleetAlarm, freshCampaign,
  carrierAt, frameIds, networkFor, objectiveView, planFor, prepare, previewOperation, tick, type FrameId, type MissionId, type Operation,
} from "./game";
import { restoreCampaign } from "./persistence";

export function F35AChapter() {
  return <FleetChapter />;
}

export function FleetChapter({ carrier = false }: { carrier?: boolean }) {
  const model = carrier ? "F-35B" : "F-35A";
  const { generation } = useEdition();
  const prefix = (carrier ? "usmc:f35b-coast-v" : "usaf:f35a-v") + generation;
  const { copy, language } = useI18n();
  const debug = useMemo(() => import.meta.env.DEV && new URLSearchParams(window.location.search).get("ai-debug") === "1", []);
  const tutorial = useMissionTutorial(prefix + ":mission-tutorial:v1");
  const [state, setState] = useFleetCampaign(prefix + ":campaign",
    () => freshCampaign(undefined, carrier), value => restoreCampaign(value, carrier));
  const { completed, failed, rules, legacyStages, operation: active } = state;
  const network = useMemo(() => networkFor({ completed, failed, legacyStages, rules }), [completed, failed, legacyStages, rules]);
  const nextMission = network.nodes.find(playable)?.id ?? "final";
  const [selected, setSelected] = useState<MissionId>(active?.mission ?? state.result?.mission ?? nextMission);
  const [aircraftId, setAircraftId] = useState<FrameId>(active?.frames[0].id ?? state.roster[0]);
  const [inspection, setInspection] = useState<Operation>();
  const [replay, setReplay] = useState<MissionId>();
  const result = !active && !state.result?.dismissed ? state.result : null;
  const op = active ?? inspection ?? (replay ? state.debriefs[replay]
    : result && (result.snapshot ?? state.debriefs[result.mission]));
  const running = active?.status === "running";
  const simulation = useBattleClock(running, setState, (current, dt) => tick(current, dt));
  const strength = state.roster.length + "/" + frameIds.length;
  const zh = language === "zh";
  const preview = useMemo(() => op ? undefined : state.debriefs[selected] ?? previewOperation(state, selected), [op, state, selected]);
  const layout = (op ?? preview)?.battlefield.coastLayout;
  const coastTitle = layout ? coastNames[layout][language === "zh" ? 0 : 1] : language === "zh" ? "滨海" : "Littoral";
  const subtitle = carrier
    ? (zh ? `美国海军陆战队 // ${coastTitle} · 机队 ` : `USMC // ${coastTitle} · FLEET `) + strength
    : op || completed.includes("final")
    ? (zh ? "美国空军 // 河谷战场" : "U.S. AIR FORCE // VALLEY")
    : (zh ? "河谷战场 // 机队编制 " : "VALLEY // FLEET ") + strength;

  function returnToNetwork() {
    if (result?.success) setSelected(nextMission);
    setInspection(undefined);
    setReplay(undefined);
    setState((current) => current.operation?.status === "running" ? endMission(current)
      : { ...current, operation: null, result: null });
  }

  let view: FleetTacticalView | undefined;
  const dispatchable = active ? dispatchableFrames(active) : [];
  if (op) {
    const node = network.nodes.find((item) => item.id === op.mission)!;
    const frame = op.frames.find(({ id }) => id === aircraftId) ?? op.frames[0];
    const planning = active?.status === "planning";
    const airborne = op.frames.filter((item) => item.flight).length;
    const targets = objectiveView(op);
    const awaitingRecovery = running && targets.every((item) => item.destroyed);
    const ready = active && frame.phase === "ready" && !awaitingRecovery;
    const flight = frame.flight ?? createSortie(planFor(frame), model);
    const recovery = baseArea(op.origin);
    const finished = Boolean(result || replay);
    const mission: MissionSession = {
      ...op.battlefield,
      status: finished ? (replay || result?.success ? "SUCCESS" : "FAILED") : frame.flight ? "RUNNING" : "PLANNING",
      aircraft: finished || frame.phase === "lost" ? frame.parked ?? flight.aircraft : flight.aircraft,
      engagement: flight.engagement,
      route: finished || frame.phase === "lost" ? frame.lastRoute ?? flight.route : flight.route,
      extractionArea: recovery,
    };
    const picker = <FleetPicker frames={op.frames} selected={frame.id} onSelect={setAircraftId}
      isPlanned={planning ? canDispatch : undefined} threat={(item) => item.flight?.engagement.stage} />;
    const intel = hasTotalIntel(op.intelTier);
    view = {
      mission,
      alarmStage: running ? fleetAlarm(op) : undefined,
      overlay: {
        carrierHeading: carrier ? carrierAt(mission).heading : undefined,
        patrol: planning && mission.coastLayout ? patrolFor(mission.seed, mission.coastLayout, mission.coastVersion ?? 1).points : undefined,
        aircraftLabel: model, baseLabel: copy.fleet.base, selectedAircraftId: frame.id,
        aircraft: op.frames.filter(({ phase }) => finished || phase !== "lost").map((item) => ({
          id: item.id, active: finished || Boolean(item.flight),
          state: item.flight?.aircraft ?? item.parked ?? createSortie(planFor(item), model).aircraft,
        })),
        targets: targets.map((item) => ({ ...item, label: item.id + " · " + op.integrity[item.id] + "/" + item.integrity })),
        bases: [{ id: "home", label: copy.fleet.base, area: recovery, available: true }],
      },
      selectAircraft: (id) => setAircraftId(id as FrameId),
      flightTelemetry: { airborne: Boolean(frame.flight), elapsedMs: frame.flight?.elapsedMs },
      showBelief: inspection ? intel : (intel || debug) && state.fullView,
      onClosePreview: inspection ? () => setInspection(undefined) : undefined,
      canUseAiDebug: intel || debug,
      toggleBelief: () => setState((current) => ({ ...current, fullView: !current.fullView })),
      readOnly: Boolean(inspection || finished || (!frame.flight && !ready)),
      dispatch: (action) => setState((current) => editRoute(current, frame.id, action)),
      debrief: replay ? {
        record: { nodeId: node.code, completedAt: mission.elapsedMs, intelAccessTier: op.intelTier, mission },
        picker, onClose: returnToNetwork,
      } : undefined,
      controls: <>
        <MissionControls missionType={node.type} status={running && !ready && airborne ? "RUNNING" : mission.status}
          running={running} onReturn={returnToNetwork} canConfirm={dispatchable.length > 0}
          onConfirm={active ? () => setState(current => confirmRoutes(current)) : undefined}
          onOpenDebrief={result?.success ? () => setReplay(op.mission) : undefined}>
          {result && <p className="fleet-result">{copy.fleet.recoveries} {result.recoveries} · {copy.fleet.losses} {result.losses}</p>}
          {result && !completed.includes("final") && <p className="hint">
            {result.reinforcement && <>{zh ? "补入 " : "Replacement "}{result.reinforcement} · </>}
            {result.success ? (zh ? "下关编制 " : "Next fleet ") : (zh ? "重试编制 " : "Retry fleet ")}{strength}
          </p>}
          {result?.success && <p className="hint">{copy.campaign.effect[missionEffectKey(network.nodes, node)]}{copy.common.sentencePeriod}</p>}
          {dispatchable.length > 0 && <p className="hint">{copy.fleet.confirmed} · {dispatchable.map((item) => item.id).join(", ")}</p>}
        </MissionControls>
        <CollapsibleSection title={copy.fleet.status} meta={finished ? op.frames.length
          : (planning ? copy.fleet.planned + " " + dispatchable.length : copy.fleet.airborne + " " + airborne) + "/" + op.frames.length}>
          {picker}
          {carrier && <CarrierStatus position={op.origin} />}
          {awaitingRecovery && <p className="hint">{copy.fleet.awaitingRecovery}</p>}
          {running && frame.phase === "lost" && !airborne && <p className="hint">{copy.fleet.selectReady}</p>}
        </CollapsibleSection>
        <ObjectivePanel mission={mission} lost={frame.phase === "lost"}
          targets={targets.map((item) => ({
            id: item.id, title: item.title[language === "zh" ? 0 : 1],
            position: item.position, remaining: op.integrity[item.id], total: item.integrity,
          }))} />
      </>,
    };
  }

  return <>
    <FleetTerminal chapter={model} subtitle={subtitle} seed={state.seed} running={running}
      simulation={simulation} view={view} onTutorial={tutorial.start} onReset={(seed) => {
        if ((completed.length || failed.length || state.result) && !window.confirm(copy.fleet.restart)) return;
        const fresh = freshCampaign(seed || "LIGHTNING", carrier);
        setState(fresh);
        setInspection(undefined);
        setReplay(undefined);
        setSelected("survey");
        setAircraftId(fresh.roster[0]);
      }}
      network={preview && <AirCampaignNetwork nodes={network.nodes} edges={network.edges} enemy={enemyFor(state)}
        status={completed.includes("final") ? "VICTORY" : "ACTIVE"} selectedId={selected}
        onSelect={(id) => setSelected(id as MissionId)} preview={preview.battlefield}
        onLaunch={() => { setAircraftId(state.roster[0]); setState((current) => prepare(current, selected)); }}
        onPreview={() => { setAircraftId(preview.frames[0].id); setInspection(preview); }}
        onDebrief={state.debriefs[selected] ? () => {
          setAircraftId(preview.frames.find((frame) => frame.sorties)?.id ?? preview.frames[0].id);
          setReplay(selected);
        } : undefined}
      />} />
    {tutorial.active && <MissionTutorial key={tutorial.session} mission={view?.mission} fleetReady={dispatchable.length > 0}
      context={replay ? "DEBRIEF" : inspection ? "INTELLIGENCE" : result ? "RESULT"
        : running ? "RUNNING" : active ? "PLANNING" : "CAMPAIGN"}
      onDismiss={tutorial.onDismiss} onComplete={tutorial.onComplete} />}
  </>;
}
