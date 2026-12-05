$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$python = Join-Path $root 'backend\.venv\Scripts\python.exe'
if (!(Test-Path $python) -or !(Test-Path "$root\frontend\node_modules\.bin\vite.cmd")) {
    throw 'Install the dependencies first. See README.md.'
}
if (!(Test-Path "$root\.env")) {
    Copy-Item -LiteralPath "$root\.env.example" -Destination "$root\.env"
}
Push-Location "$root\backend"
try {
    & $python -m app.demo
    if ($LASTEXITCODE) { throw 'Sample initialization failed.' }
    $server = Start-Process -FilePath $python -ArgumentList '-m uvicorn app.main:app --host 127.0.0.1 --port 8000' -WorkingDirectory (Get-Location).Path -PassThru -WindowStyle Hidden
    try {
        for ($attempt = 0; $attempt -lt 40; $attempt++) {
            if ($server.HasExited) { throw 'FastAPI exited. Check port 8000 and your environment.' }
            try { $health = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 1 } catch { $health = $null }
            if ($health.mode -eq 'local_fastapi') { break }
            Start-Sleep -Milliseconds 250
        }
        if ($health.mode -ne 'local_fastapi') { throw 'FastAPI startup timed out.' }
        Set-Location "$root\frontend"
        npm.cmd run dev -- --host 127.0.0.1 --strictPort
        if ($LASTEXITCODE) { throw 'Vite failed to start.' }
    } finally {
        if (!$server.HasExited) { Stop-Process -Id $server.Id }
    }
} finally {
    Pop-Location
}
