import { describe, expect, it } from "vitest";
import { ensurePcbDrills, pcbDrill } from "../../src/project/drills";
import { completeDrillingTools } from "../../src/project/manufacturing-chain";
import { createOperation, mergeWorkshopTools, newProject, seedTools, type Layer } from "../../src/project/model";

describe("Bibliothèque de forets par diamètre exact", () => {
  it("rend disponibles tous les dixièmes de 0,1 à 3,2 mm dans Mes outils", () => {
    const drills = seedTools().filter((tool) => tool.kind === "drill");
    expect(drills.map((tool) => tool.diameter)).toEqual(Array.from({ length: 32 }, (_, i) => (i + 1) / 10));
    expect(drills.every((tool) => tool.category === "my-tools")).toBe(true);
    expect(drills.find((tool) => tool.diameter === 1)?.id).toBe("drill10");
  });

  it("ajoute les diamètres intermédiaires sans prendre un foret voisin", () => {
    const original = [{ ...pcbDrill(.8), feedZ: 17, name: "Mon foret réglé" }];
    const tools = ensurePcbDrills(original, [.8, .804, .35, .254, 4.25]);
    expect(tools).toHaveLength(5);
    expect(tools[0]).toEqual(original[0]);
    const layer: Layer = { id: "drill", name: "test.drl", kind: "drill", visible: true, text: "" };
    expect(createOperation(layer, tools, "drill", .804).toolId).toBe(tools[1].id);
    expect(createOperation(layer, original, "drill", 1).toolId).toBe("");
  });

  it("répare l’ancien perçage Ø1 affecté au foret Ø0,8 sans changer profondeur ni XY", () => {
    const project = newProject([pcbDrill(.8)]);
    const layer: Layer = { id: "drill", name: "test.drl", kind: "drill", visible: true, text: "" };
    project.layers = [layer];
    const operation = createOperation(layer, project.tools, "drill", 1);
    operation.toolId = "drill08";
    operation.params.depth = 3;
    project.operations = [operation];
    const next = completeDrillingTools(project);
    expect(next.operations[0]).toEqual({ ...operation, toolId: "drill10" });
    expect(next.manufacturing).toEqual(project.manufacturing);
    expect(project.tools).toHaveLength(1);
  });

  it("complète une bibliothèque sauvegardée sans effacer ses réglages ni dupliquer", () => {
    const custom = { ...pcbDrill(.8), category: "examples" as const, example: true, feedZ: 21 };
    const merged = mergeWorkshopTools([custom]);
    expect(merged.find((tool) => tool.id === custom.id)).toMatchObject({ category: "my-tools", feedZ: 21, diameter: .8 });
    expect(mergeWorkshopTools(merged)).toEqual(merged);
  });
});
