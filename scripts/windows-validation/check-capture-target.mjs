import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const root = process.cwd(), require = createRequire(path.join(root, "artifacts/api-server/package.json"));
const output = path.join(root, "generated-artifacts/capture-target-check");
fs.mkdirSync(output, { recursive: true });
await require("esbuild").build({
  entryPoints: ["artifacts/k99-v3/src/lib/capture-target.browser-test.tsx"], outfile: path.join(output, "test.js"),
  bundle: true, platform: "browser", format: "esm", jsx: "automatic", tsconfig: "artifacts/k99-v3/tsconfig.json",
  plugins: [{ name: "촬영-대상-격리-검사", setup(api) {
    const names = { "@workspace/api-client-react": "sdk", "@/hooks/use-k99": "workspace", "@/lib/iriun": "iriun",
      "@/hooks/use-toast": "toast", "@/lib/silent-tag-image": "print" };
    api.onResolve({ filter: /^(?:@workspace\/api-client-react|@\/hooks\/use-k99|@\/lib\/iriun|@\/hooks\/use-toast|@\/lib\/silent-tag-image)$/ },
      args => ({ path: names[args.path], namespace: "synthetic" }));
    api.onLoad({ filter: /.*/, namespace: "synthetic" }, args => ({ loader: "js", contents: `const state=()=>window.__k99CaptureTargetTest;\n` + {
      sdk: `const unused=()=>({mutate(){throw Error("실제 API 차단")},isPending:false});
        export const useCreateMobileSession=unused;
        export const useSaveCapture=()=>({isPending:false,mutateAsync:state().save});
        export const useUpdateOrder=()=>({isPending:false,mutateAsync:state().metadata});
        export const useClaimAutoTag=()=>({mutateAsync:state().claim});
        export const usePrintSilentAutoTag=()=>({mutateAsync:async({data})=>{if(data.silent!==true)throw Error("무인 출력 요청 필요");await state().print(data.pages[0]);return {state:"submitted",message:"합성 무인 출력"};}});
        export const useGetPendingAutoTags=()=>({data:state().pending,dataUpdatedAt:state().pending.length});
        export const useGetOrderAutoTags=()=>({data:state().history??[],isError:false});
        export const useGetCaptureStorage=()=>({data:{ready:true,message:"합성 검사 · 실제 저장 미연결",intakePath:"D:\\\\K99\\\\01_접수사진",comparisonPath:"D:\\\\K99\\\\02_세탁전후사진"},isError:false});
        export const getGetCaptureStorageQueryKey=()=>["합성-저장"];
        export const getGetPendingAutoTagsQueryKey=()=>["합성-태그"];
        export const getGetWorkspaceQueryKey=()=>["합성-작업공간"];
        export const getGetCaptureCompletionQueryKey=id=>["합성-접수완료",id];
        export const useGetCaptureCompletion=()=>({data:undefined});
        export const getCaptureCompletion=async()=>({order:{status:"draft"},allIssued:false});
        export const completeCaptureIntake=async()=>{throw Error("이 검사에서는 접수 확정 금지")};`,
      workspace: `export const useRefresh=()=>async()=>state().refresh();
        export const useWorkspace=()=>({data:{settings:{captureZoomStep:0.25,captureNextKey:"F7",captureZoomKey:"F6"}}});`,
      iriun: `export const requestIriun=async()=>({message:"합성 영상 · 실제 장치 미연결"});
        export const openPreferredCamera=async()=>({stream:state().stream,label:"합성 카메라",iriun:false});`,
      toast: `const toast=(value)=>state().toasts.push(value);export const useToast=()=>({toast});`,
      print: `export const silentTagPages=async(html)=>[html];`,
    }[args.path] }));
  } }],
});
fs.writeFileSync(path.join(output, "index.html"), `<!doctype html><html lang="ko"><meta charset="utf-8">
<link rel="stylesheet" href="/src/index.css?direct"><link rel="stylesheet" href="./test.css"><style>#result,#details{position:fixed;top:0;left:0;right:0;z-index:9999;background:#fff6c9;padding:12px;font:700 17px sans-serif}#details{top:48px;font-size:14px}#fixture-root{font-family:sans-serif}</style>
<h1 id="result">촬영 대상·토스트 격리 검사 중</h1><pre id="details">실제 DB·카메라·프린터·사진 파일과 연결되지 않습니다.</pre>
<div id="fixture-root"></div><script type="module" src="./test.js"></script></html>`);
console.log("격리 검사 페이지: /@fs" + path.join(output, "index.html"));
