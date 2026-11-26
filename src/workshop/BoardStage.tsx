import { useEffect, useMemo, useRef, useState } from "react";
import type { CopperPolygon, Point } from "../cam/contracts";
import type {
  DisplayPrefs,
  Layer,
  LayerGeometry,
  ManufacturingSetup,
  Operation,
  WorkshopResult,
} from "../project/model";
import { simulationPosition } from "../project/simulation";
import {
  copperTransformLabel,
  transformPoint,
  usefulWorkArea,
  workOrigin,
} from "../project/transforms";
import { t } from "../i18n/fr";

interface Props {
  layers: Layer[];
  geometry: LayerGeometry[];
  result: WorkshopResult | null;
  progress: number;
  display: DisplayPrefs;
  manufacturing: ManufacturingSetup;
  operation: Operation | undefined;
  setDisplay: (
    key: keyof DisplayPrefs,
    value: DisplayPrefs[keyof DisplayPrefs],
  ) => void;
}
const colors = {
  top: "#ce985e",
  bottom: "#6e9acb",
  outline: "#e7e8db",
  drill: "#b4d2e0",
  job: "#77c9b5",
  unknown: "#d589b3",
};
export function BoardStage({
  layers,
  geometry,
  result,
  progress,
  display,
  manufacturing,
  operation,
  setDisplay,
}: Props) {
  const host = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 700, h: 540 }),
    [camera, setCamera] = useState({ x: 10, y: 10, scale: 15 });
  const [cursor, setCursor] = useState<Point | null>(null),
    [measure, setMeasure] = useState(false),
    [points, setPoints] = useState<Point[]>([]);
  const drag = useRef<{ x: number; y: number; camera: typeof camera } | null>(
    null,
  );
  const bounds = useMemo(() => {
    const visual = geometry.filter(
      (g) => layers.find((l) => l.id === g.id)?.kind !== "job",
    );
    const eligible = visual.filter(
      (g) => layers.find((l) => l.id === g.id)?.kind === "outline",
    );
    const list = eligible.length ? eligible : visual;
    return list.length
      ? {
          minX: Math.min(...list.map((g) => g.bounds.minX)),
          maxX: Math.max(...list.map((g) => g.bounds.maxX)),
          minY: Math.min(...list.map((g) => g.bounds.minY)),
          maxY: Math.max(...list.map((g) => g.bounds.maxY)),
        }
      : null;
  }, [geometry, layers]);
  const mirrorAxis =
    manufacturing.mirrorAxisX ??
    (() => {
      const reference =
        geometry.find(
          (item) =>
            layers.find((layer) => layer.id === item.id)?.kind === "outline",
        ) ?? geometry.find((item) => item.id === operation?.layerId);
      return reference
        ? (reference.bounds.minX + reference.bounds.maxX) / 2
        : bounds
          ? (bounds.minX + bounds.maxX) / 2
          : 0;
    })();
  const mirrorAxisY =
    manufacturing.mirrorAxisY ??
    (() => {
      const reference =
        geometry.find(
          (item) =>
            layers.find((layer) => layer.id === item.id)?.kind === "outline",
        ) ?? geometry.find((item) => item.id === operation?.layerId);
      return reference
        ? (reference.bounds.minY + reference.bounds.maxY) / 2
        : bounds
          ? (bounds.minY + bounds.maxY) / 2
          : 0;
    })();
  const transformedView = display.viewMode !== "source";
  const machiningView = display.viewMode === "machining";
  const origin=workOrigin(manufacturing), usefulArea=usefulWorkArea(manufacturing);
  const viewOffset={
    x:manufacturing.placementX-(machiningView?origin.x:0),
    y:manufacturing.placementY-(machiningView?origin.y:0),
  };
  const stockViewOrigin={
    x:manufacturing.stockOriginX-(machiningView?origin.x:0),
    y:manufacturing.stockOriginY-(machiningView?origin.y:0),
  };
  const displayPoint = (point: Point): Point => {
    if (!transformedView) return point;
    return transformPoint(point, {
      mirrorX:
        operation?.side === "bottom" &&
        manufacturing.bottomTransform === "mirror-x",
      mirrorY:
        operation?.side === "bottom" &&
        manufacturing.bottomTransform === "mirror-y",
      axisX: mirrorAxis,
      axisY: mirrorAxisY,
      offsetX: viewOffset.x,
      offsetY: viewOffset.y,
    });
  };
  const fit = () => {
    const visual = geometry.filter(
      (g) => layers.find((l) => l.id === g.id)?.kind !== "job",
    );
    if (!visual.length) {
      setCamera({ x: 10, y: 10, scale: 15 });
      return;
    }
    const points=visual.flatMap(g=>[
      displayPoint({x:g.bounds.minX,y:g.bounds.minY}),
      displayPoint({x:g.bounds.maxX,y:g.bounds.maxY}),
    ]);
    if(transformedView&&manufacturing.stockConfigured)points.push(
      {x:stockViewOrigin.x,y:stockViewOrigin.y},
      {x:stockViewOrigin.x+manufacturing.stockWidth,y:stockViewOrigin.y+manufacturing.stockHeight},
    );
    const x0 = Math.min(...points.map(point=>point.x)),
      x1 = Math.max(...points.map(point=>point.x)),
      y0 = Math.min(...points.map(point=>point.y)),
      y1 = Math.max(...points.map(point=>point.y));
    setCamera({
      x: (x0 + x1) / 2,
      y: (y0 + y1) / 2,
      scale: Math.max(
        0.05,
        Math.min(
          (size.w - 120) / (x1 - x0 + 3),
          (size.h - 120) / (y1 - y0 + 3),
        ),
      ),
    });
  };
  useEffect(() => {
    const o = new ResizeObserver(([e]) =>
      setSize({ w: e.contentRect.width, h: e.contentRect.height }),
    );
    o.observe(host.current!);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    fit();
    setPoints([]);
  }, [geometry,display.viewMode,manufacturing.stockConfigured,manufacturing.stockWidth,manufacturing.stockHeight,manufacturing.stockOriginX,manufacturing.stockOriginY,manufacturing.probeMargin,manufacturing.placementX,manufacturing.placementY,manufacturing.bottomTransform]);
  useEffect(() => {
    const el = host.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect(),
        px = e.clientX - r.left - size.w / 2,
        py = e.clientY - r.top - size.h / 2;
      setCamera((c) => {
        const scale = Math.max(
          0.1,
          Math.min(2000, c.scale * Math.exp(-e.deltaY * 0.0015)),
        );
        return {
          x: c.x + px / c.scale - px / scale,
          y: c.y - py / c.scale + py / scale,
          scale,
        };
      });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [size]);
  const sx = (x: number) => size.w / 2 + (x - camera.x) * camera.scale,
    sy = (y: number) => size.h / 2 - (y - camera.y) * camera.scale;
  const fromEvent = (e: { clientX: number; clientY: number }): Point => {
    const r = host.current!.getBoundingClientRect();
    return {
      x: camera.x + (e.clientX - r.left - size.w / 2) / camera.scale,
      y: camera.y - (e.clientY - r.top - size.h / 2) / camera.scale,
    };
  };
  const target = 60 / camera.scale,
    power = 10 ** Math.floor(Math.log10(target)),
    step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= target)!;
  const x0 = camera.x - size.w / 2 / camera.scale,
    y0 = camera.y - size.h / 2 / camera.scale;
  const xs = Array.from(
    { length: Math.min(100, Math.ceil(size.w / camera.scale / step) + 1) },
    (_, i) => Math.ceil(x0 / step) * step + i * step,
  );
  const ys = Array.from(
    { length: Math.min(100, Math.ceil(size.h / camera.scale / step) + 1) },
    (_, i) => Math.ceil(y0 / step) * step + i * step,
  );
  useEffect(() => {
    const el = canvas.current!,
      ctx = el.getContext("2d")!,
      ratio = window.devicePixelRatio || 1;
    el.width = Math.round(size.w * ratio);
    el.height = Math.round(size.h * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    if (display.grid) {
      ctx.strokeStyle = "#22323a";
      ctx.lineWidth = 1;
      for (const x of xs) {
        ctx.beginPath();
        ctx.moveTo(sx(x), 0);
        ctx.lineTo(sx(x), size.h);
        ctx.stroke();
      }
      for (const y of ys) {
        ctx.beginPath();
        ctx.moveTo(0, sy(y));
        ctx.lineTo(size.w, sy(y));
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.translate(size.w / 2, size.h / 2);
    ctx.scale(camera.scale, -camera.scale);
    ctx.translate(-camera.x, -camera.y);
    if (transformedView && manufacturing.stockConfigured) {
      ctx.fillStyle = "#233039";
      ctx.strokeStyle = "#8ba0aa";
      ctx.lineWidth = 1.5 / camera.scale;
      ctx.fillRect(
        stockViewOrigin.x,
        stockViewOrigin.y,
        manufacturing.stockWidth,
        manufacturing.stockHeight,
      );
      ctx.strokeRect(
        stockViewOrigin.x,
        stockViewOrigin.y,
        manufacturing.stockWidth,
        manufacturing.stockHeight,
      );
      const margin=manufacturing.probeMargin;
      if(margin>=0&&manufacturing.stockWidth>2*margin&&manufacturing.stockHeight>2*margin){
        ctx.strokeStyle="#f3c66f";
        ctx.lineWidth=1.5/camera.scale;
        ctx.setLineDash([5/camera.scale,3/camera.scale]);
        ctx.strokeRect(
          machiningView?usefulArea.minX:manufacturing.stockOriginX+margin,
          machiningView?usefulArea.minY:manufacturing.stockOriginY+margin,
          manufacturing.stockWidth-2*margin,
          manufacturing.stockHeight-2*margin,
        );
        ctx.setLineDash([]);
      }
    }
    for (const zone of transformedView ? manufacturing.forbiddenZones : []) {
      const zoneX=zone.x-(machiningView?origin.x:0),zoneY=zone.y-(machiningView?origin.y:0);
      ctx.fillStyle = "#ff596955";
      ctx.strokeStyle = "#ff7783";
      ctx.lineWidth = 1.5 / camera.scale;
      ctx.fillRect(zoneX, zoneY, zone.width, zone.height);
      ctx.strokeRect(zoneX, zoneY, zone.width, zone.height);
    }
    const drawSet = (polys: CopperPolygon[], color: string, alpha = 1) => {
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha;
      for (const poly of polys) {
        const p = new Path2D();
        for (const ring of [poly.outer, ...poly.holes]) {
          ring.forEach((v, i) => (i ? p.lineTo(v.x, v.y) : p.moveTo(v.x, v.y)));
          p.closePath();
        }
        ctx.fill(p, "evenodd");
      }
      ctx.globalAlpha = 1;
    };
    const ordered = [...layers].sort(
      (a, b) => (a.kind === "bottom" ? -1 : 0) - (b.kind === "bottom" ? -1 : 0),
    );
    for (const l of ordered) {
      if (!l.visible) continue;
      const g = geometry.find((g) => g.id === l.id);
      if (!g) continue;
      if (l.kind === "outline") {
        ctx.strokeStyle = colors.outline;
        ctx.lineWidth = 1.5 / camera.scale;
        ctx.setLineDash([5 / camera.scale, 3 / camera.scale]);
        for (const path of g.strokes) {
          ctx.beginPath();
          path.map((point) => displayPoint(point)).forEach((v, i) =>
              i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y),
            );
          ctx.stroke();
        }
        ctx.setLineDash([]);
      } else if (l.kind === "drill") {
        for (const h of g.drills) {
          const point = displayPoint(h);
          ctx.beginPath();
          ctx.arc(point.x, point.y, h.diameter / 2, 0, Math.PI * 2);
          ctx.fillStyle = "#0c161d";
          ctx.fill();
          ctx.lineWidth = 1 / camera.scale;
          ctx.strokeStyle = h.plated ? "#f9deaf" : "#a5cbe4";
          ctx.stroke();
        }
      } else {
        const active = result?.cam.board.name === l.name;
        const showPreserved =
          display.viewMode === "machining" && display.compare && active;
        const transformed = (showPreserved ? result!.preserved : g.copper).map((polygon) => ({
          outer: polygon.outer.map((point) =>
            showPreserved ? point : displayPoint(point),
          ),
          holes: polygon.holes.map((hole) =>
            hole.map((point) =>
              showPreserved ? point : displayPoint(point),
            ),
          ),
        }));
        drawSet(
          transformed,
          colors[l.kind],
          l.kind === "bottom" ? 0.65 : 1,
        );
      }
    }
    if (result && display.viewMode === "machining") {
      if (display.swept) drawSet(result.swept, "#4de0c0", 0.35);
      if (display.paths) {
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        for (const s of result.cam.analysis.segments) {
          if (s.rapid && !display.rapids) continue;
          ctx.strokeStyle = s.rapid ? "#7c8eaa" : "#57e0c8";
          ctx.lineWidth = (s.rapid ? 1 : 1.2) / camera.scale;
          ctx.setLineDash(s.rapid ? [4 / camera.scale, 4 / camera.scale] : []);
          ctx.beginPath();
          ctx.moveTo(s.from.x, s.from.y);
          ctx.lineTo(s.to.x, s.to.y);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      for (const p of result.cam.problems) {
        ctx.lineWidth = 2 / camera.scale;
        ctx.strokeStyle = "#ff727d";
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6 / camera.scale, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }, [
    layers,
    geometry,
    result,
    display,
    camera,
    size,
    manufacturing,
    operation,
  ]);
  const toolPoint =
    result && display.viewMode === "machining"
      ? simulationPosition(result, progress)
      : null;
  const end = points.length === 1 ? cursor : points[1],
    distance =
      points[0] && end
        ? Math.hypot(points[0].x - end.x, points[0].y - end.y)
        : null;
  const tickFormat = (v: number) =>
    Math.abs(v) < 1e-8 ? "0" : Number(v.toFixed(3)).toString();
  return (
    <section className="stage-shell">
      <div className="view-toolbar">
        <div className="segmented">
          <button onClick={fit}>{t("fit")}</button>
          <button
            aria-pressed={measure}
            className={measure ? "active" : ""}
            onClick={() => {
              setMeasure(!measure);
              setPoints([]);
            }}
          >
            {t("measure")}
          </button>
        </div>
        <label className="view-mode-select">
          Vue
          <select
            aria-label="Vue géométrique"
            value={display.viewMode}
            onChange={(event) =>
              setDisplay(
                "viewMode",
                event.target.value as DisplayPrefs["viewMode"],
              )
            }
          >
            <option value="source">Originale du Gerber</option>
            <option value="physical">Physique côté cuivre</option>
            <option value="machining">Utilisée pour l’usinage</option>
          </select>
        </label>
        <span data-testid="board-dimensions">
          {bounds
            ? `${(bounds.maxX - bounds.minX).toFixed(3)} × ${(bounds.maxY - bounds.minY).toFixed(3)} mm`
            : "—"}
        </span>
      </div>
      <div
        className={`pcb-stage ${measure ? "measuring" : ""}`}
        ref={host}
        tabIndex={0}
        aria-label="Vue du PCB"
        data-testid="pcb-stage"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setPoints([]);
            setMeasure(false);
          }
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.button !== 1) return;
          if (measure && !e.shiftKey && e.button === 0) {
            const p = fromEvent(e);
            setPoints((v) => (v.length >= 2 ? [p] : [...v, p]));
            return;
          }
          drag.current = { x: e.clientX, y: e.clientY, camera };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          setCursor(fromEvent(e));
          const d = drag.current;
          if (d)
            setCamera({
              ...d.camera,
              x: d.camera.x - (e.clientX - d.x) / d.camera.scale,
              y: d.camera.y + (e.clientY - d.y) / d.camera.scale,
            });
        }}
        onPointerUp={(e) => {
          drag.current = null;
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            e.currentTarget.releasePointerCapture(e.pointerId);
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onPointerLeave={() => {
          if (!drag.current) setCursor(null);
        }}
      >
        <canvas
          ref={canvas}
          aria-label={
            display.viewMode === "source"
              ? "Vue originale du Gerber en coordonnées source"
              : display.viewMode === "physical"
                ? "Vue physique du cuivre transformé"
                : "Vue d’usinage correspondant au G-Code"
          }
          role="img"
        />
        <svg
          className="stage-overlay"
          width={size.w}
          height={size.h}
          aria-hidden="true"
        >
          <rect width={size.w} height="23" fill="#17232c" />
          <rect width="38" height={size.h} fill="#17232c" />
          {xs.map((x) => (
            <g key={x}>
              <path d={`M${sx(x)} 18v5`} stroke="#7a8c98" />
              <text x={sx(x) + 3} y="14">
                {tickFormat(x)}
              </text>
            </g>
          ))}
          {ys.map((y) => (
            <g key={y}>
              <path d={`M33 ${sy(y)}h5`} stroke="#7a8c98" />
              <text x="4" y={sy(y) - 4}>
                {tickFormat(y)}
              </text>
            </g>
          ))}
          <rect width="38" height="23" fill="#17232c" />
          <text x="5" y="14">
            mm
          </text>
          <path
            d={`M${sx(0) - 12} ${sy(0)}h32 M${sx(0)} ${sy(0) + 12}v-32`}
            stroke="#c8dbe1"
          />
          <text x={sx(0) + 22} y={sy(0) + 12}>
            O · 0,0
          </text>
          {toolPoint && (
            <g transform={`translate(${sx(toolPoint.x)},${sy(toolPoint.y)})`}>
              <circle
                r={Math.max(5, (result!.cam.diameter * camera.scale) / 2)}
                fill="#ffffff44"
                stroke="white"
              />
              <path d="M-10 0h20 M0-10v20" stroke="white" />
            </g>
          )}
          {points[0] && end && (
            <g>
              <path
                d={`M${sx(points[0].x)} ${sy(points[0].y)}L${sx(end.x)} ${sy(end.y)}`}
                stroke="#ffdc7a"
                strokeWidth="2"
              />
              <circle
                cx={sx(points[0].x)}
                cy={sy(points[0].y)}
                r="4"
                fill="#ffdc7a"
              />
              <circle cx={sx(end.x)} cy={sy(end.y)} r="4" fill="#ffdc7a" />
            </g>
          )}
        </svg>
        {!geometry.length && (
          <div className="empty-stage">
            <span className="crosshair">＋</span>
            <h2>{t("empty")}</h2>
            <p>{t("emptyHelp")}</p>
          </div>
        )}
        {distance !== null && (
          <output className="measurement" data-testid="measurement">
            Distance : {distance.toFixed(3)} mm
            {points.length === 1 ? " · choisissez le second point" : ""}
          </output>
        )}
        <span className="zoom-label" data-testid="zoom-scale">
          {camera.scale.toFixed(1)} px/mm
        </span>
      </div>
      <div className="view-options">
        {(["grid", "paths", "rapids", "swept", "compare"] as const).map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={display[k]}
              onChange={(e) => setDisplay(k, e.target.checked)}
            />
            {t(k)}
          </label>
        ))}
      </div>
      <div className="view-status">
        <span data-testid="cursor">
          {cursor
            ? `X ${cursor.x.toFixed(3)}  Y ${cursor.y.toFixed(3)} mm`
            : "X —  Y —"}
        </span>
        <span data-testid="view-transformation">
          {display.viewMode === "source"
            ? "Vue originale · coordonnées du fichier Gerber · aucune transformation"
            : `${display.viewMode === "physical" ? "Vue physique côté cuivre" : "Vue d’usinage et G-Code"} · ${operation?.side === "bottom" ? copperTransformLabel(manufacturing.bottomTransform) : "Aucune transformation — face F.Cu"}`}
        </span>
        {transformedView&&manufacturing.stockConfigured&&<span data-testid="usable-area">{machiningView?`Cadre utile CNC : X${usefulArea.minX.toFixed(1)}–${usefulArea.maxX.toFixed(1)} · Y${usefulArea.minY.toFixed(1)}–${usefulArea.maxY.toFixed(1)} mm`:`Cadre utile physique : X${(manufacturing.stockOriginX+manufacturing.probeMargin).toFixed(1)}–${(manufacturing.stockOriginX+manufacturing.stockWidth-manufacturing.probeMargin).toFixed(1)} · Y${(manufacturing.stockOriginY+manufacturing.probeMargin).toFixed(1)}–${(manufacturing.stockOriginY+manufacturing.stockHeight-manufacturing.probeMargin).toFixed(1)} mm`} · marge {manufacturing.probeMargin.toFixed(1)} mm</span>}
        {transformedView&&Math.abs(manufacturing.placementX)<1e-9&&Math.abs(manufacturing.placementY)<1e-9&&<span data-testid="gerber-origin">{machiningView?`Zéro CNC = point Gerber X${origin.x.toFixed(1)} Y${origin.y.toFixed(1)} · source inchangée`:`Gerber non déplacé · origine source en bas à gauche`}</span>}
      </div>
    </section>
  );
}
