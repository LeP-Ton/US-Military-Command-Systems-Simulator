import type { AircraftState } from "../domain/types";
import type { FleetModel } from "./mapOverlay";

// 顶栏沿用 F-117 机头朝左的侧影。B 型用开启的升力风扇舱门和偏转喷口区分。
export function F35Mark({ model }: { model: FleetModel }) {
  const vertical = model === "F-35B";
  return <div className="brand-mark fleet-brand" aria-hidden="true">
    <svg className="brand-aircraft-silhouette" viewBox="0 0 240 80" fill="#fac93e">
      <path d="M149 39 193 8 212 8 199 37 193 43Z" />
      {vertical && <path d="M106 32 97 3 104 4 117 31Z" />}
      <path fillRule="evenodd" d="M5 50 Q16 44 46 37 L57 29 Q68 21 82 25 L98 30 148 34 182 38 201 40
        235 46 222 49 201 49 195 55 166 57 156 60 79 60 62 57 40 56 32 54 13 53Z
        M53 38 61 31 Q71 24 82 28 L91 32 81 37Z" />
      <path d={vertical ? "M181 53 203 48 213 62 194 71Z" : "M192 42 218 44 218 53 193 55Z"} fill="#ebb43a" />
      <path d="M79 42 103 39 92 54 82 53Z" fill="#795a19" />
      <path d="M92 54 103 39 186 46 145 49Z" fill="#ffdc67" />
      <path d="M102 48 185 46 162 50 95 54Z" fill="#c98f24" />
    </svg>
  </div>;
}

// 地图和图例共用俯视轮廓。原点为机身中心，机头朝上，长度与 F-117 一致。
const outline = `M0 -24 Q3 -21 3.7 -13 L6 -10 6 -6 17 3 17 6.5 6 8.5 6 10 11.5 16 11.5 20
  5 18 3.5 21 3 23 -3 23 -3.5 21 -5 18 -11.5 20 -11.5 16 -6 10 -6 8.5 -17 6.5 -17 3
  -6 -6 -6 -10 -3.7 -13 Q-3 -21 0 -24Z`;

export function F35Legend() {
  return <svg width="13" height="16" viewBox="-18 -24 36 48" aria-hidden="true">
    <path d={outline} fill="#f2bd4a" />
  </svg>;
}

function createPaths() {
  return {
    body: new Path2D(outline),
    canopy: new Path2D("M0 -18 Q3 -14 1.6 -9 L0 -8 -1.6 -9 Q-3 -14 0 -18Z"),
    fins: new Path2D("M3 7 9 15 8 18 4 14Z M-3 7 -9 15 -8 18 -4 14Z M-3 19H3V22H-3Z"),
    fan: new Path2D("M-2.8 -6 H2.8 L3 -1 0 1 -3 -1Z"),
  };
}

// 延迟创建并复用路径，避免每次战场刷新都解析每架飞机的轮廓。
let paths: ReturnType<typeof createPaths> | undefined;

export function drawF35(context: CanvasRenderingContext2D, model: FleetModel, aircraft: AircraftState, color: string) {
  const shape = (paths ??= createPaths());
  context.save();
  context.translate(aircraft.position.x, aircraft.position.y);
  context.rotate(aircraft.headingDegrees * Math.PI / 180);
  context.lineJoin = "round";
  context.strokeStyle = "#07100e";
  context.lineWidth = 2;
  context.stroke(shape.body);
  context.fillStyle = color;
  context.fill(shape.body);
  context.fillStyle = "#07100e";
  context.globalAlpha = 0.75;
  context.fill(shape.canopy);
  context.globalAlpha = 0.32;
  context.fill(shape.fins);
  if (model === "F-35B") {
    context.lineWidth = 1.3;
    context.stroke(shape.fan);
  }
  context.restore();
}
