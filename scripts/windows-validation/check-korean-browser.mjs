import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

// check-korean-input.mjs로 만든 격리 페이지만 연다. 실제 업무 API 요청은 별도로 차단한다.
const messageCheck = process.argv.includes("--message");
const folder = path.resolve(messageCheck ? "generated-artifacts/release-changes-check" : "generated-artifacts/korean-input-check");
const chrome = spawn("chromium", ["--headless", "--no-sandbox", "--disable-dev-shm-usage",
  "--remote-debugging-port=0", "--user-data-dir=" + folder + "/chrome", "about:blank"],
{ stdio: ["ignore", "ignore", "pipe"] });
let socket, sequence = 0;
const pending = new Map(), apiRequests = [];
const timeout = setTimeout(() => chrome.kill("SIGKILL"), 45000);
try {
  const endpoint = await new Promise((resolve, reject) => {
    let output = "";
    chrome.on("error", reject);
    chrome.stderr.on("data", bytes => {
      output += bytes;
      const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) resolve(match[1]);
    });
    chrome.on("exit", () => reject(Error("격리 브라우저가 종료되었습니다.")));
  });
  socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const call = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++sequence; pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  let session;
  socket.onmessage = async event => {
    const data = JSON.parse(event.data), waiter = pending.get(data.id);
    if (waiter) {
      pending.delete(data.id);
      data.error ? waiter.reject(Error(data.error.message)) : waiter.resolve(data.result);
    }
    if (data.method === "Fetch.requestPaused") {
      apiRequests.push(data.params.request.url);
      await call("Fetch.fulfillRequest", { requestId: data.params.requestId, responseCode: 403, body: "" }, session);
    }
  };
  const { targetId } = await call("Target.createTarget", { url: "about:blank" });
  ({ sessionId: session } = await call("Target.attachToTarget", { targetId, flatten: true }));
  await call("Fetch.enable", { patterns: [{ urlPattern: "*/api/*", requestStage: "Request" }] }, session);
  await call("Page.navigate", {
    url: "http://localhost:80/@fs" + folder + "/index.html",
  }, session);
  let result;
  for (let index = 0; index < 200; index++) {
    const response = await call("Runtime.evaluate", {
      expression: messageCheck
        ? '({ready:document.documentElement.dataset.testResult==="passed",error:document.documentElement.dataset.testResult==="failed"?document.getElementById("result")?.textContent:"",passed:[...document.querySelectorAll("#checks li")].map(x=>x.textContent),saves:0})'
        : "window.__koreanInputTest?.state", returnByValue: true,
    }, session);
    result = response.result.value;
    if (result?.error || result?.ready) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(result?.ready, result?.error || "한글 입력 격리 검사 대기 초과");
  assert.equal(result.saves, 0);
  assert.deepEqual(apiRequests, []);
  const report = { passed: true, checks: result.passed.length, details: result.passed,
    realDatabaseAccess: false, nativeWindowsImeVerified: false };
  fs.writeFileSync(path.join(folder, "browser-result.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally {
  clearTimeout(timeout); socket?.close(); chrome.kill("SIGTERM");
}
