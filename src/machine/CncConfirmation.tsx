import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Modal } from "../workshop/Modal";

type Confirmation = { title: string; steps: string[]; accept: string };
type Pending = Confirmation & { id: number; context: string; resolve: (accepted: boolean) => void };

// UI-only gate: no transport, coordinates or G-Code are changed here.
export function useCncConfirmation(context: string) {
  const [visible, setVisible] = useState<Pending | null>(null);
  const pending = useRef<Pending | null>(null);
  const currentContext = useRef(context);
  const sequence = useRef(0);
  currentContext.current = context;
  const finish = useCallback((accepted: boolean) => {
    const request = pending.current;
    pending.current = null;
    setVisible(null);
    request?.resolve(accepted && request.context === currentContext.current);
  }, []);
  useEffect(() => {
    finish(false);
    return () => {
      pending.current?.resolve(false);
      pending.current = null;
    };
  }, [context, finish]);
  const confirm = useCallback((options: Confirmation): Promise<boolean> => {
    if (pending.current) return Promise.resolve(false);
    return new Promise(resolve => {
      const request = { ...options, id: ++sequence.current, context: currentContext.current, resolve };
      pending.current = request;
      setVisible(request);
    });
  }, []);
  const dialog = visible && createPortal(
    <div className="cnc-confirmation-layer">
      <Modal key={visible.id} title={visible.title} close={() => finish(false)}>
        <p className="cnc-confirmation-kicker">VÉRIFICATION AVANT DE CONTINUER</p>
        <ul className="cnc-confirmation-steps">{visible.steps.map(step => <li key={step}>{step}</li>)}</ul>
        <div className="cnc-confirmation-actions">
          <button type="button" onClick={() => finish(false)}>Annuler</button>
          <button type="button" className="cnc-confirmation-accept" onClick={() => finish(true)}>{visible.accept}</button>
        </div>
      </Modal>
    </div>, document.body);
  return { confirm, dialog };
}

export const attachProbeConfirmation = (action: string, mode: string, tool?: string): Confirmation => ({
  title: "Avez-vous fixé la sonde ?",
  steps: [
    ...(tool ? [`Outil à monter et à serrer : ${tool}. Après un changement d’outil, refaites le zéro Z sans modifier XY.`] : []),
    "Vérifiez que la broche est arrêtée avant de fixer la sonde et les pinces crocodiles.",
    mode === "direct-copper"
      ? "Fixez une pince sur l’outil et l’autre sur le cuivre, avec un bon contact électrique."
      : "Placez la plaque de palpage sous l’outil, raccordez la sonde et fixez la pince sur l’outil.",
    "Vérifiez les connexions et dégagez les câbles du trajet de l’outil.",
  ],
  accept: `Sonde fixée — ${action}`,
});

export const removeProbeConfirmation: Confirmation = {
  title: "Retirez la sonde et les pinces",
  steps: [
    "La mesure est terminée. Retirez la plaque de palpage si vous en utilisez une.",
    "Retirez les pinces crocodiles de l’outil et de la plaque, puis éloignez les câbles de la zone d’usinage.",
    "Cette confirmation ne lance ni la broche ni l’usinage.",
  ],
  accept: "Sonde et pinces retirées",
};

export const launchConfirmation = (action: string): Confirmation => ({
  title: "Sonde et pinces retirées ?",
  steps: [
    "Retirez la sonde, la plaque de palpage et toutes les pinces crocodiles. Éloignez les câbles de l’outil.",
    "Vérifiez que la plaque est fixée, que l’outil est serré et que la zone est dégagée.",
    `Vous allez lancer ${action}. Gardez la coupure physique accessible.`,
  ],
  accept: "Tout est retiré — lancer",
});

export const toolMountedConfirmation = (tool?: string, manualZero = false): Confirmation => ({
  title: "Montez le nouvel outil",
  steps: [`Montez et serrez ${tool ?? "l’outil sélectionné"}, broche à l’arrêt.`,
    "Conservez la position de la plaque et le zéro XY.",
    manualZero
      ? "La pointe est-elle déjà positionnée au zéro Z souhaité ? Confirmer enregistrera Z0 à la position actuelle, sans palpage ni mouvement."
      : "Refaites ensuite le zéro Z avec ce nouvel outil. Pour palper, vous devrez remettre la sonde et les pinces."],
  accept: manualZero ? "Outil en place — enregistrer Z0" : "Nouvel outil monté et serré",
});
