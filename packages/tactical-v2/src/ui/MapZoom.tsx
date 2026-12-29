import { useEffect, useState, type RefObject } from "react";
import { useI18n } from "../../../tactical/src/i18n/I18n";
import { gameConfig } from "../../../tactical/src/config/gameConfig";
import type { useMapCamera } from "./mapCamera";

interface Props {
  camera: ReturnType<typeof useMapCamera>;
  canvas: RefObject<HTMLCanvasElement>;
}

export function MapZoom({ camera, canvas }: Props) {
  const zh = useI18n().language === "zh";
  const { zoom } = camera.view;
  const label = zh ? "还原全图" : "Fit entire map";
  const [side, setSide] = useState(0);
  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setSide(node.clientWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, [canvas]);
  const scale = side * zoom / gameConfig.world.width;
  const km = [200, 100, 50, 25, 20, 10, 5].find(n => n * scale <= 96) ?? 5;
  return <div className="map-zoom" role="group" aria-label={zh ? "地图缩放" : "Map zoom"}>
    <div className="zoom-buttons">
      <button aria-label={zh ? "缩小" : "Zoom out"} disabled={zoom <= 1} onClick={() => camera.step(-1)}>−</button>
      <button title={label} aria-label={label} onClick={camera.reset}>
        <strong>{Number(zoom.toFixed(1))}×</strong>
        <span>{zh ? "全图" : "Fit"}</span>
      </button>
      <button aria-label={zh ? "放大" : "Zoom in"} disabled={zoom >= 6} onClick={() => camera.step(1)}>+</button>
    </div>
    <div className="distance-scale">{km} km<i style={{ width: km * scale }} /></div>
  </div>;
}
