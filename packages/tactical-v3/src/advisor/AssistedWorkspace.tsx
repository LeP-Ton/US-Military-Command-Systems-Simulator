import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { MissionWorkspace, type FlightWorkspaceProps } from "@usaf/tactical-v2/f117";
import { useI18n } from "../../../tactical/src/i18n/I18n";
import { simulationToMapPosition } from "../../../tactical/src/domain/mapCoordinates";
import { getRemainingRouteDistance } from "../../../tactical/src/domain/route";
import type { Advice } from "./recommend";
import { acceptedPoint, proposalId } from "../../../tactical-v2/src/game/advisorLeg";
import { assess, secondsUntil, type AdviceState } from "./adviceState";
import { labels, evidence, failureReview, legName, record, wp, type Label, type Note } from "./briefing";
import "./advisor.css";

const preference = "f117-tactical-command-system-v3:advisor";
const text = {
  title: ["AI 辅助指挥", "AI ADVISOR"],
  recent: ["近期告警", "Recent alert"],
  reserve: ["绕行后余量", "Range margin"],
  checking: ["复核后续航段中", "Checking the next leg"],
  changing: ["即将通过航点，暂不改航。", "Waypoint imminent. Hold route."],
  expired: ["原建议已失效，正在复核。", "Suggestion expired. Reviewing."],
  late: ["改航预计晚于来袭倒计时，暂不建议。", "Course change would follow the countdown. No suggestion."],
  holdExit: ["保持原撤离航线。", "Keep the extraction route."],
  locked: ["仅余当前航段，无法改航。", "Final leg active. No editable leg."],
  fuel: ["剩余航程不足以绕行。", "Insufficient range for a detour."],
  shadow: ["利用预计地形遮蔽", "Use estimated terrain cover"],
  coverage: ["减少穿越预估雷达覆盖区", "Reduce estimated radar exposure"],
  weather: ["减少穿越当前减速天气区", "Avoid current weather delays"],
  apply: ["采纳建议", "Apply"],
  later: ["暂缓", "Later"],
  reject: ["拒绝方案", "Reject"],
  skipped: ["已暂缓本次建议", "Deferred"],
  reset: ["恢复已拒绝方案", "Reset rejections"],
  pending: ["等待生效", "Pending"],
  executing: ["执行中", "In progress"],
  preview: ["远段预览", "Outlook"],
  previewTip: ["临近该航段时重新研判。", "Recheck when this leg is next."],
  resume: ["重新研判", "Review"],
  on: ["开启", "On"], off: ["关闭", "Off"],
};

type Proposal = Extract<Advice, { kind: "insert" }>;

function drawPreview(ctx: CanvasRenderingContext2D, scale: number, plan: Proposal) {
  ctx.save();
  ctx.scale(1 / scale, 1 / scale);
  const x = plan.point.x * scale, y = plan.point.y * scale;
  ctx.beginPath();
  ctx.moveTo(plan.from.x * scale, plan.from.y * scale);
  ctx.lineTo(x, y);
  ctx.lineTo(plan.to.x * scale, plan.to.y * scale);
  ctx.setLineDash([7, 5]);
  ctx.strokeStyle = "#071626";
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = "#94e8ff";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.translate(x, y);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = "#071626";
  ctx.fillRect(-5, -5, 10, 10);
  ctx.strokeRect(-5, -5, 10, 10);
  ctx.restore();
}

