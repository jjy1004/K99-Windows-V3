import assert from "node:assert/strict";
import { readState, saveSettings, transaction, closeTestDatabase, dataRoot } from "./k99-store";
import { DEFAULT_MESSAGES } from "@workspace/k99-core/policies";
import { SaveSettingsBody } from "@workspace/api-zod";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";

assert.ok(dataRoot.includes(`${path.sep}generated-artifacts${path.sep}`), "격리 DB 이외 접근 금지");
const schemaDb = new DatabaseSync(path.join(dataRoot, "preview.sqlite"), {readOnly:true});
const schema = () => schemaDb.prepare("SELECT name,sql FROM sqlite_master ORDER BY name").all();
const beforeSchema = schema();
try {
  transaction(state => {
    state.settings.messages = {...state.settings.messages, exemption:"기존 사용자 본문 {고객명}", pickupEstimate:"기존 견적 문구 {견적안내}"};
    state.settings.messageTitles = {exemption:"기존 사용자 제목"};
  });
  const before = readState();
  const stripSettings = ({settings: _settings, ...rest}: ReturnType<typeof readState>) => rest;
  const saved = saveSettings(SaveSettingsBody.parse({...before.settings,
    messages: {collection: DEFAULT_MESSAGES.collection},
    messageTitles:{collection:"검증 수령 제목"},
    messageOperatingHours:"평일 10:00~19:00 / 토요일 11:00~16:00 / 일요일·공휴일 휴무",
  }));
  assert.equal(saved.messageTitles?.collection, "검증 수령 제목");
  assert.equal(saved.messageTitles?.exemption, "기존 사용자 제목");
  assert.equal(saved.messages?.exemption, before.settings.messages?.exemption);
  assert.equal(saved.messages?.pickupEstimate, before.settings.messages?.pickupEstimate);
  assert.equal(saved.messages?.collection, DEFAULT_MESSAGES.collection);
  assert.equal(readState().settings.messageOperatingHours, saved.messageOperatingHours);
  assert.deepEqual(stripSettings(readState()), stripSettings(before));
  assert.deepEqual(schema(), beforeSchema);
  assert.throws(()=>saveSettings({...saved, settingsRevision:before.settings.settingsRevision}), /다른 화면/);
  assert.throws(()=>saveSettings({...saved, messages:{collection:"{알수없는변수}"}}), /치환 변수/);
  assert.throws(()=>saveSettings({...saved, messageTitles:{collection:" "}}), /제목/);
  assert.deepEqual(readState().settings, saved, "실패한 저장이 기존 설정을 변경하지 않는다");
  console.log("통과: 제목·본문·운영시간 저장/재조회, 기존 사용자 문구·모든 업무 데이터·DB 스키마 보존, 충돌/미지원 변수/빈 제목 차단");
} finally {
  schemaDb.close();
  closeTestDatabase();
}
