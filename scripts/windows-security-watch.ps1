param([ValidateRange(30, 7200)][int]$WatchSeconds = 1800)
$ErrorActionPreference = 'Stop'
$reportDir = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../reports/windows-security'))
[IO.Directory]::CreateDirectory($reportDir) | Out-Null
$watchPath = Join-Path $reportDir 'watch.json'
$eventsPath = Join-Path $reportDir 'events.json'
$state = [ordered]@{ readable = $false; status = 'starting'; updatedAt = [DateTime]::UtcNow.ToString('o'); chrome4625 = 0; lockouts = 0 }
function Write-State {
  $state.updatedAt = [DateTime]::UtcNow.ToString('o')
  $temp = $watchPath + '.tmp'
  [IO.File]::WriteAllText($temp, ($state | ConvertTo-Json -Depth 4), [Text.UTF8Encoding]::new($false))
  Move-Item -LiteralPath $temp -Destination $watchPath -Force
}
function Read-Events([string]$Query) {
  try { @(Get-WinEvent -LogName Security -FilterXPath $Query -MaxEvents 2000 -ErrorAction Stop) }
  catch { if ($_.FullyQualifiedErrorId -like 'NoMatchingEventsFound*') { @() } else { throw } }
}
function Summarize-Event($Event) {
  $xml = [xml]$Event.ToXml(); $values = @{}
  foreach ($entry in $xml.Event.EventData.Data) { $values[$entry.Name] = $entry.'#text' }
  [ordered]@{ recordId = $Event.RecordId; time = $Event.TimeCreated.ToUniversalTime().ToString('o'); id = $Event.Id; process = $values.ProcessName; processId = $values.ProcessId; status = $values.Status; subStatus = $values.SubStatus; logonType = $values.LogonType; authenticationPackage = $values.AuthenticationPackageName }
}
try {
  # Explicit access check: "no matching events" alone is not proof of readable audit logs.
  $log = Get-WinEvent -ListLog Security -ErrorAction Stop
  if (!$log.IsEnabled) { throw 'Security log is disabled; no browser verification is permitted.' }
  $latest = Get-WinEvent -LogName Security -MaxEvents 1 -ErrorAction Stop
  $state.baselineRecordId = $latest.RecordId
  $state.startedAt = [DateTime]::UtcNow.ToString('o')
  $before = @(Read-Events '*[System[(EventID=4625 or EventID=4740) and TimeCreated[timediff(@SystemTime) <= 86400000]]]' | ForEach-Object { Summarize-Event $_ })
  [IO.File]::WriteAllText((Join-Path $reportDir 'before.json'), (ConvertTo-Json -InputObject $before -Depth 4), [Text.UTF8Encoding]::new($false))
  $state.readable = $true; $state.status = 'watching'; Write-State
  Write-Host "Read-only Security monitoring active for $WatchSeconds seconds. Ctrl+C stops monitoring."
  Write-Host 'On the first Chrome 4625 or any 4740, testing is blocked. No account policies or logs are changed.'
  $deadline = [DateTime]::UtcNow.AddSeconds($WatchSeconds)
  while ([DateTime]::UtcNow -lt $deadline) {
    $query = "*[System[(EventID=4625 or EventID=4740) and EventRecordID > $($state.baselineRecordId)]]"
    $events = @(Read-Events $query | ForEach-Object { Summarize-Event $_ })
    $state.chrome4625 = @($events | Where-Object { $_.id -eq 4625 -and $_.process -match '(^|[\\/])chrome\.exe$' }).Count
    $state.lockouts = @($events | Where-Object { $_.id -eq 4740 }).Count
    [IO.File]::WriteAllText($eventsPath, (ConvertTo-Json -InputObject $events -Depth 4), [Text.UTF8Encoding]::new($false))
    if ($state.chrome4625 -gt 0 -or $state.lockouts -gt 0) { $state.status = 'blocked'; Write-State; throw 'New Chrome login failure or account lockout detected. Stop browser tests; do not retry.' }
    Write-State
    Start-Sleep -Seconds 1
  }
  $state.status = 'finished'; Write-State
} catch {
  $state.status = 'blocked'; $state.error = $_.Exception.Message; Write-State
  Write-Error $_
} finally {
  if ($state.status -eq 'watching') { $state.status = 'stopped'; Write-State }
}
