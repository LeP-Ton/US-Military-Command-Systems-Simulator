import type { RadarHit, SatelliteLayer } from "../edition";
import { displayRadars } from "./displayRadar";
import { drawWeatherLayer } from "./weatherLayer";
import { MapZoom } from "./MapZoom";
import { useMapCamera, type Camera } from "./mapCamera";
import { landmarks, missionTerrain, type HeightField } from "../domain/terrain";
import { visibleSites } from "../domain/shadow";
import { contourDetail, contourSizes } from "./contourRaster";
import { cachedContourMap, refineContours, regionalContourMap } from "./contourSheets";
import { contourMap } from "./contours";
import { useShadowLayer } from "./shadowLayer";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { gameConfig } from "../../../tactical/src/config/gameConfig";
import { getBeliefHeatmapOpacityScale, getBeliefPeak } from "../../../tactical/src/domain/beliefMap";
import { canEditWaypoint } from "../../../tactical/src/domain/route";
import type { MissionSession, RadarType, Vector2 } from "../../../tactical/src/domain/types";
import type { GameAction } from "../game/gameReducer";
import f117TopSilhouette from "../../../tactical/src/assets/f117-top-silhouette.png";
import { isSameMapSelection, type MapElementSelection } from "../../../tactical/src/ui/mapSelection";
import type { MapOverlay } from "../../../tactical/src/ui/mapOverlay";
import { drawCarrier, drawPatrol, onDeck } from "../../../tactical/src/ui/carrierSymbol";
import { drawF35 } from "../../../tactical/src/ui/F35Silhouette";
import { drawRoute, routeSegments, type RouteObstacle } from "../../../tactical/src/ui/routePath";
import { useI18n } from "../../../tactical/src/i18n/I18n";
import {
  getSelectionCornerSegments,
  getSelectionPulseOpacity,
  type SelectionHighlightBounds,
} from "../../../tactical/src/ui/mapSelectionHighlight";

interface TacticalMapProps {
  layer?: SatelliteLayer;
  follow?: { position: Vector2; stop: () => void };
  contoursActive?: boolean;
  onMapSelectionChange?: (selection: MapElementSelection | null) => void;
  mission: MissionSession;
  showBelief: boolean;
  selectedIndex: number | null;
  onSelect: (index: number | null) => void;
  dispatch: (action: GameAction) => void;
  mapSelection: MapElementSelection | null;
  readOnly?: boolean;
  overlay?: MapOverlay;
}

