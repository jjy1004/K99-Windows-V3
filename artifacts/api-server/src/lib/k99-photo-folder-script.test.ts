import assert from "node:assert/strict";
import { OpenOrderPhotoFolderResponse } from "@workspace/api-zod";
import { PHOTO_FOLDER_SCRIPT, photoFolderWindowResult } from "./k99-photo-folder-script";

assert.equal(photoFolderWindowResult('{"foreground":true,"maximized":true}').state, "opened");
OpenOrderPhotoFolderResponse.parse(photoFolderWindowResult('{"foreground":true,"maximized":true}'));
OpenOrderPhotoFolderResponse.parse(photoFolderWindowResult('{"foreground":false,"maximized":true}'));
for (const foreground of [true, false]) for (const maximized of [true, false]) {
  if (!foreground || !maximized)
    assert.equal(photoFolderWindowResult(JSON.stringify({ foreground, maximized })).state, "partial");
}
for (const bad of ["ok", "null", "{}", '{"foreground":"true","maximized":true}'])
  assert.throws(() => photoFolderWindowResult(bad));
for (const text of [
  "[Console]::In.ReadToEnd() | ConvertFrom-Json",
  "$path -ieq $target", "$shell.Explore($target)",
  "ShowWindowAsync(h, 9)", "ShowWindowAsync(h, 3)",
  "AttachThreadInput", "SetForegroundWindow", "GetForegroundWindow()==h",
  "if(!wasTopmost)", "finally", "IsMaximized($handle)",
]) assert(PHOTO_FOLDER_SCRIPT.includes(text), text);
assert(!/SendKeys|Remove-Item|New-Item|Copy-Item|Move-Item|Stop-Process/.test(PHOTO_FOLDER_SCRIPT));
console.log("통과: 사진 폴더 전용 식별·최대화·전면 요청, 기존 창 재사용, 미확인 결과 구분, 원본 조작 명령 없음");
