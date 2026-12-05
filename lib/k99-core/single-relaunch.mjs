/**
 * Electron receives these callbacks from its main process.
 * No launcher shell, external process watcher, hardware adapters or V2 feed.
 * This is a restart primitive, not a completed installer/update service.
 */
export function createSingleRelaunch({ isBusy, flush, relaunch, quit }) {
  let operation = null;
  let state = "idle";
  return {
    version: "3.0.0",
    get state() { return state; },
    request() {
      if (operation) return operation;
      operation = (async () => {
        if (await isBusy()) {
          state = "idle";
          throw new Error("접수 저장 또는 촬영 중입니다. 작업을 마친 뒤 다시 실행해 주세요.");
        }
        state = "flushing";
        await flush();
        state = "restarting";
        await relaunch();
        await quit();
        state = "requested";
        return { requested: true, version: "3.0.0" };
      })().catch(error => {
        // A relaunch already scheduled must never be scheduled a second time.
        if (state !== "restarting") { state = "idle"; operation = null; }
        throw error;
      });
      return operation;
    },
  };
}
