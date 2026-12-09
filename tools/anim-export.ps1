# Export the test OStim scenes' animations for the scene preview (web/anim/anim.html, served as view/dev/anim.html) with osv-anim.
# Reads the MO2 instance only. Builds tools\osv-anim first if its exe is missing (or with -Build).
# usage: tools\anim-export.ps1 [-Scenes <ids.txt>] [-Out <folder>] [-Mods <MO2 mods>] [-Modlist <modlist.txt>] [-Skeleton <skeleton.hkx>] [-Build]
# -Mods, -Modlist and -Skeleton default to the machine config (env vars or local.config.json, see tools\config.ps1).
param(
	[string]$Scenes = (Join-Path $PSScriptRoot "osv-anim\test-scenes.txt"),
	[string]$Out = (Join-Path $PSScriptRoot "..\out\anim"),
	[string]$Mods = "",
	[string]$Modlist = "",
	[string]$Skeleton = "",
	# creature skeletons that are only in the game's BSAs, extracted as loose files (meshes/actors/...)
	[string]$Vanilla = (Join-Path $PSScriptRoot "..\out\skeletons"),
	[switch]$Build
)
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "config.ps1"); $cfg = Get-OsvConfig
if (-not $Mods) { $Mods = $cfg.mods }
if (-not $Modlist) { $Modlist = $cfg.modlist }
if (-not $Skeleton) { $Skeleton = $cfg.skeleton }
if (-not $Mods -or -not $Modlist -or -not $Skeleton) { throw "set the MO2 instance and profile (local.config.json `"mo2`", `"profile`", or -Mods / -Modlist / -Skeleton)" }
$crate = Join-Path $PSScriptRoot "osv-anim"
$exe = Join-Path $crate "target\release\osv-anim.exe"
if ($Build -or -not (Test-Path $exe)) {
	Push-Location $crate
	try { cargo build --release; if ($LASTEXITCODE) { throw "cargo build failed" } } finally { Pop-Location }
}
$extra = @()
if (Test-Path $Vanilla) { $extra = @("--vanilla", $Vanilla) } else { Write-Warning "no ${Vanilla}: scenes with vanilla creatures get no preview" }
& $exe export --mods $Mods --modlist $Modlist --skeleton $Skeleton --scenes $Scenes --out $Out @extra
if ($LASTEXITCODE) { throw "osv-anim export failed ($LASTEXITCODE)" }
