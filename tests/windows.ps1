# Used by the GitHub workflow on a Windows computer.
#   -Setup file -Version x.y.z   installs that file and lets the app try its features on tests/sample.pdf by itself (windows-app/page/self-test.js)
#   -UpdateTo x.y.z              installs the release before x.y.z and lets the app update itself
param([string]$Setup, [string]$Version, [string]$UpdateTo)
$ErrorActionPreference = 'Stop'
$app = "$env:LOCALAPPDATA\Programs\Newspaper Reader\Newspaper Reader.exe"
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NewspaperReader'
$result = Join-Path ([IO.Path]::GetTempPath()) 'newspaper-reader-test.txt'
Remove-Item $result -ErrorAction SilentlyContinue
function Installed { (Get-ItemProperty $key -ErrorAction SilentlyContinue).DisplayVersion }

$wv = 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
$pv = (Get-ItemProperty $wv -ErrorAction SilentlyContinue).pv
if (-not $pv) {
  'WebView2 is not on this computer, getting it from Microsoft'
  Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile webview2.exe
  Start-Process .\webview2.exe -ArgumentList '/silent', '/install' -Wait
  $pv = (Get-ItemProperty $wv -ErrorAction SilentlyContinue).pv
}
"WebView2 $pv on $((Get-CimInstance Win32_OperatingSystem).Caption)"

if ($UpdateTo) {
  $before = gh release list --exclude-drafts --limit 10 --json tagName --jq '.[].tagName' | Where-Object { $_ -ne "v$UpdateTo" } | Select-Object -First 1
  if (-not $before) { 'This is the first release, so there is nothing to update from.'; exit 0 }
  gh release download $before -p 'Newspaper-Reader-Setup.exe'
  $Setup = 'Newspaper-Reader-Setup.exe'
}
Start-Process ".\$Setup" -ArgumentList '/S' -Wait
"Installed version $(Installed)"
if (-not (Test-Path $app)) { throw 'The app is not where it should be.' }

if ($UpdateTo) {
  Start-Process $app -ArgumentList '--self-test-update'
  $end = (Get-Date).AddMinutes(4)
  while ((Installed) -ne $UpdateTo) {
    if (Test-Path $result) { throw "The app did not update: $(Get-Content $result -Raw)" }
    if ((Get-Date) -gt $end) { throw "Still on version $(Installed) after 4 minutes." }
    Start-Sleep 1
  }
  Start-Sleep 5
  $again = Get-CimInstance Win32_Process -Filter "Name='Newspaper Reader.exe'" | Select-Object -First 1
  if (-not $again) { throw 'It updated, but did not open again.' }
  $real = (Get-Item $app).VersionInfo.ProductVersion
  if ($real -ne $UpdateTo) { throw "The program still says $real." }
  "Updated by itself to $UpdateTo and opened again: $($again.CommandLine)"
  Stop-Process -Name 'Newspaper Reader' -Force
  exit 0
}

if ((Installed) -ne $Version) { throw "Expected version $Version." }
$sample = (Resolve-Path (Join-Path $PSScriptRoot 'sample.pdf')).Path
$ai = Start-Process python -ArgumentList "`"$(Join-Path $PSScriptRoot 'pretend-ai.py')`"" -PassThru -WindowStyle Hidden
certutil -addstore -f Root (Join-Path $PSScriptRoot 'pretend.pem') | Select-Object -Last 1      # this computer trusts the pretend service
$cloud = Start-Process python -ArgumentList "`"$(Join-Path $PSScriptRoot 'pretend-cloud.py')`"" -PassThru -WindowStyle Hidden
$run = Start-Process $app -ArgumentList '--self-test', "`"$sample`"" -PassThru
$null = $run.Handle      # keeps the exit code readable
if (-not $run.WaitForExit(600000)) { $run.Kill(); throw 'The app did not finish its test in 10 minutes.' }
Stop-Process -Id $ai.Id, $cloud.Id -ErrorAction SilentlyContinue
$said = if (Test-Path $result) { Get-Content $result -Raw } else { 'nothing' }
"The app says: $said"
if (-not $said.StartsWith('ok')) {
  'Exit code 0x{0:X8}' -f $run.ExitCode
  Get-WinEvent -FilterHashtable @{ LogName = 'Application'; StartTime = (Get-Date).AddMinutes(-10); Level = 1, 2 } -ErrorAction SilentlyContinue | Select-Object -First 4 | ForEach-Object { "--- $($_.ProviderName)"; $_.Message }
}
if (-not $said.StartsWith("ok $Version")) { throw 'The test failed.' }
$keys = Get-Content (Join-Path $env:LOCALAPPDATA 'NewspaperReader\ai-keys.json') -Raw
if (-not $keys.Contains('example.com:443') -or $keys.Contains('left-key-9999') -or $keys.Contains('localhost')) { throw "The kept AI keys are not as they should be: $($keys.Length) letters." }
$clips = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Newspaper Clippings'
$files = Get-ChildItem $clips
$files | ForEach-Object { "  $($_.Name)  $($_.Length) bytes" }
foreach ($kind in '.md', '.html', '.png', '.json') { if (-not ($files | Where-Object { $_.Extension -eq $kind -and $_.Length -gt 200 })) { throw "No $kind file was saved in $clips." } }
if (-not (Get-Content (Join-Path $clips '*.md') -Raw -Encoding utf8).Contains("Test note $([char]0x20B9)5")) { throw 'The note is not in the Markdown file.' }
Start-Process "$(Split-Path $app)\Uninstall.exe" -ArgumentList '/S' -Wait
Start-Sleep 4
if (Test-Path $app) { throw 'Uninstalling left the app behind.' }
if (-not (Test-Path $clips)) { throw 'Uninstalling removed the clippings.' }
'Uninstalled cleanly.'
exit 0
