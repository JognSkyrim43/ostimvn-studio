# Serve the pages on http://127.0.0.1:8777 so the UI harness and the Studio work in any browser or preview pane: the
# Studio's server (the desktop app run with --serve, dev mode on this checkout) with core's overlay at /, its harness
# at /dev/ and the Studio at /dev/studio/, plus the mock of OStimVN.dll's web API (core's spec/web-api.md).
# Builds the app first (cargo build in app\src-tauri) when there is no build yet.
# usage: tools\ui-serve.ps1 [-Port 8777]     then open http://127.0.0.1:8777/dev/harness.html
#                                                  or http://127.0.0.1:8777/dev/studio/   (Ctrl+C stops)
param([int]$Port = 8777)
$ErrorActionPreference = "Stop"
$studio = Resolve-Path (Join-Path $PSScriptRoot "..")
& node (Join-Path $PSScriptRoot "prepare.js")   # the generated files the pages read (core at core.ref, spec.js, the MCP manifest)
if ($LASTEXITCODE) { throw "tools\prepare.js failed" }
$bin = & node -e "process.stdout.write(require(process.argv[1]).appBinary() || '')" (Join-Path $PSScriptRoot "studio-mock.js")
if (-not $bin) {
	Write-Host "No app build yet: cargo build in app\src-tauri (a few minutes the first time)"
	& cargo build --manifest-path (Join-Path $studio "app\src-tauri\Cargo.toml")
	if ($LASTEXITCODE) { throw "cargo build failed" }
	$bin = & node -e "process.stdout.write(require(process.argv[1]).appBinary() || '')" (Join-Path $PSScriptRoot "studio-mock.js")
}
Write-Host "UI harness: http://127.0.0.1:$Port/dev/harness.html   Studio: http://127.0.0.1:$Port/dev/studio/"
$savedMockCharacters = $env:OSV_MOCK_CHARACTERS
try {
	$env:OSV_MOCK_CHARACTERS = "1"
	& $bin --serve --repo $studio --port $Port
} finally {
	$env:OSV_MOCK_CHARACTERS = $savedMockCharacters
}
