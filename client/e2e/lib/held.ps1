param([string]$Act = "find")
# Finds processes of the test build that claims point at, and ends them when asked. Each one is
# opened and held first, its program and start time are read from that held process, and that same
# held process is the one that is ended. Windows gives an id to no other process while it is held.
$ask = [Console]::In.ReadToEnd() | ConvertFrom-Json
$programs = @($ask.programs)
$filter = @($programs | ForEach-Object { "Name = '$(Split-Path $_ -Leaf)'" } | Sort-Object -Unique) -join " OR "

$held = @()
foreach ($row in Get-CimInstance Win32_Process -Filter $filter -ErrorAction Stop) {
    $process = Get-Process -Id $row.ProcessId -ErrorAction Ignore
    if (-not $process -or -not $process.Handle) { continue }
    $program = $process.Path
    if (-not $program -or $programs -notcontains $program) { continue }
    $created = ([DateTimeOffset]$process.StartTime).ToUnixTimeMilliseconds()
    # The row is of the held process only when both started at the same time.
    $listed = ([DateTimeOffset]$row.CreationDate).ToUnixTimeMilliseconds()
    if ([Math]::Abs($created - $listed) -gt 1000) { continue }
    $held += [pscustomobject]@{
        process = $process
        id      = [int64]$row.ProcessId
        parent  = [int64]$row.ParentProcessId
        created = $created
        program = $program
        mine    = $false
    }
}

# A claim is a process id with the times in which it was created (from, to) and the latest time at
# which it was still alive (until). A child counts only when it started while the parent lived.
$claims = [System.Collections.Generic.List[object]]::new()
foreach ($claim in @($ask.claims)) { $claims.Add($claim) }
$now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
do {
    $found = $false
    foreach ($one in $held) {
        if ($one.mine) { continue }
        foreach ($claim in $claims) {
            $itself = $one.id -eq $claim.pid -and $null -ne $claim.to -and
                $one.created -ge $claim.from -and $one.created -le $claim.to
            $child = $one.parent -eq $claim.pid -and $null -ne $claim.until -and
                $one.created -ge $claim.from -and $one.created -le $claim.until
            if (-not ($itself -or $child)) { continue }
            $one.mine = $true
            $found = $true
            $claims.Add([pscustomobject]@{
                    pid = $one.id; from = $one.created; to = $one.created; until = $now
                })
            break
        }
    }
} while ($found)

foreach ($one in $held) {
    if (-not $one.mine) { continue }
    if ($Act -eq "end") {
        try { $one.process.Kill() } catch { continue }
    }
    "$($one.id)|$($one.parent)|$($one.created)|$($one.program)"
}
