# Render the overlay page's UI scenarios (core's overlay-dev/scenarios.js, vendored) to PNG with headless Edge: no game, no installs.
# Each shot is /dev/harness.html (served by the Studio's server, the app run with --serve, on a random port) with no controls: the page at that resolution over a stand-in backdrop, with
# outlined guides where other game UI sits (OStim Prism, OStim HUD meters, subtitles, cinematic bars).
# usage: tools\ui-shot.ps1                               every scenario, 2560x1440, scenery backdrop
#        tools\ui-shot.ps1 -Scenario long,folded -Size 1920x1080 -Bg snow -Guides none
# Output: out\shots\<scenario>-<w>x<h>-<bg>.png (out\ is git-ignored)
param(
	[string[]]$Scenario = @(),
	[string]$Size = "2560x1440",
	[ValidateSet("scenery", "snow", "dark", "none")][string]$Bg = "scenery",
	[string]$Guides = "",           # "" = the harness default; "all", "none" or a comma list (letterbox,prism,ostimhud,subtitles,skyrimnet)
	[string]$Out = (Join-Path $PSScriptRoot "..\out\shots")
)
$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw "Microsoft Edge not found" }

# check the scripts first (tools/check-scripts.js; needs Node.js): a broken script otherwise shows only in play
if (Get-Command node -ErrorAction SilentlyContinue) {
	& node (Join-Path $PSScriptRoot "check-scripts.js")
	if ($LASTEXITCODE) { Write-Warning "the scripts have errors (above)" }
} else { Write-Host "Node.js not found: skipped the script check (tools/check-scripts.js)" }

$Scenario = @($Scenario | ForEach-Object { $_ -split "," } | Where-Object { $_ })   # -File passes "a,b" as one string
if (-not $Scenario.Count) {
	$src = Get-Content -Raw (Join-Path $root "vendor\ostimvn-core\overlay-dev\scenarios.js")
	$Scenario = [regex]::Matches($src, '(?m)^\s{4}"([a-z0-9-]+)":\s*\{') | ForEach-Object { $_.Groups[1].Value }
}
$w, $h = $Size -split "x"
New-Item -ItemType Directory -Force $Out | Out-Null
$profileDir = Join-Path $env:TEMP "osv-ui-shot-edge"
# the page is served (scripts and portraits come from the mock API of the Studio's server: the app run with --serve), on a port of its own
$bin = & node -e "process.stdout.write(require(process.argv[1]).appBinary() || '')" (Join-Path $PSScriptRoot "studio-mock.js")
if (-not $bin) { throw "No app build: the Studio's server serves the page for the shots (cargo build in app\src-tauri, or run tools\ui-serve.ps1 once)" }
$port = 8790 + (Get-Random -Minimum 100 -Maximum 900)
$server = Start-Process -FilePath $bin -ArgumentList @("--serve", "--repo", "`"$root`"", "--state", "`"$(Join-Path $root 'out\ui-shot-state')`"", "--port", $port) -PassThru -WindowStyle Hidden
$base = "http://127.0.0.1:$port"
for ($i = 0; $i -lt 50; $i++) {
	try { Invoke-WebRequest -UseBasicParsing "$base/api/info" -TimeoutSec 1 | Out-Null; break } catch { Start-Sleep -Milliseconds 100 }
}

foreach ($s in $Scenario) {
	$q = "scenario=$s&w=$w&h=$h&bg=$Bg&chrome=0"
	if ($Guides) { $q += "&guides=$Guides" }
	$png = Join-Path (Resolve-Path $Out) "$s-${w}x$h-$Bg.png"
	$args = @("--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--user-data-dir=$profileDir",
		"--window-size=$w,$h", "--virtual-time-budget=4000", "--screenshot=$png", "$base/dev/harness.html?$q")
	$ErrorActionPreference = "Continue"   # Edge reports "bytes written" on stderr
	& $edge @args 2>&1 | Out-Null
	$ErrorActionPreference = "Stop"
	if (Test-Path $png) { Write-Host "SHOT $png" } else { Write-Warning "no shot for $s" }
}
Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
