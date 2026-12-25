# 배포 시 UTF-8 BOM으로 저장한다. Windows PowerShell 5에서도 한글을 보존한다.
[CmdletBinding()]
param([switch]$NonInteractive, [switch]$ShowMessageBox, [string]$DesktopDirectory, [string]$ExecutablePath, [string]$IconPath, [string]$WizardIconPath)
$ErrorActionPreference = 'Stop'
$nativeSource = @'
using System;
using System.IO;
using System.Text;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
namespace K99Shortcut {
  [ComImport, Guid("00021401-0000-0000-C000-000000000046")] internal class ShellLink {}
  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
  internal interface IShellLinkW {
    void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int count, IntPtr data, uint flags);
    void GetIDList(out IntPtr id); void SetIDList(IntPtr id);
    void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int count);
    void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int count);
    void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int count);
    void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetHotkey(out short value); void SetHotkey(short value);
    void GetShowCmd(out int value); void SetShowCmd(int value);
    void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int count, out int index);
    void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int index);
    void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string s, uint reserved);
    void Resolve(IntPtr window, uint flags);
    void SetPath([MarshalAs(UnmanagedType.LPWStr)] string s);
  }
  public sealed class Document {
    readonly string file;
    public string TargetPath {get;set;} public string Arguments {get;set;}
    public string WorkingDirectory {get;set;} public string IconLocation {get;set;}
    public string Description {get;set;} public int WindowStyle {get;set;}
    public Document(string name) {
      file = Path.GetFullPath(name);
      TargetPath = Arguments = WorkingDirectory = IconLocation = Description = "";
      WindowStyle = 1;
      if (!File.Exists(file)) return;
      object raw = new ShellLink();
      try {
        ((IPersistFile)raw).Load(file, 0);
        IShellLinkW link = (IShellLinkW)raw;
        var s = new StringBuilder(32768);
        link.GetPath(s,s.Capacity,IntPtr.Zero,4); TargetPath = s.ToString(); s.Clear();
        link.GetArguments(s,s.Capacity); Arguments = s.ToString(); s.Clear();
        link.GetWorkingDirectory(s,s.Capacity); WorkingDirectory = s.ToString(); s.Clear();
        link.GetDescription(s,s.Capacity); Description = s.ToString(); s.Clear();
        int index; link.GetIconLocation(s,s.Capacity,out index); IconLocation = s.ToString()+","+index;
        int show; link.GetShowCmd(out show); WindowStyle = show;
      } finally { Marshal.FinalReleaseComObject(raw); }
    }
    public void Save() {
      object raw = new ShellLink();
      try {
        IShellLinkW link = (IShellLinkW)raw;
        link.SetPath(Path.GetFullPath(TargetPath));
        link.SetArguments(Arguments ?? "");
        link.SetWorkingDirectory(Path.GetFullPath(WorkingDirectory));
        link.SetDescription(Description ?? "");
        link.SetShowCmd(WindowStyle);
        int comma = (IconLocation ?? "").LastIndexOf(',');
        if (comma >= 0) link.SetIconLocation(IconLocation.Substring(0,comma),Int32.Parse(IconLocation.Substring(comma+1)));
        ((IPersistFile)raw).Save(file, true);
      } finally { Marshal.FinalReleaseComObject(raw); }
    }
  }
  public sealed class Factory {
    public Document CreateShortcut(string file) { return new Document(file); }
  }
}
'@
$result = 0
try {
    if (-not ('K99Shortcut.Factory' -as [type])) { Add-Type -TypeDefinition $nativeSource }
    # 현재 스크립트가 있는 폴더의 실행 파일만 연결한다. URL이나 작업 DB를 대상으로 하지 않는다.
    $target = if ($ExecutablePath) { [IO.Path]::GetFullPath($ExecutablePath) } else { Join-Path ([IO.Path]::GetFullPath($PSScriptRoot)) 'K99-V3-Verification.exe' }
    if ([IO.Path]::GetFileName($target) -ine 'K99-V3-Verification.exe') { throw 'K99 스마트 접수 V3 실행 파일을 확인해 주세요.' }
    $folder = [IO.Path]::GetDirectoryName($target)
    $icon = if ($IconPath) { [IO.Path]::GetFullPath($IconPath) } else { Join-Path $folder '세탁박사.ico' }
    if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { throw '같은 폴더의 K99-V3-Verification.exe를 찾지 못했습니다. ZIP 전체를 먼저 압축 해제하세요.' }
    $iconWarning = ''
    if (-not (Test-Path -LiteralPath $icon -PathType Leaf)) {
        $iconWarning = "경고: 옷걸이 아이콘 파일이 없어 실행 파일의 기본 아이콘으로 만듭니다: $icon"
        Write-Host $iconWarning
        $icon = $target
    }
    $desktop = if ($DesktopDirectory) { [IO.Path]::GetFullPath($DesktopDirectory) } else { [Environment]::GetFolderPath('DesktopDirectory') }
    if ([string]::IsNullOrWhiteSpace($desktop) -or -not (Test-Path -LiteralPath $desktop -PathType Container)) { throw '현재 사용자의 바탕화면 폴더를 찾지 못했습니다.' }
    $shell = New-Object K99Shortcut.Factory
    $shortcutPath = $null
    # 이 검정판임이 확인된 옛 링크만 갱신한다. 다른 프로그램의 링크는 보존한다.
    for ($i = 0; $i -lt 1000; $i++) {
        $name = if ($i -eq 0) { 'K99 스마트 접수 V3.lnk' } elseif ($i -eq 1) { 'K99 스마트 접수 V3-검정판.lnk' } else { "K99 스마트 접수 V3-검정판-$i.lnk" }
        $candidate = Join-Path $desktop $name
        if (Test-Path -LiteralPath $candidate) {
            if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
            try { $old = $shell.CreateShortcut($candidate) } catch { continue }
            $sameTarget = [string]::Equals($old.TargetPath, $target, [StringComparison]::OrdinalIgnoreCase)
            $knownVerification = [IO.Path]::GetFileName($old.TargetPath) -ieq 'K99-V3-Verification.exe' -and $old.Description -in @('세탁박사 스마트 접수 시스템','K99 스마트 접수 V3')
            if ((-not $sameTarget -and -not $knownVerification) -or -not [string]::IsNullOrEmpty($old.Arguments)) { continue }
        }
        $shortcutPath = $candidate
        break
    }
    if (-not $shortcutPath) { throw '기존 바로가기를 보존하기 위한 빈 이름을 찾지 못했습니다.' }
    $shortcut = $shell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $target
    $shortcut.Arguments = ''
    $shortcut.WorkingDirectory = $folder
    $shortcut.IconLocation = "$icon,0"
    $shortcut.Description = 'K99 스마트 접수 V3'
    $shortcut.WindowStyle = 1
    $shortcut.Save()
    $saved = $shell.CreateShortcut($shortcutPath)
    if (-not [string]::Equals($saved.TargetPath, $target, [StringComparison]::OrdinalIgnoreCase) -or
        -not [string]::Equals($saved.WorkingDirectory, $folder, [StringComparison]::OrdinalIgnoreCase) -or
        -not [string]::IsNullOrEmpty($saved.Arguments)) { throw '저장된 바로가기의 실행 파일 또는 작업 폴더가 일치하지 않습니다.' }
    # 이전 이름도 이 V3 검정판으로 확인되는 링크만 새 실행 폴더로 연결한다.
    foreach($legacy in @(Get-ChildItem -LiteralPath $desktop -Filter '세탁박사*.lnk' -File)){
        try{
            $oldLink=$shell.CreateShortcut($legacy.FullName)
            if([IO.Path]::GetFileName($oldLink.TargetPath) -ieq 'K99-V3-Verification.exe' -and
                $oldLink.Description -in @('세탁박사 스마트 접수 시스템','K99 스마트 접수 V3') -and $oldLink.Arguments -eq ''){
                $oldLink.TargetPath=$target;$oldLink.WorkingDirectory=$folder;$oldLink.IconLocation=$icon+',0'
                $oldLink.Description='K99 스마트 접수 V3';$oldLink.Save()
                $checkOld=$shell.CreateShortcut($legacy.FullName)
                if($checkOld.TargetPath -ine $target -or $checkOld.WorkingDirectory -ine $folder){throw '이전 바로가기 연결 확인 실패'}
            }
        }catch{Write-Host '이전 이름의 바로가기는 변경 여부를 확인하지 못했습니다. K99 스마트 접수 V3 바로가기를 사용하세요.'}
    }
    # 어르신 점주님용 '세탁박사 설치도우미' 바탕화면 바로가기도 안전하게 함께 생성·갱신한다.
    try {
        $wizardIcon = if ($WizardIconPath) { [IO.Path]::GetFullPath($WizardIconPath) } else { Join-Path $folder '세탁박사 설치도우미.ico' }
        if (-not (Test-Path -LiteralPath $wizardIcon -PathType Leaf)) { $wizardIcon = $icon }
        $wizardShortcutPath = Join-Path $desktop '세탁박사 설치도우미.lnk'
        $canWriteWizard = $true
        if (Test-Path -LiteralPath $wizardShortcutPath) {
            $canWriteWizard = $false
            if (Test-Path -LiteralPath $wizardShortcutPath -PathType Leaf) {
                try {
                    $oldWiz = $shell.CreateShortcut($wizardShortcutPath)
                    $isKnownWiz = ([IO.Path]::GetFileName($oldWiz.TargetPath) -ieq 'K99-V3-Verification.exe') -and
                        ($oldWiz.Arguments -eq '--k99-setup-wizard' -or $oldWiz.Description -eq 'K99 세탁박사 설치도우미')
                    if ($isKnownWiz) { $canWriteWizard = $true }
                } catch {}
            }
        }
        if ($canWriteWizard) {
            $wiz = $shell.CreateShortcut($wizardShortcutPath)
            $wiz.TargetPath = $target
            $wiz.Arguments = '--k99-setup-wizard'
            $wiz.WorkingDirectory = $folder
            $wiz.IconLocation = "$wizardIcon,0"
            $wiz.Description = 'K99 세탁박사 설치도우미'
            $wiz.WindowStyle = 1
            $wiz.Save()
            Write-Host "세탁박사 설치도우미 바탕화면 바로가기를 만들었습니다: $wizardShortcutPath"
        }
    } catch { Write-Host '세탁박사 설치도우미 바로가기 생성 중 오류가 있었지만 기본 접수 바로가기는 정상입니다.' }
    Write-Host "바탕화면 바로가기를 만들었습니다: $shortcutPath"
    Write-Host "연결된 실행 파일: $target"
    Write-Host '이 실행 폴더를 옮기거나 삭제하면 바로가기도 다시 만들어야 합니다.'
    Write-Host '기존 고객 DB·사진·인증 설정은 변경하지 않았습니다.'
    $message = "바탕화면 바로가기를 만들었습니다.`n$shortcutPath`n`n연결된 실행 파일:`n$target"
    if ($iconWarning) { $message += "`n`n$iconWarning" }
} catch {
    $message = "바로가기를 만들지 못했습니다: " + $_.Exception.Message
    Write-Host $message
    if ($env:GITHUB_ACTIONS -eq 'true') { Write-Host $_.InvocationInfo.PositionMessage; Write-Host $_.ScriptStackTrace }
    $result = 1
}
if ($ShowMessageBox -and $result -ne 0) {
    Add-Type -AssemblyName System.Windows.Forms
    [void][Windows.Forms.MessageBox]::Show($message, '세탁박사 바로가기 안내')
} elseif (-not $NonInteractive) { [void](Read-Host '닫으려면 Enter 키를 누르세요') }
exit $result