export function AssistedWorkspace(props: FlightWorkspaceProps) {
  const { language, copy } = useI18n();
  const zh = language === "zh";
  const t = (key: keyof typeof text) => text[key][zh ? 0 : 1];
  const [enabled, setEnabled] = useState(() => {
    try { return localStorage.getItem(preference) !== "off"; } catch { return true; }
  });
  const toggle = () => {
    setEnabled(!enabled);
    try { localStorage.setItem(preference, enabled ? "off" : "on"); } catch { /* 隐私模式仅在本页生效。 */ }
  };
  const { mission } = props;
  const { status, route, elapsedMs: time } = mission;
  const active = route.activeWaypointIndex;
  const planning = status === "PLANNING", flying = status === "RUNNING";
  const ended = !planning && !flying;
  const label = (key: Label) => labels[key][zh ? 0 : 1];
  const panelRef = useRef<HTMLElement>(null);
  const [dismissed, setDismissed] = useState<string>();
  const [rejected, setRejected] = useState<ReadonlySet<string>>(() => new Set());
  const [notes, setNotes] = useState<Note[]>([]);
  const [tab, setTab] = useState<"route" | "log">();
  const [memory, setMemory] = useState<AdviceState>();
  const key = JSON.stringify([mission.seed, status, active, ...route.waypoints.map(w => [w.id, w.position.x, w.position.y])]);
  const inserted = planning ? 1 : active + 1;
  const waiting = acceptedPoint(route, inserted);
  const executing = flying && acceptedPoint(route, active);
  const applied = waiting || executing;
  const frame = enabled && !props.readOnly && !ended ? assess(mission, key, memory, rejected) : undefined;
  const snapshot = frame?.state;
  const review = snapshot?.review;
  const focus = review?.focus;
  const current = review?.legs[0];
  const advice = frame?.advice;
  const outlook = advice?.kind === "preview" ? advice.plan : undefined;
  const offer = advice?.kind === "insert" ? advice : undefined;
  const id = offer && proposalId(route, offer.after, offer.point);
  const skipped = !!id && dismissed === key + id;
  const plan = !review?.issue && !skipped ? offer ?? outlook : undefined;
  const failure = useMemo(() => status === "FAILED" && enabled ? failureReview(mission.events) : undefined,
    [status, enabled, mission.events]);
  const alert = mission.engagement.stage;
  const urgent = flying && (alert === "LOCKED" || alert === "MISSILE_INBOUND");
  const notice = failure?.cause ?? (ended ? "success" : advice?.kind === "late" && !applied ? "blocked"
    : review?.issue ?? (skipped ? "deferred" : waiting ? "accepted" : executing ? "executing" : outlook ? "preview" : plan ? "proposal" : planning ? "planning" : "ahead"));
  const lastLeg = Math.min(active, route.waypoints.length - 1);
  const logLeg = ended ? lastLeg : waiting ? inserted : executing ? active : plan ? plan.after + 1 : focus?.index;
  const threat = flying && alert !== "UNDETECTED" && alert !== "SUSPECTED" ? alert : undefined;
  useLayoutEffect(() => {
    if (snapshot !== memory) setMemory(snapshot);
  }, [snapshot, memory]);
  useLayoutEffect(() => {
    if (!enabled || props.readOnly || (!ended && !focus)) return;
    setNotes(prev => record(prev, { time, label: notice, leg: logLeg, threat, risk: plan ? undefined : focus?.risk }));
  }, [enabled, props.readOnly, ended, focus, notice, logLeg, threat, plan, planning]);
  const preview = useMemo(() => plan ? (ctx: CanvasRenderingContext2D, scale: number) => drawPreview(ctx, scale, plan) : undefined, [plan]);
  if (props.readOnly) return <MissionWorkspace {...props} />;

  const apply = () => {
    if (!plan || !offer || applied) return;
    props.dispatch({ type: "INSERT_AFTER_ACTIVE", expected: mission, position: plan.point, after: plan.after });
    setDismissed(undefined);
    props.onSelect(null);
    if (props.mapSelection?.kind === "WAYPOINT") props.onMapSelectionChange(null);
  };
  const position = plan && simulationToMapPosition(plan.point);
  const reserve = plan && Math.floor(mission.aircraft.fuelRemaining -
    getRemainingRouteDistance(route, mission.aircraft.position) - plan.extra);
  const eta = waiting && flying ? secondsUntil(mission, active) : frame?.eta;
  const when = eta === undefined ? "—" : Math.ceil(eta) + " s";
  const timing = flying && <div className="advisor-timing">
    {zh ? "当前锁定 " : "Locked "}{wp(active)}
    <strong>{zh ? "约 " + when + " 后生效" : "Applies in ~" + when}</strong>
  </div>;
  const lastAlert = notes.find(n => n.threat === "LOCKED" || n.threat === "MISSILE_INBOUND");
  const locate = (index: number) => {
    const waypoint = route.waypoints[index];
    if (waypoint) {
      props.onMapSelectionChange({ kind: "WAYPOINT", id: waypoint.id });
      panelRef.current?.closest("[data-compact] .app-shell")?.querySelector(".map-stage")?.scrollIntoView({ block: "center" });
    }
  };
  const panel = <section ref={panelRef} className="panel-section route-advisor" aria-label={t("title")}>
    <div className="section-heading">
      <span>{t("title")}</span>
      <button className="advisor-toggle" role="switch" aria-label={t("title")} aria-checked={enabled}
        onClick={toggle}>{t(enabled ? "on" : "off")}</button>
    </div>
    {enabled && <>
      {ended ? <div className="advisor-result">
        <strong>{label(failure ? "failed" : "success")} · T+{Math.floor(time / 1000)} s</strong>
        {failure && <>
          <div className="advisor-warning">{label(failure.cause)} · {legName(lastLeg, zh)}</div>
          <div>{label(mission.target.destroyed ? "afterHit" : "noHit")}</div>
          {lastAlert?.threat && <div>T+{Math.floor(lastAlert.time / 1000)} s · {copy.enums.threatStage[lastAlert.threat]}</div>}
          <div>{failure.cause === "AIRCRAFT_DESTROYED" && lastLeg === 1
            ? label("firstLeg") : label(failure.retry)}</div>
        </>}
      </div> : !focus ? <div>{label("empty")}</div> : <>
        <div className="advisor-phase">
          {label(planning ? "planning" : "ahead")}
          {flying && current && <span>{zh ? "当前段" : "Now"} · {label(current.risk)}</span>}
        </div>
        <div className="advisor-outlook" data-risk={focus.risk}>
          <button onClick={() => locate(focus.index)}>{legName(focus.index, zh)}</button>
          <strong>{label(focus.risk)}</strong>
        </div>
        <div className="advisor-evidence">{evidence(focus, zh)}</div>
        {review.issue && <div className="advisor-warning" role="status">{label(review.issue)}</div>}
        {urgent && <div className="advisor-warning">{label("alert")}</div>}
        {applied && <div className="advisor-commit">
          {t(waiting ? "pending" : "executing")} · {wp(waiting ? inserted : active)}
          {waiting && timing}
        </div>}
        {review.issue ? null : skipped ? <div className="advisor-actions">{t("skipped")}
          <button onClick={() => setDismissed(undefined)}>{t("resume")}</button>
        </div> : plan && position ? <>
          {outlook && <div className="advisor-outlook-note">{t("preview")} · {t("previewTip")}</div>}
          <div className="advisor-reason" role="status">{t(plan.reason)} · +{Math.ceil(plan.extra)} u</div>
          <div>{legName(plan.after + 1, zh)} · {t("reserve")} {reserve} u</div>
          {flying && focus.index === active && focus.risk === "high" && <div className="advisor-warning">
            {label("futureOnly")}
          </div>}
          {!outlook && timing}
          <div className="advisor-coordinates">X {position.x}　Y {position.y}{frame?.held && " · " + t("recent")}</div>
          {offer && id && !applied && <div className="advisor-actions">
            <button className="advisor-apply" onClick={apply}>{t("apply")}</button>
            <button className="advisor-defer" onClick={() => setDismissed(key + id)}>{t("later")}</button>
            <button className="advisor-reject" onClick={() => {
              setRejected(prev => new Set(prev).add(id));
              setNotes(prev => record(prev, { time, label: "rejected", leg: plan.after + 1 }));
            }}>{t("reject")}</button>
          </div>}
        </> : advice?.kind === "late" ? <div className="advisor-late">{t("late")} · ≈ {when}</div>
          : !applied && advice && advice.kind !== "insert" && advice.kind !== "preview" && <div className="advisor-hold">
            {advice.kind === "keep" || advice.kind === "quiet"
              ? mission.target.destroyed ? t("holdExit") : label("noRisk") : t(advice.kind)}
          </div>}
      </>}
      {!ended && rejected.size > 0 && <button className="advisor-reset" onClick={() => setRejected(new Set())}>
        {t("reset")} · {rejected.size}
      </button>}
      <div className="advisor-tabs">
        {(["route", "log"] as const).map(id => {
          const count = id === "route" ? review?.legs.length : notes.length;
          return count ? <button key={id} aria-expanded={tab === id}
            onClick={() => setTab(tab === id ? undefined : id)}>{label(id)} {count} {tab === id ? "−" : "+"}</button> : null;
        })}
      </div>
      {tab === "route" && review && <div className="advisor-list">
        {review.legs.map(l => <button key={l.index} data-risk={l.risk} onClick={() => locate(l.index)}>
          <span>{legName(l.index, zh)}<strong>{label(l.risk)}</strong></span>
          <small>{evidence(l, zh)}</small>
        </button>)}
      </div>}
      {tab === "log" && <ol className="advisor-list">
        {notes.map((n, i) => <li key={i}><time>T+{Math.floor(n.time / 1000)}s</time>
          <span>{[n.label && label(n.label), n.leg && wp(n.leg), n.risk && label(n.risk), n.threat && copy.enums.threatStage[n.threat]].filter(Boolean).join(" · ")}</span>
        </li>)}
      </ol>}
    </>}
  </section>;
  const shortcut = enabled && (focus || ended) ? <button className="advisor-shortcut"
    onClick={() => panelRef.current?.scrollIntoView({ block: "center" })}>
    AI · {ended ? label(failure ? "failed" : "success") : review?.issue ? label("check") : outlook ? label("preview") : plan ? label("proposal") : label(focus?.risk ?? "unknown")} ↘
  </button> : undefined;
  return <MissionWorkspace {...props} advisory={{ panel, draw: preview, shortcut }} />;
}
