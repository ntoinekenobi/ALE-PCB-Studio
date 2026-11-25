import { useState } from "react";
import type { ToolProfile } from "../project/model";
import { uid } from "../project/model";
import { validateTool } from "../project/validation";
import { t } from "../i18n/fr";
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
        {t("example")}. Les fraises et forets peuvent être catalogués ; leur
        génération CAM reste hors P1.
      </p>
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
            example: true,
          })
        }
        disabled={saving}
      >
        {t("toolNew")}
      </button>
      <div className="tool-table">
        {tools.map((tool) => (
          <div className="tool-row" key={tool.id}>
            <div>
              <strong>{tool.name}</strong>
              <small>
                {tool.kind === "vbit"
                  ? `${tool.angle}° · extrémité ${tool.tipDiameter} mm`
                  : `Ø ${tool.diameter} mm`}{" "}
                · {t("example")}
              </small>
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
        ))}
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
