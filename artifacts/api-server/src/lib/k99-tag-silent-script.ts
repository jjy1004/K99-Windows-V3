/** 라벨 전용 Windows 인쇄. 표준 인쇄 대화상자·기본 프린터 변경·키 입력은 사용하지 않는다. */
export const INTERACTIVE_TAG_PORT = String.raw`(?:^|,)\s*(?:FILE|PORTPROMPT|PROMPT|XPSPort|NUL|SHRFAX):?\s*(?:,|$)`;
export const VIRTUAL_TAG_DRIVER = String.raw`PDF|XPS|OneNote|Fax`;
export const XPRINTER_TAG_PRINTER = String.raw`Xprinter|XP[\s_-]*(?:TT)?(?:374|434)B`;
export const TSC_TAG_PRINTER = String.raw`TSC|TTP[\s_-]*\d|TDP[\s_-]*\d|TE[\s_-]*2\d{2}|TC[\s_-]*2\d{2}|DA[\s_-]*2\d{2}`;
export const SUPPORTED_TAG_PRINTER = `${XPRINTER_TAG_PRINTER}|${TSC_TAG_PRINTER}`;
export const SILENT_TAG_SCRIPT = String.raw`$ErrorActionPreference="Stop"
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$attempted=$false
$document=$null
try {
 $job=[Console]::In.ReadToEnd() | ConvertFrom-Json
 if($job.silent -ne $true){throw "무인 출력 요청이 아닙니다"}
 Add-Type -AssemblyName System.Drawing
 $installed=@([System.Drawing.Printing.PrinterSettings]::InstalledPrinters)
  $devices=@(Get-CimInstance -ClassName Win32_Printer -ErrorAction Stop)
  $selected=([string]$job.printer).Trim()
  $preferred=if($selected -imatch '${XPRINTER_TAG_PRINTER}'){'${XPRINTER_TAG_PRINTER}'}elseif($selected -imatch '${TSC_TAG_PRINTER}'){'${TSC_TAG_PRINTER}'}else{'${SUPPORTED_TAG_PRINTER}'}
  function Normalize-LabelName([string]$value){return (($value.Normalize([Text.NormalizationForm]::FormC).Trim()) -replace '\s+',' ')}
  $exact=@($installed | Where-Object {$selected -and (Normalize-LabelName $_) -eq (Normalize-LabelName $selected)})
 if($exact.Count -gt 1){@{state="failed";message="같은 이름으로 구분되는 라벨 프린터가 여러 대입니다. Windows 장치 이름을 구분해 주세요. 임의 장치로 출력하지 않았습니다."}|ConvertTo-Json -Compress;exit}
 if($exact.Count -eq 1){$printer=$exact[0]}else{
   $candidates=@($devices | Where-Object {
    ($installed -contains $_.Name) -and
    (($_.Name -imatch '${SUPPORTED_TAG_PRINTER}') -or ($_.DriverName -imatch '${SUPPORTED_TAG_PRINTER}')) -and
    (($_.Name+" "+$_.DriverName) -imatch $preferred) -and
    ![string]::IsNullOrWhiteSpace([string]$_.PortName) -and
    ($_.PortName -inotmatch '${INTERACTIVE_TAG_PORT}') -and
    ($_.DriverName -inotmatch '${VIRTUAL_TAG_DRIVER}')
   } | Sort-Object @{Expression={if(($_.Name+" "+$_.DriverName) -imatch $preferred){0}else{1}}},@{Expression={if($_.Default){0}else{1}}},Name)
   if($candidates.Count -eq 0){@{state="not-installed";message="설치된 실제 Xprinter/TSC 라벨 프린터를 찾지 못했습니다. 프린터 이름·USB 연결·드라이버를 확인하세요. 다른 종류의 프린터나 인쇄창으로 대체하지 않았습니다."}|ConvertTo-Json -Compress;exit}
   if($candidates.Count -gt 1){@{state="failed";message="선택한 종류의 라벨 프린터가 여러 대입니다. 사용할 Windows 장치 이름을 매장 설정의 프린터 이름과 같게 지정해 주세요. 기본 프린터나 임의 장치로 대체하지 않았습니다."}|ConvertTo-Json -Compress;exit}
   $printer=$candidates[0].Name
 }
  $status=$devices | Where-Object {$_.Name -eq $printer}
 if(!$status -or @($status).Count -ne 1){@{state="failed";message="설정한 라벨 프린터의 포트 정보를 확인하지 못했습니다. 인쇄창을 열지 않고 중지했습니다. Windows 프린터 연결을 확인해 주세요."}|ConvertTo-Json -Compress;exit}
  if([string]::IsNullOrWhiteSpace([string]$status.PortName) -or $status.PortName -imatch '${INTERACTIVE_TAG_PORT}' -or $status.DriverName -imatch '${VIRTUAL_TAG_DRIVER}'){
  @{state="failed";message="파일 저장·가상 프린터 포트는 무인 태그 출력에 사용할 수 없습니다. 라벨 프린터의 실제 USB·네트워크 포트를 확인하세요. 인쇄창이나 파일 저장창을 열지 않았습니다."}|ConvertTo-Json -Compress;exit
 }
 if($status.DriverName -inotmatch $preferred){
  @{state="failed";message="선택한 장치의 드라이버가 Xprinter/TSC 라벨 드라이버인지 확인하지 못했습니다. 이름만 같은 다른 장치로 출력하지 않았습니다."}|ConvertTo-Json -Compress;exit
 }
 if($status -and ($status.WorkOffline -or $status.PrinterStatus -eq 7)){@{state="failed";message="라벨 프린터가 오프라인입니다. 전원·USB 연결·Windows 인쇄 대기열을 확인하세요. 인쇄창을 열거나 다른 프린터로 출력하지 않았습니다."}|ConvertTo-Json -Compress;exit}
 $document=New-Object System.Drawing.Printing.PrintDocument
 $document.PrinterSettings.PrinterName=$printer
 if(!$document.PrinterSettings.IsValid){throw "라벨 프린터 설정 확인 필요"}
 $document.PrinterSettings.Copies=1
 $document.PrinterSettings.PrintToFile=$false
 $document.PrintController=New-Object System.Drawing.Printing.StandardPrintController
 $document.DocumentName="K99 30mm 촬영 태그"
 $script:k99LabelPages=@($job.pages)
 $script:k99LabelIndex=0
 $script:k99PaperHeight=177
 if($script:k99LabelPages.Count -gt 0){
  $probe=[System.Drawing.Image]::FromFile([string]$script:k99LabelPages[0])
  try{if($probe.Height -gt 600){$script:k99PaperHeight=236}}finally{$probe.Dispose()}
 }
 $script:k99PaperSize=$null
 foreach($ps in $document.PrinterSettings.PaperSizes){
  if([Math]::Abs($ps.Width - 118) -le 4 -and [Math]::Abs($ps.Height - $script:k99PaperHeight) -le 4){
   $script:k99PaperSize=$ps; break
  }
 }
 if(!$script:k99PaperSize){
  foreach($ps in $document.PrinterSettings.PaperSizes){
   if([Math]::Abs($ps.Width - 118) -le 4 -and [Math]::Abs($ps.Height - 197) -le 4){
    $script:k99PaperSize=$ps; break
   }
  }
 }
 if(!$script:k99PaperSize){
  foreach($ps in $document.PrinterSettings.PaperSizes){
   if([Math]::Abs($ps.Width - 118) -le 4 -and (($ps.Height -ge $script:k99PaperHeight -and $ps.Height -le 245) -or ($ps.PaperName -imatch '30\s*[xX\*]\s*50|continuous|연속'))){
    $script:k99PaperSize=$ps; break
   }
  }
 }
 if(!$script:k99PaperSize){
  $script:k99PaperSize=[System.Drawing.Printing.PaperSize]::new($(if($script:k99PaperHeight -eq 177){"K99 30mm x 45mm"}else{"K99 30mm x 60mm"}),118,$script:k99PaperHeight)
 }
 $document.DefaultPageSettings.PaperSize=$script:k99PaperSize
 $document.DefaultPageSettings.Margins=[System.Drawing.Printing.Margins]::new(0,0,0,0)
 $document.DefaultPageSettings.Landscape=$false
 $document.OriginAtMargins=$false
 $document.add_QueryPageSettings({
  param($sender,$qEvent)
  $qEvent.PageSettings.PaperSize=$script:k99PaperSize
  $qEvent.PageSettings.Margins=[System.Drawing.Printing.Margins]::new(0,0,0,0)
  $qEvent.PageSettings.Landscape=$false
 })
 $document.add_PrintPage({
  param($sender,$pageEvent)
  $image=[System.Drawing.Image]::FromFile([string]$script:k99LabelPages[$script:k99LabelIndex])
  try {
   $pageEvent.Graphics.TranslateTransform(-$pageEvent.PageSettings.HardMarginX,-$pageEvent.PageSettings.HardMarginY)
   $pageEvent.Graphics.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
   $pageEvent.Graphics.DrawImage($image,[System.Drawing.RectangleF]::new(0,0,118,$script:k99PaperHeight))
  }finally{$image.Dispose()}
  $script:k99LabelIndex++
  $pageEvent.HasMorePages=$script:k99LabelIndex -lt $script:k99LabelPages.Count
 })
 $attempted=$true
 $document.Print()
  @{state="submitted";message="30mm 세로 태그를 인쇄창 없이 Windows 인쇄 대기열에 전달했습니다. 선택 장치: $printer. 실제 출력 여부는 라벨 프린터에서 확인해 주세요."}|ConvertTo-Json -Compress
}catch{
 if($attempted){@{state="uncertain";message="태그 인쇄 요청 후 결과를 확인하지 못했습니다. 중복 출력 방지를 위해 자동 재시도하지 않습니다. 프린터와 Windows 인쇄 대기열을 확인하세요."}|ConvertTo-Json -Compress}
 else{@{state="failed";message="30mm 라벨 무인 출력 준비에 실패했습니다. 프린터 드라이버·연결·용지 설정을 확인하세요. 인쇄 대화상자로 대신 열지 않았습니다."}|ConvertTo-Json -Compress}
}finally{if($document){$document.Dispose()}}`;
