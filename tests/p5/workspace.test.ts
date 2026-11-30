import { describe, expect, it } from "vitest";
import { newProject } from "../../src/project/model";
import { planMachiningProbeGrid, probeMoveBlocker, probeTravelBlocker } from "../../src/probe/workspace";
import type { Segment } from "../../src/cam/contracts";
import type { ProbeSettings } from "../../src/probe/planning";

const settings: ProbeSettings = { mode: "direct-copper", plateThickness: 0, searchFeed: 50, maxTravel: 5, retractHeight: 2, doubleProbe: false, secondFeed: 10 };
const manufacturing = () => ({ ...newProject().manufacturing, stockConfigured: true, stockWidth: 100, stockHeight: 80 });
const rectangle = (x: number, y: number, width: number, height: number) => [
  { x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }, { x, y },
];
const segment = (x1: number, y1: number, x2: number, y2: number): Segment => ({
  from: { x: x1, y: y1, z: -.1 }, to: { x: x2, y: y2, z: -.1 }, rapid: false, line: 1, feed: 100,
});

describe("Zone de palpage sur la plaque physique", () => {
  it("mesure seulement la zone gravée et conserve les marges des limites physiques", () => {
    const plan = planMachiningProbeGrid([segment(20, 20, 40, 30)], manufacturing(), 5, settings, [rectangle(10, 10, 60, 50)], .1);
    expect(plan.area).toEqual({ minX: 20, maxX: 40, minY: 20, maxY: 30 });
    expect(plan.points).toHaveLength(15);
    expect(plan.blockedCount).toBe(0);
  });

  it.each([0, .1])("ne transforme pas le contour du dessin en fixation sur une plaque plus grande (rayon %s)", (radius) => {
    const plan = planMachiningProbeGrid([segment(11, 20, 40, 30)], manufacturing(), 5, settings, [rectangle(10, 10, 60, 50)], radius);
    expect(plan.blockedCount).toBe(0);
    expect(plan.points[0].blockedBy).toBeNull();
  });

  it("refuse de traverser une mâchoire entre deux points accessibles", () => {
    const m = manufacturing();
    m.forbiddenZones = [{ id: "jaw", name: "Mâchoire", x: 25, y: 18, width: 1, height: 10 }];
    expect(probeMoveBlocker({ x: 20, y: 20 }, { x: 20, y: 20 }, m)).toBeNull();
    expect(probeMoveBlocker({ x: 30, y: 20 }, { x: 30, y: 20 }, m)).toBeNull();
    expect(probeMoveBlocker({ x: 20, y: 20 }, { x: 30, y: 20 }, m)).toMatch(/Mâchoire/);
    const plan = planMachiningProbeGrid([segment(20, 20, 40, 30)], m, 10, settings);
    expect(plan.points[1].blockedBy).toMatch(/Mâchoire/);
  });

  it("ne suppose pas que les découpes dessinées sont déjà usinées", () => {
    const outlines = [rectangle(10, 10, 60, 50), rectangle(30, 25, 10, 10)];
    expect(probeMoveBlocker({ x: 35, y: 30 }, { x: 35, y: 30 }, manufacturing(), outlines)).toBeNull();
    expect(probeMoveBlocker({ x: 29, y: 30 }, { x: 29, y: 30 }, manufacturing(), outlines)).toBeNull();
    expect(probeMoveBlocker({ x: 20, y: 30 }, { x: 50, y: 30 }, manufacturing(), outlines)).toBeNull();
  });

  it("ignore un contour de dessin ouvert et protège la bordure physique contre le palpage", () => {
    const closed = rectangle(10, 10, 60, 50);
    expect(probeMoveBlocker({ x: 20, y: 20 }, { x: 20, y: 20 }, manufacturing(), [closed.slice(0, -1)])).toBeNull();
    expect(probeMoveBlocker({ x: 20, y: 20 }, { x: 0, y: 0 }, manufacturing(), [closed])).toMatch(/fixations/);
  });
});

it("autorise le transfert relevé depuis XY0 tout en interdisant le palpage des bords et les mâchoires explicites", () => {
  const m = manufacturing(), from = {x:0,y:0}, to = {x:20,y:20};
  expect(probeMoveBlocker(from,from,m)).toMatch(/fixations/);
  expect(probeMoveBlocker(to,to,m)).toBeNull();
  expect(probeTravelBlocker(from,to,m)).toBeNull();
  m.forbiddenZones = [{id:"jaw",name:"Mâchoire",x:8,y:8,width:4,height:4}];
  expect(probeTravelBlocker(from,to,m)).toMatch(/Mâchoire/);
});

it.each([3,5])("respecte la marge physique de %s mm indépendamment du dessin réduit et décalé", (margin) => {
  const m={...manufacturing(), stockHeight:70, probeMargin:margin};
  const outline=[rectangle(5,5,90,60)];
  const plan=planMachiningProbeGrid([segment(6.2,6.2,94,60)],m,10,settings,outline,.1);
  expect(plan.blockedCount).toBe(0);
  for(const p of plan.points){
    expect(p.x).toBeGreaterThanOrEqual(margin+.1);
    expect(p.x).toBeLessThanOrEqual(100-margin-.1);
    expect(p.y).toBeGreaterThanOrEqual(margin+.1);
    expect(p.y).toBeLessThanOrEqual(70-margin-.1);
  }
  expect(probeMoveBlocker({x:margin-1,y:20},{x:margin-1,y:20},m,outline)).toMatch(/fixations/);
});
