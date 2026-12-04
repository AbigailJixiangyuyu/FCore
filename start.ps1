$ErrorActionPreference = 'Stop'

function Start-DevService($command, $arguments, $directory) {
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = $command
    $info.Arguments = $arguments
    $info.WorkingDirectory = Join-Path $PSScriptRoot $directory
    $info.UseShellExecute = $false
    return [System.Diagnostics.Process]::Start($info)
}

function Wait-BackendReady($backend) {
    Write-Host 'Waiting for FastAPI on port 8000...'
    $timer = [System.Diagnostics.Stopwatch]::StartNew()
    while ($timer.Elapsed.TotalSeconds -lt 120) {
        if ($backend.HasExited) {
            throw "FastAPI exited during startup (code $($backend.ExitCode)). See its output above."
        }
        try {
            $request = [System.Net.WebRequest]::Create('http://127.0.0.1:8000/api/health')
            $request.Proxy = $null
            $request.Timeout = 1500
            $response = $request.GetResponse()
            $response.Close()
            return
        } catch [System.Net.WebException] {
            if ($_.Exception.Response) { $_.Exception.Response.Close() }
        }
        Start-Sleep -Milliseconds 300
    }
    throw 'FastAPI did not become ready within 120 seconds. Check the backend output above.'
}

$uv = (Get-Command uv.exe).Source
$npm = (Get-Command npm.cmd).Source
$services = @()
try {
    $services += Start-DevService $uv 'run fastapi dev --host 127.0.0.1 --port 8000' 'backend'
    Wait-BackendReady $services[0]
    $services += Start-DevService $env:ComSpec ('/d /s /c ""{0}" run dev"' -f $npm) 'frontend'
    Write-Host 'Paper view: http://127.0.0.1:5173/#paper'
    Write-Host 'Press Ctrl+C to stop both services.'
    while ($true) {
        foreach ($service in $services) {
            if ($service.HasExited) {
                throw "A development service exited (code $($service.ExitCode)). See its output above."
            }
        }
        Start-Sleep -Milliseconds 500
    }
} finally {
    foreach ($service in $services) {
        if (-not $service.HasExited) {
            taskkill.exe /PID $service.Id /T /F 2>$null | Out-Null
        }
        $service.Dispose()
    }
}