interface CanvasMetrics {
  width: number;
  height: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

const radarContactColors: Record<RadarType, { stroke: string; fill: string }> = {
  EARLY_WARNING: { stroke: "rgba(224, 176, 72, 0.36)", fill: "rgba(224, 176, 72, 0.035)" },
  ACQUISITION: { stroke: "rgba(224, 112, 78, 0.36)", fill: "rgba(224, 112, 78, 0.035)" },
  FIRE_CONTROL: { stroke: "rgba(229, 74, 62, 0.4)", fill: "rgba(229, 74, 62, 0.04)" },
};

function getMetrics(canvas: HTMLCanvasElement, view: Camera): CanvasMetrics {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const scale = Math.min(width / gameConfig.world.width, height / gameConfig.world.height) * view.zoom;
  return {
    width,
    height,
    scale,
    offsetX: (width - gameConfig.world.width * scale / view.zoom) / 2 - view.x * gameConfig.world.width * scale,
    offsetY: (height - gameConfig.world.height * scale / view.zoom) / 2 - view.y * gameConfig.world.height * scale,
  };
}

function worldToScreen(position: Vector2, metrics: CanvasMetrics): Vector2 {
  return {
    x: metrics.offsetX + position.x * metrics.scale,
    y: metrics.offsetY + position.y * metrics.scale,
  };
}

function clientToCanvas(canvas: HTMLCanvasElement, clientX: number, clientY: number): Vector2 {
  const rect = canvas.getBoundingClientRect();
  return {
    // 应用外壳会整体缩放，指针坐标需还原到 Canvas 的逻辑布局坐标。
    x: (clientX - rect.left) * (rect.width > 0 ? canvas.clientWidth / rect.width : 1),
    y: (clientY - rect.top) * (rect.height > 0 ? canvas.clientHeight / rect.height : 1),
  };
}

function screenToWorld(canvas: HTMLCanvasElement, view: Camera, clientX: number, clientY: number): Vector2 {
  const metrics = getMetrics(canvas, view);
  const position = clientToCanvas(canvas, clientX, clientY);
  return {
    x: Math.max(0, Math.min(gameConfig.world.width, (position.x - metrics.offsetX) / metrics.scale)),
    y: Math.max(0, Math.min(gameConfig.world.height, (position.y - metrics.offsetY) / metrics.scale)),
  };
}

function drawAircraft(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  position: Vector2,
  heading: number,
  unit: number,
): void {
  if (!image.complete || image.naturalWidth === 0) return;

  context.save();
  context.translate(position.x, position.y);
  context.rotate((heading * Math.PI) / 180);
  // 图片机头朝上，与航向 0° 的地图坐标基准一致，无需额外角度修正。
  context.drawImage(image, -16 * unit, -24 * unit, 32 * unit, 48 * unit);
  context.restore();
}

function createCircleHighlight(center: Vector2, radius: number): SelectionHighlightBounds {
  return {
    x: center.x - radius,
    y: center.y - radius,
    width: radius * 2,
    height: radius * 2,
  };
}

function resolveSelectionHighlight(
  mission: MissionSession,
  field: HeightField,
  selection: MapElementSelection,
  showBelief: boolean,
  unit: number,
  overlay?: MapOverlay,
): SelectionHighlightBounds | undefined {
  if (selection.kind === "AIRCRAFT") {
    const aircraft = selection.id ? overlay?.aircraft.find((item) => item.id === selection.id)?.state : mission.aircraft;
    return aircraft ? createCircleHighlight(aircraft.position, 34 * unit) : undefined;
  }
  if (selection.kind === "TARGET") {
    const target = selection.id ? overlay?.targets.find((item) => item.id === selection.id) : mission.target;
    return target ? createCircleHighlight(target.position, target.attackRadius + 12) : undefined;
  }
  if (selection.kind === "EXTRACTION" || selection.kind === "BASE") {
    const area = selection.kind === "BASE" ? overlay?.bases.find((base) => base.id === selection.id)?.area : mission.extractionArea;
    if (!area) return undefined;
    return {
      x: area.x - 8,
      y: area.y - 8,
      width: area.width + 16,
      height: area.height + 16,
    };
  }
  if (selection.kind === "WAYPOINT") {
    const waypoint = mission.route.waypoints.find((item) => item.id === selection.id);
    return waypoint ? createCircleHighlight(waypoint.position, 22 * unit) : undefined;
  }
  if (selection.kind === "TERRAIN") {
    const peak = landmarks(field).find(item => item.id === selection.id);
    return peak && createCircleHighlight(peak, 32 * unit);
  }
  if (selection.kind === "WEATHER") return undefined;

  const radarPosition = showBelief
    ? mission.radars.find((radar) => radar.id === selection.id)?.position
    : mission.radarIntel.find((radar) => radar.radarId === selection.id)?.estimatedPosition;
  return radarPosition ? createCircleHighlight(radarPosition, 24 * unit) : undefined;
}

function mapPoint(point: Vector2) {
  return { x: point.x / gameConfig.world.width, y: point.y / gameConfig.world.height };
}

export function TacticalMap({ layer, follow, contoursActive, onMapSelectionChange, mission, showBelief, selectedIndex, onSelect, dispatch, mapSelection, readOnly = false, overlay }: TacticalMapProps) {
  const { copy } = useI18n();
  const radarHits = useRef<RadarHit[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const camera = useMapCamera(canvasRef, follow?.stop);
  const { view, locate } = camera;
  const field = missionTerrain(mission, overlay?.aircraftLabel);
  const carrier = overlay?.carrierHeading !== undefined;
  const valley = overlay?.aircraftLabel === "F-35A";
  const regional = field.sampleStep === 1 && (!layer || !!contoursActive);
  const requested = layer && regional ? contourDetail(view.zoom) : undefined;
  const sheet = requested === undefined ? undefined : cachedContourMap(field, requested);
  const site = mapSelection?.kind === "RADAR"
    ? visibleSites(mission, showBelief).find(item => item.id === mapSelection.id) : undefined;
  const { draw: drawShadow, route: markShadow, pending } = useShadowLayer(field, site, view, layer?.shadowStyle);
  const [sheetRevision, setSheetRevision] = useState(0);
  const [detail, setDetail] = useState<HTMLCanvasElement>();
  // 单独订阅，移动航点、模拟推进和切换等高线不会重启后台绘制。
  useEffect(() => layer?.refine(field, mission.seed, valley, setDetail), [layer, field, mission.seed, valley]);
  useEffect(() => {
    if (regional) return refineContours(field, mission.seed, valley, () => setSheetRevision(n => n + 1), requested);
  }, [regional, field, mission.seed, valley, requested]);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const editable = mission.status === "PLANNING" || mission.status === "RUNNING";
  const editMode = mission.status === "RUNNING" ? "RUNNING" : "PLANNING";

  // 只响应新的点选。选中后允许继续平移查看周边，模拟时钟和天气移动不夺回视口。
  const previous = useRef<{ selection: MapElementSelection | null; waypoint: number | null }>({ selection: null, waypoint: null });
  useLayoutEffect(() => {
    const { selection, waypoint } = previous.current;
    previous.current = { selection: mapSelection, waypoint: selectedIndex };
    if (mapSelection && !isSameMapSelection(selection, mapSelection)) {
      const bounds = mapSelection.kind === "WEATHER"
        ? mission.weather.find(cell => cell.id === mapSelection.id)
        : resolveSelectionHighlight(mission, field, mapSelection, showBelief, 1, overlay);
      if (!bounds) return;
      locate(mapPoint({ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }));
      const canvas = canvasRef.current;
      if (canvas?.closest("[data-compact]")) canvas.scrollIntoView({ block: "nearest" });
    } else if (selectedIndex !== null && selectedIndex !== waypoint && draggingIndex === null) {
      const point = mission.route.waypoints[selectedIndex]?.position;
      if (point) {
        follow?.stop();
        locate(mapPoint(point));
      }
    } else if (follow) {
      locate(mapPoint(follow.position), true);
    }
  }, [mapSelection, selectedIndex, draggingIndex, mission, field, showBelief, overlay, locate, follow, view.zoom]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    // 第一次异步生成等高线时保持卫星画面及其配色，底图就绪后一起切换。
    const satellite = layer && (!contoursActive || (regional && !sheet));
    const background = satellite ? detail ?? layer.map(field, mission.seed, valley)
      : sheet ?? (regional ? regionalContourMap(field, view.zoom) : contourMap(field));
    const aircraftImage = overlay || layer ? undefined : new Image();
    if (aircraftImage) aircraftImage.src = f117TopSilhouette;
    let animationFrameId: number | undefined;
    let disposed = false;
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    const render = (timestampMs = performance.now()) => {
      const metrics = getMetrics(canvas, view);
      const renderedWidth = canvas.getBoundingClientRect().width;
      // 物理像素密度包含全局界面缩放，避免高分辨率放大时 Canvas 文字与线条发虚。
      const visualScale = metrics.width > 0 && renderedWidth > 0 ? renderedWidth / metrics.width : 1;
      const pixelRatio = (window.devicePixelRatio || 1) * visualScale;
      const pixelWidth = Math.round(metrics.width * pixelRatio);
      const pixelHeight = Math.round(metrics.height * pixelRatio);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.clearRect(0, 0, metrics.width, metrics.height);
      context.fillStyle = "#07100e";
      context.fillRect(0, 0, metrics.width, metrics.height);

      context.save();
      context.translate(metrics.offsetX, metrics.offsetY);
      context.scale(metrics.scale, metrics.scale);

      if (satellite) layer.drawBase(context, background, field, metrics.scale);
      else context.drawImage(background, 0, 0, gameConfig.world.width, gameConfig.world.height);
      drawShadow?.(context);
      drawPatrol(context, overlay, metrics.scale);

      // 圈域、航线和网格按地图比例绘制，二代文字与点状符号保持屏幕尺寸。
      const unit = .82 / metrics.scale;
      const mapCenterMarkerSize = 12 * unit;
      const obstacles: RouteObstacle[] = [];
      const reserve = (x: number, y: number, width: number, height: number) => {
        const s = metrics.scale;
        obstacles.push({ x: x * s, y: y * s, width: width * s, height: height * s });
      };
      // 仅为本视图真正绘出的标注让位，避免箭头间隙泄露未知雷达位置。
      const drawSiteLabel = (label: string, position: Vector2, yOffset: number) => {
        const width = context.measureText(label).width;
        const right = position.x + mapCenterMarkerSize;
        const left = position.x - mapCenterMarkerSize - width;
        const y = Math.max(12 * unit, Math.min(position.y + yOffset * unit, gameConfig.world.height - 4 * unit));
        const s = metrics.scale;
        const placements = [0, -20, 20, -40, 40].flatMap(offset =>
          [right, left].map(x => ({ x, y: y + offset * unit })));
        const spot = placements.find(({ x, y }) => x >= 0 && x + width <= gameConfig.world.width &&
          y >= 12 * unit && y + 4 * unit <= gameConfig.world.height && !obstacles.some(box =>
            (x + width + 3 * unit) * s > box.x && (x - 3 * unit) * s < box.x + box.width &&
            (y + 4 * unit) * s > box.y && (y - 12 * unit) * s < box.y + box.height))
          ?? { x: right + width <= gameConfig.world.width ? right : left, y };
        context.save();
        context.lineWidth = 3 * unit;
        context.strokeStyle = "rgba(5, 15, 13, .82)";
        context.strokeText(label, spot.x, spot.y);
        context.fillText(label, spot.x, spot.y);
        context.restore();
        reserve(spot.x, spot.y - 12 * unit, width, 16 * unit);
      };

      context.strokeStyle = "rgba(75, 133, 116, 0.18)";
      context.lineWidth = 1 / metrics.scale;
      for (let value = 0; value <= gameConfig.world.width; value += gameConfig.world.gridStep) {
        context.beginPath();
        context.moveTo(value, 0);
        context.lineTo(value, gameConfig.world.height);
        context.stroke();
      }
      for (let value = 0; value <= gameConfig.world.height; value += gameConfig.world.gridStep) {
        context.beginPath();
        context.moveTo(0, value);
        context.lineTo(gameConfig.world.width, value);
        context.stroke();
      }

      if (showBelief) {
        const cellWidth = gameConfig.world.width / mission.beliefMap.gridSize;
        const cellHeight = gameConfig.world.height / mission.beliefMap.gridSize;
        const peak = Math.max(...mission.beliefMap.probabilities, 0.0001);
        const estimate = getBeliefPeak(mission.beliefMap, mission.elapsedMs);
        const opacityScale = getBeliefHeatmapOpacityScale(estimate);
        mission.beliefMap.probabilities.forEach((probability, index) => {
          const intensity = Math.min(1, probability / peak);
          if (intensity < 0.015 || opacityScale === 0) return;
          const x = (index % mission.beliefMap.gridSize) * cellWidth;
          const y = Math.floor(index / mission.beliefMap.gridSize) * cellHeight;
          const alpha = (0.08 + intensity * 0.48) * opacityScale;
          context.fillStyle = `rgba(255, ${Math.round(185 - intensity * 105)}, 45, ${alpha})`;
          context.fillRect(x, y, cellWidth, cellHeight);
        });
      }

      if (!layer) {
        const recoveryAreas = carrier ? [] : overlay?.bases ?? [{ area: mission.extractionArea, label: copy.canvas.extraction, available: true }];
        for (const { area: extractionArea, label, available } of recoveryAreas) {
          context.save();
          if (!available) context.globalAlpha = 0.6;
          context.fillStyle = "rgba(63, 191, 154, 0.08)";
          context.strokeStyle = "rgba(63, 191, 154, 0.55)";
          context.lineWidth = 2 / metrics.scale;
          context.fillRect(extractionArea.x, extractionArea.y, extractionArea.width, extractionArea.height);
          context.strokeRect(extractionArea.x, extractionArea.y, extractionArea.width, extractionArea.height);
          context.fillStyle = "#60c8a6";
          context.font = `bold ${14 * unit}px monospace`;
          context.textAlign = overlay ? "left" : "center";
          context.textBaseline = "middle";
          context.fillText(
            label,
            overlay ? extractionArea.x + 5 * unit : extractionArea.x + extractionArea.width / 2,
            overlay ? extractionArea.y + 11 * unit : extractionArea.y + extractionArea.height / 2,
          );
          context.restore();
        }

        if (overlay?.supplyLines?.length) {
          context.save();
          context.setLineDash([5 / metrics.scale, 7 / metrics.scale]);
          context.lineWidth = 1.5 / metrics.scale;
          context.strokeStyle = "#74bca2";
          for (const { from, to } of overlay.supplyLines) {
            context.beginPath();
            context.moveTo(from.x, from.y);
            context.lineTo(to.x, to.y);
            context.stroke();
          }
          context.restore();
        }

        const objectives = overlay?.targets ?? [{ ...mission.target, label: mission.target.destroyed ? copy.canvas.destroyed : copy.canvas.target }];
        for (const target of objectives) {
          context.beginPath();
          context.arc(target.position.x, target.position.y, target.attackRadius, 0, Math.PI * 2);
          context.fillStyle = target.destroyed ? "rgba(75, 91, 84, 0.16)" : "rgba(219, 82, 56, 0.1)";
          context.fill();
          context.strokeStyle = target.destroyed ? "#596b64" : "#e05f43";
          context.lineWidth = 2 / metrics.scale;
          context.stroke();
          context.fillStyle = target.destroyed ? "#65736e" : "#ea7658";
          context.fillRect(
            target.position.x - mapCenterMarkerSize / 2,
            target.position.y - mapCenterMarkerSize / 2,
            mapCenterMarkerSize,
            mapCenterMarkerSize,
          );
          context.font = `bold ${14 * unit}px monospace`;
          reserve(target.position.x - 7 * unit, target.position.y - 7 * unit, 14 * unit, 14 * unit);
          drawSiteLabel(target.label, target.position, overlay ? -19 : 4);
        }

        if (!showBelief) mission.radarIntel.forEach((report) => {
          if (!report.estimatedPosition) return;
          const position = report.estimatedPosition;
          context.save();
          context.setLineDash([8 / metrics.scale, 6 / metrics.scale]);
          if (report.estimatedRange !== undefined) {
            context.beginPath();
            context.arc(position.x, position.y, report.estimatedRange, 0, Math.PI * 2);
            context.strokeStyle = "rgba(242, 189, 74, 0.3)";
            context.lineWidth = 2 / metrics.scale;
            context.stroke();
          }
          context.beginPath();
          context.arc(position.x, position.y, report.positionErrorRadius, 0, Math.PI * 2);
          context.fillStyle = "rgba(242, 189, 74, 0.06)";
          context.fill();
          context.strokeStyle = "rgba(242, 189, 74, 0.72)";
          context.stroke();
          context.setLineDash([]);
          context.translate(position.x, position.y);
          context.rotate(Math.PI / 4);
          context.fillStyle = "#d9aa45";
          context.fillRect(
            -mapCenterMarkerSize / 2,
            -mapCenterMarkerSize / 2,
            mapCenterMarkerSize,
            mapCenterMarkerSize,
          );
          context.restore();
          context.fillStyle = "#e4bd63";
          context.font = `bold ${14 * unit}px monospace`;
          const identificationMark = report.level === "CONFIRMED" && report.positionErrorRadius === 0 ? "" : "?";
          reserve(position.x - 9 * unit, position.y - 9 * unit, 18 * unit, 18 * unit);
          drawSiteLabel(
            `${report.radarId}${identificationMark} ${copy.enums.radarType[report.radarType]} ${copy.enums.radarIntelLevel[report.level]}`,
            position, 4,
          );
        });

        if (showBelief) mission.radars.forEach((radar) => {
          const radarColor = radar.type === "EARLY_WARNING"
            ? "rgba(224, 176, 72, 0.76)"
            : radar.type === "FIRE_CONTROL" ? "rgba(229, 74, 62, 0.82)" : "rgba(224, 112, 78, 0.78)";
          context.beginPath();
          context.arc(radar.position.x, radar.position.y, radar.range, 0, Math.PI * 2);
          context.strokeStyle = radarColor.replace(/0\.\d+\)$/, "0.24)");
          context.lineWidth = 2 / metrics.scale;
          context.stroke();
          const sweepRadians = ((radar.sweepAngleDegrees - 90) * Math.PI) / 180;
          context.beginPath();
          context.moveTo(radar.position.x, radar.position.y);
          context.lineTo(
            radar.position.x + Math.cos(sweepRadians) * radar.range,
            radar.position.y + Math.sin(sweepRadians) * radar.range,
          );
          context.strokeStyle = radarColor;
          context.stroke();
          context.fillStyle = radarColor;
          context.fillRect(
            radar.position.x - mapCenterMarkerSize / 2,
            radar.position.y - mapCenterMarkerSize / 2,
            mapCenterMarkerSize,
            mapCenterMarkerSize,
          );
          context.font = `bold ${14 * unit}px monospace`;
          reserve(radar.position.x - 7 * unit, radar.position.y - 7 * unit, 14 * unit, 14 * unit);
          drawSiteLabel(
            `${radar.id} ${copy.enums.radarType[radar.type]} ${copy.enums.operatorMode[radar.operator.mode]}`,
            radar.position, 4,
          );
        });
      }

      const arm = 8 / view.zoom;
      if (showBelief) mission.radarContacts.forEach((contact) => {
        const radarType = mission.radars.find((radar) => radar.id === contact.radarId)?.type ?? "EARLY_WARNING";
        const contactColor = radarContactColors[radarType];
        context.beginPath();
        context.arc(contact.estimatedPosition.x, contact.estimatedPosition.y, contact.errorRadius, 0, Math.PI * 2);
        context.fillStyle = contactColor.fill;
        context.fill();
        context.strokeStyle = contactColor.stroke;
        context.lineWidth = 1 / metrics.scale;
        context.stroke();
        context.beginPath();
        context.moveTo(contact.estimatedPosition.x - arm, contact.estimatedPosition.y);
        context.lineTo(contact.estimatedPosition.x + arm, contact.estimatedPosition.y);
        context.moveTo(contact.estimatedPosition.x, contact.estimatedPosition.y - arm);
        context.lineTo(contact.estimatedPosition.x, contact.estimatedPosition.y + arm);
        context.stroke();
      });

      if (showBelief && mission.commander.targetPosition) {
        const target = mission.commander.targetPosition;
        context.save();
        context.translate(target.x, target.y);
        context.scale(1 / view.zoom, 1 / view.zoom);
        context.strokeStyle = "rgba(231, 88, 60, 0.8)";
        context.lineWidth = 2 * view.zoom / metrics.scale;
        context.beginPath();
        context.arc(0, 0, 18, 0, Math.PI * 2);
        context.moveTo(-26, 0);
        context.lineTo(26, 0);
        context.moveTo(0, -26);
        context.lineTo(0, 26);
        context.stroke();
        context.fillStyle = "#e56a4d";
        context.font = "bold 14px monospace";
        context.fillText(copy.canvas.commandTarget, 22, -18);
        context.restore();
      }

      if (layer) {
        radarHits.current = layer.draw(context, {
          scale: metrics.scale, side: gameConfig.world.width * metrics.scale, copy,
          visible: { x: -metrics.offsetX, y: -metrics.offsetY, width: metrics.width, height: metrics.height },
          radars: displayRadars(mission, showBelief, copy), selection: mapSelection,
          overlay, recovery: mission.extractionArea, route: mission.route, segments: routeSegments(mission, carrier ? mission.aircraft.position : undefined),
          objectives: overlay?.targets ?? [{ ...mission.target, label: mission.target.destroyed ? copy.canvas.destroyed : copy.canvas.target }],
          aircraft: mission.aircraft, threat: mission.engagement.stage, selectedIndex, obstacles,
          timestamp: reduceMotion ? undefined : timestampMs,
          lightAt: (x, y) => !!satellite && layer.lightAt(background, x / metrics.scale / gameConfig.world.width, y / metrics.scale / gameConfig.world.height),
          markRoute() {
            markShadow?.(context, mission.route, metrics.scale);
          },
        });
      } else {
        const firstWaypoint = mission.route.waypoints[0];
        const lastWaypoint = mission.route.waypoints.at(-1);
        const sameBase = Boolean(overlay && firstWaypoint && lastWaypoint?.kind === "RECOVERY" &&
          firstWaypoint.position.x === lastWaypoint.position.x && firstWaypoint.position.y === lastWaypoint.position.y);
        const markers = mission.route.waypoints.flatMap((waypoint, index) => {
          if (carrier && waypoint.kind !== "NAVIGATION") return [];
          if (sameBase && waypoint.kind === "RECOVERY") return [];
          const { x, y } = waypoint.position;
          const label = index === 0 ? sameBase ? "INS / RTN" : "INS" : waypoint.kind === "RECOVERY" ? "RTN" : String(index).padStart(2, "0");
          const labelY = y + (overlay && index === 0 ? 18 : 5) * unit;
          reserve(x - 14 * unit, y - 14 * unit, 28 * unit, 28 * unit);
          reserve(x + 16 * unit, labelY - 13 * unit, label.length * 8.5 * unit, 16 * unit);
          return [{ waypoint, index, label, labelY }];
        });
        if (aircraftImage) reserve(mission.aircraft.position.x - 24 * unit, mission.aircraft.position.y - 24 * unit, 48 * unit, 48 * unit);
        const plotted = (overlay?.aircraft ?? [])
          .filter(a => !carrier || !onDeck(a.state.position, mission.extractionArea))
          .filter((aircraft) => aircraft.active || aircraft.id === overlay?.selectedAircraftId
            || (mapSelection?.kind === "AIRCRAFT" && aircraft.id === mapSelection.id))
          .sort((left, right) => Number(left.id === overlay?.selectedAircraftId) - Number(right.id === overlay?.selectedAircraftId))
          .map((aircraft, index, all) => {
            const { x, y } = aircraft.state.position;
            // 同一编队可重叠，错开标签，并为编号和机身预留空间。
            const overlapping = all.slice(0, index).filter(({ state }) =>
              Math.hypot(x - state.position.x, y - state.position.y) < 25 * unit,
            ).length;
            const labelY = y - (6 + overlapping * 15) * unit;
            const labelWidth = aircraft.id.length * 8 * unit;
            const labelX = x + 26 * unit + labelWidth <= gameConfig.world.width ? x + 26 * unit : x - 26 * unit - labelWidth;
            reserve(x - 24 * unit, y - 24 * unit, 48 * unit, 48 * unit);
            reserve(labelX, labelY - 12 * unit, labelWidth, 15 * unit);
            return { ...aircraft, labelX, labelY };
          });
        // 飞行中的战场更新已触发重绘，沿用浏览器时间，不另启模拟时钟。
        markShadow?.(context, mission.route, metrics.scale);
        drawRoute(context, mission, metrics.scale, obstacles, reduceMotion ? undefined : timestampMs, carrier);
        if (carrier && overlay) drawCarrier(context, overlay, mission.extractionArea, metrics, obstacles);
        for (const { waypoint, index, label, labelY } of markers) {
          const completed = waypoint.status === "COMPLETED";
          const selected = index === selectedIndex || Boolean(sameBase && index === 0 && selectedIndex === mission.route.waypoints.length - 1);
          context.beginPath();
          context.arc(waypoint.position.x, waypoint.position.y, (selected ? 13 : 10) * unit, 0, Math.PI * 2);
          context.fillStyle = completed ? "#36544b" : selected ? "#f2bd4a" : "#52caa6";
          context.fill();
          context.strokeStyle = "#07100e";
          context.lineWidth = 3 / metrics.scale;
          context.stroke();
          context.fillStyle = "#cfe8df";
          context.font = `${14 * unit}px monospace`;
          context.fillText(label, waypoint.position.x + 16 * unit, labelY);
        }

        if (aircraftImage) drawAircraft(context, aircraftImage, mission.aircraft.position, mission.aircraft.headingDegrees, unit);
        if (overlay) {
          context.save();
          context.font = `${13 * unit}px monospace`;
          context.strokeStyle = "#07100e";
          context.lineJoin = "round";
          context.lineWidth = 3 * unit;
          for (const aircraft of plotted) {
            const color = aircraft.id === overlay.selectedAircraftId ? "#f2bd4a" : "#79daca";
            const { x, y } = aircraft.state.position;
            context.save();
            context.translate(x, y);
            context.scale(unit, unit);
            context.translate(-x, -y);
            drawF35(context, overlay.aircraftLabel, aircraft.state, color);
            context.restore();
            // 航线可能穿过机号，先描暗边再填色。
            context.strokeText(aircraft.id, aircraft.labelX, aircraft.labelY);
            context.fillStyle = color;
            context.fillText(aircraft.id, aircraft.labelX, aircraft.labelY);
          }
          context.restore();
        }
      }

      const pulseOpacity = reduceMotion ? 0.78 : getSelectionPulseOpacity(timestampMs);
      const selectionHighlight = mapSelection
        ? resolveSelectionHighlight(mission, field, mapSelection, showBelief, unit, overlay)
        : undefined;
      if (selectionHighlight && !(layer && mapSelection?.kind === "RADAR")) {
        context.save();
        const cornerSegments = getSelectionCornerSegments(
          selectionHighlight,
          7 / metrics.scale,
          15 / metrics.scale,
        );
        context.setLineDash([]);
        context.strokeStyle = `rgba(255, 220, 112, ${pulseOpacity})`;
        context.lineWidth = 2 / metrics.scale;
        context.lineCap = "square";
        context.shadowColor = `rgba(255, 196, 64, ${pulseOpacity * 0.72})`;
        context.shadowBlur = (4 + pulseOpacity * 5) / metrics.scale;
        context.beginPath();
        cornerSegments.forEach((segment) => {
          context.moveTo(segment.from.x, segment.from.y);
          context.lineTo(segment.to.x, segment.to.y);
        });
        context.stroke();
        context.restore();
      }
      // 天气是最后绘制的地图图层，沿用地图坐标，不参与指针命中。
      drawWeatherLayer(context, mission, field, metrics.scale, copy.enums.weatherKind, editable, obstacles,
        mapSelection?.kind === "WEATHER" ? mapSelection.id : undefined, pulseOpacity, !!satellite);
      context.restore();
    };

    const renderAnimatedFrame = (timestampMs: number) => {
      render(timestampMs);
      if (!disposed) {
        animationFrameId = window.requestAnimationFrame(renderAnimatedFrame);
      }
    };
    const handleImageLoad = () => render(performance.now());

    aircraftImage?.addEventListener("load", handleImageLoad);
    if (mapSelection && !reduceMotion && !(layer && mapSelection.kind === "RADAR")) {
      animationFrameId = window.requestAnimationFrame(renderAnimatedFrame);
    } else {
      render();
    }
    const observer = new ResizeObserver(() => render(performance.now()));
    observer.observe(canvas);
    return () => {
      disposed = true;
      if (animationFrameId !== undefined) {
        window.cancelAnimationFrame(animationFrameId);
      }
      aircraftImage?.removeEventListener("load", handleImageLoad);
      observer.disconnect();
    };
  }, [carrier, layer, view, detail, regional, sheet, sheetRevision, field, valley, contoursActive, copy, mission, selectedIndex, showBelief, mapSelection, overlay, drawShadow, markShadow]);

