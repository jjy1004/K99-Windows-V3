const { createServer } = require("node:http");
const { randomBytes } = require("node:crypto");
const text = "※ 기존 고객·접수·정액권·사진 데이터(D:\\K99과천매장 등)는 변경 없이 그대로 유지됩니다.";
async function progressWindow(mainOrigin, onGo, onAbandon = () => {}) {
  const token = randomBytes(32).toString("hex"), prefix = "/update/" + token;
  let state = { state: "waiting", message: "새 버전을 적용할 준비를 마쳤습니다.", percent: 100 }, started = false;
  let origin, lastSeen = Date.now();
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin)) { res.writeHead(403).end(); return; }
    if (req.url === prefix && req.method === "GET") {
      lastSeen = Date.now();
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>K99 스마트 접수 업데이트</title>
<style>*{box-sizing:border-box}body{margin:0;background:#eef4fc;color:#10294c;font-family:system-ui,"맑은 고딕",sans-serif;min-height:100vh;display:grid;place-items:center;padding:30px}main{max-width:1000px;width:100%;background:white;border:4px solid #153b6b;border-radius:24px;padding:40px}h1{font-size:38px;margin-top:0}#message{font-size:34px;font-weight:900;line-height:1.55}progress{width:100%;height:42px;accent-color:#166f49}ol{font-size:25px;line-height:1.9}footer{font-size:23px;font-weight:800;line-height:1.7;padding:20px;background:#eaf5ed;border:2px solid #1c643f;border-radius:12px}button{font:900 28px system-ui;background:#123c72;color:white;border:0;border-radius:12px;padding:18px 32px;margin-top:24px}#state{font-size:28px;font-weight:900}.error{color:#a22214}</style>
<main><h1>K99 스마트 접수 업데이트</h1><p id="message" role="status" aria-live="polite">새 버전을 적용하고 프로그램을 다시 시작하는 중입니다...</p><div id="state">다운로드 확인 완료 · 100%</div><progress max="100" value="100" aria-label="다운로드 진행률"></progress><ol><li>최신 버전 확인 완료</li><li>다운로드·파일 검증 완료</li><li>프로그램 안전 종료·자동 교체</li><li>새 버전 재실행 확인</li></ol><footer>${text}</footer><button id="retry" hidden>다시 시도</button><p>이 창을 닫아도 기존 고객 자료는 변경되지 않습니다.</p></main>
<script>const base=${JSON.stringify(prefix)},home=${JSON.stringify(mainOrigin)};let leaving=false;document.getElementById('retry').onclick=()=>location.replace(home+'/?k99-update-retry=1');async function poll(){try{const r=await fetch(base+'/status',{cache:'no-store'});if(!r.ok)throw 0;const s=await r.json();document.getElementById('message').textContent=s.message;if(s.state==='complete'&&!leaving){leaving=true;document.getElementById('state').textContent='업데이트 완료';setTimeout(()=>location.replace(home+'/?k99-update-complete=1'),1200);return;}if(s.state==='error'){document.getElementById('message').className='error';document.getElementById('retry').hidden=false;document.getElementById('state').textContent='적용하지 못했습니다 · 기존 자료 보호';return;}}catch{document.getElementById('message').textContent='업데이트 진행 연결을 확인하고 있습니다...';}setTimeout(poll,600)}fetch(base+'/go',{method:'POST'}).catch(()=>{});poll();</script></html>`);
      return;
    }
    if (req.url === prefix + "/status" && req.method === "GET") {
      lastSeen = Date.now();
      res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(state)); return;
    }
    if (req.url === prefix + "/go" && req.method === "POST") {
      res.writeHead(202).end();
      if (!started) { started = true; setImmediate(() => onGo().catch(() => {})); }
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  origin = "http://127.0.0.1:" + server.address().port;
  const abandon = setTimeout(() => {
    if (!started) { started = true; onAbandon(); }
  }, 90000);
  abandon.unref();
  let endTimer;
  const timer = setInterval(() => { if (state.state !== "applying") server.close(); }, 15 * 60 * 1000); timer.unref();
  return { url: origin + prefix, set: (next, message) => { state = { ...state, state: next, message };
      if (["complete", "error"].includes(next)) { clearInterval(timer); endTimer = setTimeout(() => server.close(), 30000); endTimer.unref(); }
    },
    lastSeen: () => lastSeen,
    close: () => { clearInterval(timer); clearTimeout(endTimer); clearTimeout(abandon); server.close(); } };
}
module.exports = { progressWindow };
