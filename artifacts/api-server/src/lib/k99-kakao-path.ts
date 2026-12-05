import path from "node:path";

export function isKakaoExecutablePath(value: string): boolean {
  return value.length <= 1000 && /^[a-zA-Z]:[\\/]/.test(value)
    && ["kakaotalk.exe", "kakaotalkui.exe"].includes(path.win32.basename(value).toLowerCase())
    && !/[\x00-\x1f"<>|?*]/.test(value) && !value.split(/[\\/]/).includes("..");
}

/** 경로만 확인한다. 바로가기를 실행하거나 설정·클립보드를 변경하지 않는다. */
export const KAKAO_PATH_FUNCTIONS = String.raw`
function Test-K99KakaoPath([string]$candidate) {
 if(!$candidate -or $candidate.Length -gt 1000 -or $candidate -notmatch '^[a-zA-Z]:[\\/]' -or $candidate -match '[\x00-\x1f"<>|?*]' -or $candidate -match '(^|[\\/])\.\.([\\/]|$)'){return $false}
 if(@("KakaoTalk.exe","KakaoTalkUI.exe") -notcontains [IO.Path]::GetFileName($candidate)){return $false}
 try{return (Test-Path -LiteralPath $candidate -PathType Leaf -ErrorAction SilentlyContinue)}catch{return $false}
}
function Resolve-K99KakaoPath([string]$configuredPath) {
 if(Test-K99KakaoPath $configuredPath){return $configuredPath}
 $local=[Environment]::GetFolderPath("LocalApplicationData")
 $candidates=@()
 if($local){$candidates+=Join-Path $local "Programs\Kakao\KakaoTalk\bin\KakaoTalkUI.exe";$candidates+=Join-Path $local "Programs\Kakao\KakaoTalk\KakaoTalk.exe"}
 foreach($root in @([Environment]::GetFolderPath("ProgramFilesX86"),[Environment]::GetFolderPath("ProgramFiles"))){
  if($root){$candidates+=Join-Path $root "Kakao\KakaoTalk\KakaoTalk.exe";$candidates+=Join-Path $root "Kakao\KakaoTalk\bin\KakaoTalkUI.exe"}
 }
 foreach($candidate in $candidates){if(Test-K99KakaoPath $candidate){return $candidate}}
 foreach($key in @("HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\KakaoTalk","HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\KakaoTalk")){
  try {
   $entry=Get-ItemProperty -LiteralPath $key -ErrorAction Stop
   $location=[Environment]::ExpandEnvironmentVariables([string]$entry.InstallLocation).Trim('"')
   if($location){foreach($relative in @("KakaoTalk.exe","bin\KakaoTalkUI.exe")){$candidate=Join-Path $location $relative;if(Test-K99KakaoPath $candidate){return $candidate}}}
   $icon=[Environment]::ExpandEnvironmentVariables([string]$entry.DisplayIcon).Trim()
   if($icon -match '^"([^"]+\.exe)"(?:,\s*-?\d+)?$'){$candidate=$matches[1]}
   elseif($icon -match '^(.+\.exe)(?:,\s*-?\d+)?$'){$candidate=$matches[1]}
   else{$candidate=$null}
   if(Test-K99KakaoPath $candidate){return $candidate}
  }catch{}
 }
 $shell=$null
 try {
  $shell=New-Object -ComObject WScript.Shell
  if($env:APPDATA){
   $link=Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\카카오톡\카카오톡.lnk"
   if(Test-Path -LiteralPath $link -PathType Leaf){
    $shortcut=$null
    try{$shortcut=$shell.CreateShortcut($link);$candidate=[string]$shortcut.TargetPath;if(Test-K99KakaoPath $candidate){return $candidate}}catch{}
    finally{if($shortcut){[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shortcut)}}
   }
  }
  foreach($root in @([Environment]::GetFolderPath("DesktopDirectory"),[Environment]::GetFolderPath("CommonDesktopDirectory"),[Environment]::GetFolderPath("StartMenu"),[Environment]::GetFolderPath("CommonStartMenu"))){
   if(!$root -or !(Test-Path -LiteralPath $root -PathType Container)){continue}
   foreach($link in @(Get-ChildItem -LiteralPath $root -Filter "*.lnk" -File -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1024)){
    $shortcut=$null
    try {$shortcut=$shell.CreateShortcut($link.FullName);$candidate=[string]$shortcut.TargetPath;if(Test-K99KakaoPath $candidate){return $candidate}}catch{}
    finally {if($shortcut){[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shortcut)}}
   }
  }
 }catch{}finally{if($shell){[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell)}}
 if($local){
  foreach($relative in @("Kakao\KakaoTalk\KakaoTalk.exe","Kakao\KakaoTalk\bin\KakaoTalkUI.exe")){$candidate=Join-Path $local $relative;if(Test-K99KakaoPath $candidate){return $candidate}}
 }
 foreach($name in @("KakaoTalkUI.exe","KakaoTalk.exe")){
  foreach($key in @("HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths\$name","HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\$name","HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\$name")){
   try {if(Test-Path $key){$candidate=[string](Get-Item $key).GetValue("");if(Test-K99KakaoPath $candidate){return $candidate}}catch{}
  }
 }
 $session=(Get-Process -Id $PID).SessionId
 foreach($app in @(Get-Process -Name KakaoTalkUI,KakaoTalk -ErrorAction SilentlyContinue | Where-Object {$_.SessionId -eq $session})){
  try {if(Test-K99KakaoPath $app.Path){return $app.Path}}catch{}
 }
 return $null
}
`;

export const KAKAO_DISCOVER_SCRIPT = String.raw`$ErrorActionPreference="Stop"
[Console]::OutputEncoding=[Text.Encoding]::UTF8
${KAKAO_PATH_FUNCTIONS}
try {
 $settings=[Console]::In.ReadToEnd() | ConvertFrom-Json
 $exe=Resolve-K99KakaoPath ([string]$settings.configuredPath)
 if($exe){@{state="found";executablePath=$exe}|ConvertTo-Json -Compress}
 else{@{state="not-installed"}|ConvertTo-Json -Compress}
}catch{@{state="failed"}|ConvertTo-Json -Compress}`;
