# Stops the local run that start-local.bat started (Windows, no admin):
# the app on its port and the planner on its own, found by the port each
# listens on (not by window title: the app's window closing left Next's own
# server running on 3000). The planner is never stopped in the middle of a
# plan build, a what-if or a compare (or when it does not answer whether it
# is) unless -Force: stopping it then left Excel's automation half done.
# -KeepAppIfBusy: while the planner is busy, leave the app running too, so
# nothing is stopped before the person is asked and the build can be watched.
# After the planner stops, the Excel / LibreOffice copies its automation
# left behind are closed; an Excel the person opened is left alone.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\stop-local.ps1 [-AppPort 3000] [-PlannerPort 8765] [-Force] [-KeepAppIfBusy]
#
# Exit 0: stopped. Exit 2: the planner is busy and was left running.
param(
  [int]$AppPort = 3000,
  [int]$PlannerPort = 8765,
  [switch]$Force,
  [switch]$KeepAppIfBusy
)

function Get-Listeners([int]$Port) {
  try {
    return @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction Stop | Select-Object -ExpandProperty OwningProcess -Unique | Where-Object { $_ -gt 0 })
  } catch {
    # older Windows: netstat -ano, the 5th column of a LISTENING row
    return @(netstat -ano | Select-String 'LISTENING' | ForEach-Object {
      $f = ($_.Line -split '\s+') | Where-Object { $_ }
      if ($f.Count -ge 5 -and $f[1] -match ":$Port$") { [int]$f[4] }
    } | Select-Object -Unique)
  }
}

function Get-Proc([int]$Id) {
  Get-CimInstance Win32_Process -Filter "ProcessId=$Id" -ErrorAction SilentlyContinue
}

# The process listening, its children, and the windows start-local.bat
# opened for it (the cmd and npx above it whose command line names it).
function Stop-Served([int]$Port, [string]$Pattern, [string]$Label) {
  $ids = Get-Listeners $Port
  if (-not $ids) { Write-Host "  $Label - not running (nothing on port $Port)"; return }
  foreach ($id in $ids) {
    $up = @()
    $p = Get-Proc $id
    while ($p -and $p.ParentProcessId) {
      $parent = Get-Proc $p.ParentProcessId
      if (-not $parent -or $parent.Name -notmatch '^(cmd|node|python|py)\.exe$' -or $parent.CommandLine -notmatch $Pattern) { break }
      $up += $parent.ProcessId
      $p = $parent
    }
    & taskkill /PID $id /T /F *> $null
    foreach ($a in $up) { & taskkill /PID $a /T /F *> $null }
  }
  Start-Sleep -Milliseconds 500
  if (Get-Listeners $Port) { Write-Host "  $Label - [WARN] port $Port is still in use" } else { Write-Host "  $Label - stopped (port $Port free)" }
}

# Is the planner building, simulating or comparing right now? A planner on
# the port that does not answer its build status counts as busy (never
# stopped on a guess); what-if and compare are asked too where it has them.
function Test-PlannerBusy([int]$Port) {
  try {
    $s = Invoke-RestMethod -UseBasicParsing -TimeoutSec 8 "http://127.0.0.1:$Port/planning/api/run/status"
    if ($s.running) { return 'building a plan' }
  } catch { return 'not answering its status' }
  foreach ($what in @(@('sim/status', 'a what-if'), @('compare/status', 'a compare'))) {
    try {
      $s = Invoke-RestMethod -UseBasicParsing -TimeoutSec 3 "http://127.0.0.1:$Port/planning/api/$($what[0])"
      if ($s.running) { return $what[1] }
    } catch {}
  }
  return $null
}

# Excel or LibreOffice the planner's automation started and left behind:
# Excel started through automation (/automation - an Excel opened by hand,
# or for an object embedded in Word, has no /automation) or a headless
# LibreOffice, started after the planner itself. Nothing else is touched.
function Stop-OrphanOffice([datetime]$Since) {
  $left = @(Get-CimInstance Win32_Process -Filter "Name='EXCEL.EXE' OR Name='soffice.exe' OR Name='soffice.bin'" -ErrorAction SilentlyContinue |
    Where-Object {
      (($_.Name -eq 'EXCEL.EXE' -and $_.CommandLine -match '/automation') -or ($_.Name -ne 'EXCEL.EXE' -and $_.CommandLine -match '--headless')) -and
      $_.CreationDate -ge $Since
    })
  foreach ($x in $left) {
    try { Stop-Process -Id $x.ProcessId -ErrorAction Stop } catch { & taskkill /PID $x.ProcessId /F *> $null }
  }
  if ($left.Count) { Write-Host "  Office automation - closed $($left.Count) leftover process(es)" }
}

Write-Host "Stopping the local run..."
$plannerIds = Get-Listeners $PlannerPort
$busy = if ($plannerIds -and -not $Force) { Test-PlannerBusy $PlannerPort } else { $null }
if (-not ($busy -and $KeepAppIfBusy)) { Stop-Served -Port $AppPort -Pattern 'next|npx' -Label 'App' }
if ($busy) {
  Write-Host "  Planning - $busy`: left running so its work finishes cleanly."
  exit 2
}
# when the planner started: the Office copies to close are the ones after it
$planner = $plannerIds | ForEach-Object { Get-Proc $_ } | Where-Object { $_ } | Sort-Object CreationDate | Select-Object -First 1
Stop-Served -Port $PlannerPort -Pattern 'app\.py' -Label 'Planning'
if ($planner) { Stop-OrphanOffice -Since $planner.CreationDate }
exit 0
