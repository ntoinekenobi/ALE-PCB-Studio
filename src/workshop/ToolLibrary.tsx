import { useState } from "react";
import type { ToolProfile } from "../project/model";
import { uid } from "../project/model";
import { validateTool } from "../project/validation";
import { t } from "../i18n/fr";
import { pcbDrill, sameDrillDiameter } from "../project/drills";
export function ToolLibrary({
  tools,
  used,
  onChange,
}: {
  tools: ToolProfile[];
  used: Set<string>;
  onChange: (tools: ToolProfile[]) => Promise<void>;
}) {
  const [draft, setDraft] = useState<ToolProfile | null>(null),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const [drillDiameter, setDrillDiameter] = useState("1");
  const groups = [
    { label: "Mes outils", tools: tools.filter((tool) => tool.category === "my-tools" || (!tool.category && !tool.example)) },
  ];
  const persist = async (next: ToolProfile[]) => {
    setSaving(true);
    setError("");
    try {
      await onChange(next);
      setDraft(null);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="tool-library">
      <p className="notice">
        Les vitesses et profondeurs restent modifiables. Une fraise FishTail n’est pas automatiquement assimilée à un foret PCB.
      </p>
      <form className="form-grid" onSubmit={(event) => {
        event.preventDefault();
        try {
          const diameter = Number(drillDiameter.replace(",", "."));
          const tool = pcbDrill(diameter);
          const existing = tools.find((item) => item.kind === "drill" && sameDrillDiameter(item.diameter, diameter));
          setDraft(existing ? { ...existing } : { ...tool, id: uid() });
          setError("");
        } catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)); }
      }}>
        <label>Diamètre du foret (mm)
          <input aria-label="Diamètre du foret à ajouter" inputMode="decimal" value={drillDiameter} onChange={(event) => setDrillDiameter(event.target.value)} />
        </label>
        <button disabled={saving}>Ajouter ou modifier ce foret</button>
        <small>Ø0,1 à Ø3,2 mm par pas de 0,1 disponibles. Autres diamètres : saisie libre de 0,01 à 10 mm, ou ajout automatique depuis l’Excellon. Les paramètres restent modifiables.</small>
      </form>
      <button
        onClick={() =>
          setDraft({
            id: uid(),
            name: "Nouvelle pointe V",
            kind: "vbit",
            angle: 30,
            tipDiameter: 0.1,
            diameter: 3.175,
            feedXY: 100,
            feedZ: 30,
            spindle: 10000,
            example: false,
            category: "my-tools",
            experimental: true,
          })
        }
        disabled={saving}
      >
        {t("toolNew")}
      </button>
      <div className="tool-table">
        {groups.map((group) => <section className="tool-group" key={group.label}>
          <h3>{group.label}</h3>
          {group.tools.map((tool) => {
            const effective = tool.kind === "vbit" && tool.presetDepth !== undefined
              ? tool.tipDiameter + 2 * tool.presetDepth * Math.tan(tool.angle * Math.PI / 360)
              : null;
            return <div className="tool-row" key={tool.id}>
            <div>
              <strong>{tool.name}</strong>
              <small>
                {tool.kind === "vbit"
                  ? `${tool.angle}° · extrémité ${tool.tipDiameter} mm`
                  : `Ø ${tool.diameter} mm`}{" "}
                · {tool.reference ?? "sans référence"} · {tool.experimental ? "PARAMÈTRES EXPÉRIMENTAUX" : t("example")}
              </small>
              {(tool.manufacturer || tool.toolType || tool.material) && <small>{[tool.manufacturer, tool.toolType, tool.material].filter(Boolean).join(" · ")}</small>}
              {(tool.shankDiameter || tool.fluteLength || tool.overallLength) && <small>Queue Ø{tool.shankDiameter ?? "—"} mm · utile {tool.fluteLength ?? "—"} mm · totale {tool.overallLength ?? "—"} mm · {tool.flutes ?? "—"} dent(s)</small>}
              {effective !== null && <small>À {tool.presetDepth!.toFixed(3)} mm : diamètre effectif {effective.toFixed(4)} mm · {tool.presetPasses} passe · Auto-Level {tool.autoLevelSpacing} mm</small>}
              {tool.directCopperProbe && <small>Compatible palpage électrique direct du cuivre</small>}
              {tool.centerCutting && <small>Coupe au centre</small>}
            </div>
            <button
              aria-label={`Modifier ${tool.name}`}
              onClick={() => {
                setDraft({ ...tool });
                setError("");
              }}
              disabled={saving}
            >
              Modifier
            </button>
            <button
              aria-label={`Dupliquer ${tool.name}`}
              onClick={() =>
                setDraft({ ...tool, id: uid(), name: tool.name + " — copie" })
              }
              disabled={saving}
            >
              {t("duplicate")}
            </button>
            <button
              aria-label={`Supprimer ${tool.name}`}
              title={
                used.has(tool.id)
                  ? "Outil utilisé par une opération : changez son outil avant suppression"
                  : undefined
              }
              disabled={used.has(tool.id) || saving}
              onClick={() =>
                void persist(tools.filter((t) => t.id !== tool.id))
              }
            >
              {t("remove")}
            </button>
          </div>
          })}
        </section>)}
      </div>
      {draft && (
        <form
          className="tool-editor"
          onSubmit={(e) => {
            e.preventDefault();
            try {
              const validated = validateTool(draft);
              void persist(
                tools.some((t) => t.id === draft.id)
                  ? tools.map((t) => (t.id === draft.id ? validated : t))
                  : [...tools, validated],
              );
            } catch (e) {
              setError(String(e));
            }
          }}
        >
          <h3>{draft.name}</h3>
          <div className="form-grid">
            <label>
              {t("name")}
              <input
                aria-label="Nom de l’outil"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <label>
              {t("kind")}
              <select
                value={draft.kind}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    kind: e.target.value as ToolProfile["kind"],
                  })
                }
              >
                <option value="vbit">Pointe V</option>
                <option value="endmill">Fraise cylindrique</option>
                <option value="drill">Foret PCB</option>
              </select>
            </label>
            {([
              { key: "reference", label: "Référence" },
              { key: "manufacturer", label: "Fabricant" },
              { key: "toolType", label: "Type détaillé" },
              { key: "material", label: "Matériau" },
            ] as const).map(({ key, label }) => (
              <label key={key}>{label}
                <input aria-label={`Outil · ${label}`} value={draft[key] ?? ""} onChange={(event) => setDraft({ ...draft, [key]: event.target.value || undefined })}/>
              </label>
            ))}
            {(
              [
                "angle",
                "tipDiameter",
                "diameter",
                "feedXY",
                "feedZ",
                "spindle",
              ] as const
            ).map((key) => (
              <label key={key}>
                {t(key)}
                <input
                  aria-label={`Outil · ${t(key)}`}
                  type="number"
                  step="any"
                  value={Number.isNaN(draft[key]) ? "" : draft[key]}
                  onChange={(e) =>
                    setDraft({ ...draft, [key]: e.target.valueAsNumber })
                  }
                />
              </label>
            ))}
            {([
              { key: "flutes", label: "Nombre de dents" },
              { key: "shankDiameter", label: "Diamètre de queue" },
              { key: "fluteLength", label: "Longueur utile" },
              { key: "overallLength", label: "Longueur totale" },
              { key: "presetDepth", label: "Profondeur expérimentale" },
              { key: "presetPasses", label: "Passes expérimentales" },
              { key: "autoLevelSpacing", label: "Grille Auto-Level" },
            ] as const).map(({ key, label }) => (
              <label key={key}>{label}
                <input aria-label={`Outil · ${label}`} type="number" step="any" value={draft[key] ?? ""} onChange={(event) => setDraft({ ...draft, [key]: event.target.value === "" ? undefined : event.target.valueAsNumber })}/>
              </label>
            ))}
            {([
              { key: "centerCutting", label: "Coupe au centre" },
              { key: "directCopperProbe", label: "Palpage cuivre direct" },
              { key: "experimental", label: "Paramètres expérimentaux" },
            ] as const).map(({ key, label }) => (
              <label className="check-row" key={key}><input type="checkbox" checked={draft[key] ?? false} onChange={(event) => setDraft({ ...draft, [key]: event.target.checked })}/>{label}</label>
            ))}
          </div>
          <button className="primary" disabled={saving}>
            {saving ? "Enregistrement…" : t("saveTool")}
          </button>
          <button type="button" onClick={() => setDraft(null)}>
            Annuler
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}