  const findWaypointIndex = (position: Vector2): number => {
    const canvas = canvasRef.current;
    if (!canvas) return -1;
    const metrics = getMetrics(canvas, view);
    return mission.route.waypoints.findIndex((waypoint) => {
      const screen = worldToScreen(waypoint.position, metrics);
      return Math.hypot(screen.x - position.x, screen.y - position.y) <= gameConfig.interaction.waypointHitRadius;
    });
  };

  const radarAt = (point: Vector2) => {
    const metrics = getMetrics(canvasRef.current!, view);
    const x = point.x - metrics.offsetX, y = point.y - metrics.offsetY;
    return radarHits.current.find(box => x >= box.x && y >= box.y && x <= box.x + box.width && y <= box.y + box.height);
  };

  const activate = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const point = clientToCanvas(canvas, event.clientX, event.clientY);
    const hitIndex = findWaypointIndex(point);
    // 航点编辑优先。允许只读研判与复盘选站，点选雷达不派发航线指令。
    if (layer && (readOnly || hitIndex < 0) && !event.shiftKey) {
      const hit = radarAt(point);
      if (hit) {
        const same = mapSelection?.kind === "RADAR" && mapSelection.id === hit.id;
        onMapSelectionChange?.(same ? null : { kind: "RADAR", id: hit.id });
        return;
      }
    }
    if (readOnly) return;
    if (hitIndex >= 0) {
      onSelect(hitIndex);
      return;
    }
    if (editable) {
      const hasRecovery = mission.route.waypoints.at(-1)?.kind === "RECOVERY";
      const newIndex = mission.route.waypoints.length - Number(hasRecovery);
      if (hasRecovery && editMode === "RUNNING" && mission.route.activeWaypointIndex >= newIndex) return;
      dispatch({ type: "ADD_WAYPOINT", position: screenToWorld(canvas, view, event.clientX, event.clientY) });
      onSelect(newIndex);
    } else {
      onSelect(null);
    }
  };

  // 抬手后才提交点选。手势拖动或双指捏合不能新增航点。
  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    camera.down(event);
    setDraggingIndex(null);
    if (event.button !== 0 || camera.multitouch() || readOnly || !editable) return;
    const index = findWaypointIndex(clientToCanvas(event.currentTarget, event.clientX, event.clientY));
    if (index >= 0 && canEditWaypoint(mission.route, index, editMode)) setDraggingIndex(index);
  };

  const endGesture = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (camera.up(event) && event.type === "pointerup") activate(event);
    setDraggingIndex(null);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (camera.move(event, draggingIndex !== null)) return;
    if (draggingIndex === null) {
      if (layer && event.pointerType === "mouse") {
        const point = clientToCanvas(canvas, event.clientX, event.clientY);
        const selectable = !event.shiftKey && radarAt(point) && (readOnly || findWaypointIndex(point) < 0);
        canvas.style.cursor = selectable ? "pointer" : "";
      }
      return;
    }
    if (draggingIndex !== selectedIndex) onSelect(draggingIndex);
    dispatch({ type: "MOVE_WAYPOINT", index: draggingIndex, position: screenToWorld(canvas, view, event.clientX, event.clientY) });
  };

  return <>
    <MapZoom camera={camera} canvas={canvasRef} />
    <canvas
      ref={canvasRef}
      className="tactical-map"
      aria-label={copy.canvas.mapLabel}
      aria-busy={pending || undefined}
      data-contour-loading={requested !== undefined && sheet?.width !== contourSizes[requested] || undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endGesture}
      onPointerCancel={endGesture}
      onContextMenu={event => event.preventDefault()}
    />
  </>;
}
