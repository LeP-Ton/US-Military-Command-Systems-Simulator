import { createContext, useContext } from "react";
import type { RouteObstacle, RouteSegment } from "../../tactical/src/ui/routePath";
import type { MapOverlay } from "../../tactical/src/ui/mapOverlay";
import type { MapElementSelection } from "../../tactical/src/ui/mapSelection";
import type { MissionSession, RadarType, Vector2 } from "../../tactical/src/domain/types";
import type { LocaleCatalog } from "../../tactical/src/i18n/I18n";
import type { HeightField } from "./domain/terrain";
import type { Site } from "./domain/shadow";

export type { RouteObstacle, RouteSegment, Vector2 };
export interface DisplayRadar extends Site {
  type: RadarType;
  confirmed: boolean;
  assessment: string;
  sweep?: number;
}

export interface RadarHit extends RouteObstacle { id: string }

// 传给三代的绘制数据不含整份战场，雷达只能取当前权限已经公开的字段。
export interface TacticalPicture {
  scale: number;
  side: number;
  visible: RouteObstacle;
  copy: LocaleCatalog;
  radars: DisplayRadar[];
  selection: MapElementSelection | null;
  overlay?: MapOverlay;
  objectives: MapOverlay["targets"];
  recovery: MissionSession["extractionArea"];
  route: MissionSession["route"];
  segments: RouteSegment[];
  aircraft: MissionSession["aircraft"];
  threat: MissionSession["engagement"]["stage"];
  selectedIndex: number | null;
  timestamp?: number;
  obstacles: RouteObstacle[];
  lightAt(x: number, y: number): boolean;
  markRoute(): void;
}

// 两代共用选站采样与航段判定。三代切换底图时沿用同一套研判配色。
export interface ShadowStyle {
  masked: readonly [number, number, number, number];
  uncertainFill: string;
  stripe: string;
  stripeSpacing: number;
  maskedRoute: string;
  uncertainRoute: string;
}

export interface SatelliteLayer {
  shadowStyle: ShadowStyle;
  drawBase(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement, field: HeightField, scale: number): void;
  refine(field: HeightField, seed: string, valley: boolean, ready: (image: HTMLCanvasElement) => void): () => void;
  map(field: HeightField, seed: string, valley: boolean): HTMLCanvasElement;
  lightAt(map: HTMLCanvasElement, x: number, y: number): boolean;
  draw(ctx: CanvasRenderingContext2D, view: TacticalPicture): RadarHit[];
}

// 只有第三代入口注入卫星图。代际在挂载时确定，切换底图不改变存档或任务规则。
export type Edition = { generation: 2; satellite?: never } | {
  generation: 3;
  satellite: SatelliteLayer;
};

export const EditionContext = createContext<Edition>({ generation: 2 });
export function useEdition() {
  return useContext(EditionContext);
}
