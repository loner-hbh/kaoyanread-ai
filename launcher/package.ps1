param(
    [string]$Go = 'go',
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '..\release')
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$stage = Join-Path ([IO.Path]::GetTempPath()) ('kaoyanread-build-' + [guid]::NewGuid())
$null = New-Item -ItemType Directory -Path $stage
$bundle = New-Item -ItemType Directory -Path "$stage\bundle"
Push-Location "$root\frontend"
try {
    npm.cmd run build -- --mode portable --outDir "$stage\site"
    if ($LASTEXITCODE) { throw 'Frontend build failed.' }
} finally { Pop-Location }
Copy-Item "$root\launcher\main.go" $stage
Copy-Item "$root\CLOUD_DEPLOY.md" "$stage\site\AI配置说明.txt"
Copy-Item "$root\README.md" "$stage\site\源码运行说明.txt"
$goRoot = & $Go env GOROOT
if ($LASTEXITCODE) { throw 'Go unavailable.' }
if ((& $Go env GOOS) -ne 'windows' -or (& $Go env GOARCH) -ne 'amd64') { throw 'Use Windows x64 Go.' }
Push-Location $stage
try {
    & $Go build -trimpath -ldflags '-s -w' -o "$bundle\开始阅读.exe" main.go
    if ($LASTEXITCODE) { throw 'Launcher build failed.' }
} finally { Pop-Location }
Copy-Item "$goRoot\LICENSE" "$bundle\GO-LICENSE.txt"
Copy-Item "$root\LICENSE","$root\THIRD_PARTY_NOTICES.md","$stage\site\third-party-licenses.txt" $bundle
Copy-Item "$root\launcher\使用说明.txt" $bundle
$null = New-Item -ItemType Directory -Force $OutputDirectory
$zip = Join-Path (Resolve-Path $OutputDirectory) 'KaoyanRead-Sample-Windows-x64.zip'
Compress-Archive -LiteralPath (Get-ChildItem -LiteralPath $bundle -File).FullName -DestinationPath $zip -Force
Get-FileHash -Algorithm SHA256 $zip
if ((Split-Path (Resolve-Path $stage).Path -Parent) -eq ([IO.Path]::GetTempPath()).TrimEnd('\') -and (Split-Path $stage -Leaf) -match '^kaoyanread-build-[a-f0-9-]{36}$') {
    Remove-Item -LiteralPath $stage -Recurse -Force
}
