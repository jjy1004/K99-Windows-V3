let queue: Promise<void> = Promise.resolve();

/** 브라우저 인쇄창만 연다. 드라이버 호출·프린터 강제 선택·출력 성공 판정은 하지 않는다. */
export function printTagDocument(html: string): Promise<void> {
  const job = queue.then(() => new Promise<void>((resolve, reject) => {
    const frame = document.createElement("iframe");
    const previousFocus = document.activeElement as HTMLElement | null;
    frame.title = "30mm 세탁 태그 인쇄";
    frame.setAttribute("sandbox", "allow-same-origin allow-modals");
    Object.assign(frame.style, { position: "fixed", left: "-10000px", top: "0", width: "30mm", height: "45mm", border: "0", opacity: "0", pointerEvents: "none" });
    const release = () => {
      frame.remove();
      if (previousFocus?.isConnected && typeof previousFocus.focus === "function") previousFocus.focus({ preventScroll: true });
    };
    let settled = false;
    let afterPrintTimer: number | undefined;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (afterPrintTimer !== undefined) window.clearTimeout(afterPrintTimer);
      release();
      resolve();
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (afterPrintTimer !== undefined) window.clearTimeout(afterPrintTimer);
      release();
      reject(error);
    };
    const timer = window.setTimeout(() => fail(new Error("태그 인쇄 문서를 열지 못했습니다. 발행 문서 받기로 다시 확인하세요.")), 15000);
    frame.onerror = () => fail(new Error("태그 인쇄 문서를 불러오지 못했습니다."));
    frame.onload = () => {
      window.clearTimeout(timer);
      const view = frame.contentWindow;
      if (!view) { fail(new Error("브라우저 인쇄창을 열 수 없습니다.")); return; }
      view.addEventListener("afterprint", finish, { once: true });
      // afterprint 이벤트가 누락되어 전역 인쇄 대기열이 영구 잠기는 현상을 방지한다.
      afterPrintTimer = window.setTimeout(finish, 30000);
      try { view.focus(); view.print(); } catch { fail(new Error("브라우저 인쇄창이 차단되었습니다. 발행 문서 받기로 다시 확인하세요.")); }
    };
    // 기존 문서의 자동 인쇄 스크립트와 중복 실행되지 않게 부모 창에서 한 번만 요청한다.
    frame.srcdoc = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
    document.body.appendChild(frame);
  }));
  queue = job.catch(() => {});
  return job;
}
