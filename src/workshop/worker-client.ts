/** One cancellable job; no serial transport or machine API. */
export class WorkerClient {
  private worker: Worker | null = null;
  private reject: ((reason: Error) => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sequence = 0;
  cancel() {
    this.worker?.terminate();
    this.worker = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.reject?.(new Error("Calcul annulé"));
    this.reject = null;
    this.sequence++;
  }
  run<T>(payload: object): Promise<T> {
    this.cancel();
    const id = this.sequence;
    return new Promise((resolve, reject) => {
      this.reject = reject;
      const worker = new Worker(
        new URL("../workers/workshop.worker.ts", import.meta.url),
        { type: "module" },
      );
      this.worker = worker;
      const finish = () => {
        worker.terminate();
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
        this.worker = null;
        this.reject = null;
      };
      worker.onmessage = (e) => {
        if (e.data.id !== id || id !== this.sequence) return;
        finish();
        if (e.data.error) reject(new Error(e.data.error));
        else resolve(e.data.result as T);
      };
      worker.onerror = () => {
        finish();
        reject(new Error("Échec du worker CAM"));
      };
      this.timer = setTimeout(() => {
        finish();
        reject(
          new Error(
            "Calcul interrompu après 30 secondes. Réduisez la complexité du projet.",
          ),
        );
      }, 30000);
      worker.postMessage({ id, ...payload });
    });
  }
}
