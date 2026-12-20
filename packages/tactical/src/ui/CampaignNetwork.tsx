import { Fragment, type ReactNode } from "react";
import type { CampaignEdge, CampaignNodeStatus, Vector2 } from "../domain/types";
import { useI18n } from "../i18n/I18n";

export interface NetworkNode {
  id: string;
  label: string;
  position: Vector2;
  status: CampaignNodeStatus;
  code?: string;
  layer?: number;
}

interface CampaignNetworkProps {
  nodes: readonly NetworkNode[];
  edges: readonly CampaignEdge[];
  selectedId?: string;
  onSelect: (id: string) => void;
  resources: ReactNode;
  preview: ReactNode;
}

export function CampaignNetwork({ nodes, edges, selectedId, onSelect, resources, preview }: CampaignNetworkProps) {
  const { copy, language } = useI18n();
  const layered = nodes[0]?.layer !== undefined;
  return <section className="campaign-screen">
    <div className="campaign-header">
      <div><span className="section-kicker">{copy.campaign.kicker}</span><h2>{copy.campaign.title}</h2></div>
      <div className="campaign-resources">{resources}</div>
    </div>
    <div className="campaign-content">
      <div className="campaign-graph" data-tutorial="mission-network">
        <svg viewBox="0 0 1000 600" preserveAspectRatio="none" aria-label={copy.campaign.graphLabel}>
          {edges.map((edge) => {
            const from = nodes.find((node) => node.id === edge.from);
            const to = nodes.find((node) => node.id === edge.to);
            if (!from || !to) return null;
            const state = from.status === "EXPIRED" || to.status === "EXPIRED" ? "closed"
              : from.status === "COMPLETED" && to.status === "COMPLETED" ? "complete"
              : from.id === selectedId || to.id === selectedId ? "focus" : "";
            return <line className={state} key={edge.from + "-" + edge.to} x1={from.position.x} y1={from.position.y} x2={to.position.x} y2={to.position.y} />;
          })}
        </svg>
        {nodes.map((node, index) => (
          <Fragment key={node.id}>
            {node.layer !== undefined && nodes[index - 1]?.layer !== node.layer &&
              <span className="network-stage" style={{ left: node.position.x / 10 + "%" }}>
                {language === "zh" ? "阶段" : "STAGE"} {String(node.layer + 1).padStart(2, "0")}
              </span>}
            <button className={`campaign-node node-${node.status.toLowerCase()} ${selectedId === node.id ? "selected" : ""}`}
              style={{ left: node.position.x / 10 + "%", top: node.position.y / 6 + "%" }}
              onClick={() => onSelect(node.id)}>
              <span>{node.code ?? node.id}</span>
              <strong>{node.label}</strong>
              <small>{copy.enums.campaignStatus[node.status]}</small>
            </button>
          </Fragment>
        ))}
      </div>
      <aside className="campaign-preview" data-tutorial="mission-assessment">
        {layered && <div className="network-rule">{language === "zh"
          ? "每阶段只需完成一项。成功后关闭同阶段其他任务，失败可重试或改选。"
          : "Complete one per stage. Other choices close on success. Retry or switch while the campaign is active."}</div>}
        {preview}
      </aside>
    </div>
  </section>;
}
