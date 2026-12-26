# Weekly backup: database tables, then uploaded files. Started by the Windows
# scheduled task "Unicloud CRM weekly backup" (Mondays 08:00). Only reads from Supabase.
# Log: backups\logs\backup-<date>.log. Exit code 0 = both parts worked.
# Keep this file ASCII: Windows PowerShell 5.1 misreads UTF-8 without a BOM.
param(
  [string[]]$Jobs = @('backup.mjs', 'backup-files.mjs'),
  [int]$RetrySeconds = 120,
  [string]$LogDir = '',
  [switch]$NoPopup
)
$repo = Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $repo
if (-not $LogDir) { $LogDir = Join-Path $repo 'backups\logs' }
New-Item -ItemType Directory -Force $LogDir | Out-Null
$log = Join-Path $LogDir ("backup-{0:yyyy-MM-dd}.log" -f (Get-Date))
$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $node) { $node = Join-Path $env:ProgramFiles 'nodejs\node.exe' }

function Write-Log($text) {
  [IO.File]::AppendAllText($log, ("{0:HH:mm:ss} {1}`r`n" -f (Get-Date), $text))
}

$failed = @()
foreach ($job in $Jobs) {
  $ok = $false
  # The network may still be coming up when a missed run starts at sign-in.
  for ($try = 1; $try -le 3 -and -not $ok; $try++) {
    if ($try -gt 1) { Start-Sleep -Seconds $RetrySeconds }
    Write-Log "START $job (try $try)"
    # Start-Process writes node's UTF-8 output to files unchanged; then it joins the log.
    $code = 1
    try {
      $run = Start-Process -FilePath $node -ArgumentList "scripts\$job" -WorkingDirectory $repo -NoNewWindow -Wait -PassThru `
        -RedirectStandardOutput "$log.out" -RedirectStandardError "$log.err" -ErrorAction Stop
      $code = $run.ExitCode
    } catch { Write-Log "could not start node: $($_.Exception.Message)" }
    foreach ($part in "$log.out", "$log.err") {
      if (Test-Path -LiteralPath $part) {
        [IO.File]::AppendAllText($log, [IO.File]::ReadAllText($part))
        Remove-Item -LiteralPath $part
      }
    }
    $ok = ($code -eq 0)
    Write-Log "END $job exit $code"
  }
  if (-not $ok) { $failed += $job }
}

if ($failed) {
  Write-Log "RESULT FAILED: $($failed -join ', ')"
  if (-not $NoPopup) {
    [void](New-Object -ComObject WScript.Shell).Popup("Unicloud CRM backup FAILED: $($failed -join ', ')`n`nLog: $log", 3600, 'Unicloud CRM backup', 48)
  }
  exit 1
}
Write-Log 'RESULT OK'
exit 0
