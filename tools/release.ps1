# Build the Studio's release archives into release\ (core's tools\release.ps1 packs the player file; give both the same
# -Out for one release folder):
#   release\OStimVN-Studio-<ver>.7z   OStim VN Studio, the desktop app, as an MO2 mod: Tools\OStim VN Studio\
#                                     OStimVNStudio.exe (one portable exe with the web UI and the example packs in it;
#                                     uses the system WebView2) plus its licences. Installed like any mod and added as
#                                     an MO2 executable, like BodySlide. Needs -StudioExe (or the cargo build of
#                                     app\src-tauri in its target\release folder); left out with a warning without it
#   release\OStimVN-Jenassa-<ver>.7z  only with -Jenassa: the optional example story mod (examples\jenassa-showcase:
#                                     plugin, SEQ, scripts, the story pack), installed as its own mod. For Nexus only,
#                                     never a GitHub release asset (GitHub stays SFW)
#   release\SHA256SUMS.txt            every OStimVN-* archive in the folder
# The version is the repo's VERSION. Core's files come from vendor\ostimvn-core (THIRD-PARTY-NOTICES.md,
# lib\pex-scrub.js), which tools\prepare.js fills from core at core.ref (it runs first).
# Every staged folder must pass tools\privacy-check.js, or nothing is packed. Without 7-Zip the files are .zip.
# usage: tools\release.ps1 [-StudioExe <OStimVNStudio.exe>] [-Out <folder>] [-Jenassa]
param(
	[string]$StudioExe = "",
	[switch]$Jenassa,
	[string]$Out = (Join-Path $PSScriptRoot "..\release")
)
$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$vendorCore = Join-Path $root "vendor\ostimvn-core"
# a file of the repo root while the Studio still lives in this repo (VERSION, LICENSE, LICENSE-EXCEPTIONS.md): studio\<name>, else ..\<name>
function Get-RootFile([string]$name) {
	foreach ($f in (Join-Path $root $name), (Join-Path $root "..\$name")) { if (Test-Path $f) { return (Resolve-Path $f).Path } }
	throw "no $name in $root or the folder above"
}
$version = (Get-Content -Raw (Get-RootFile "VERSION")).Trim()
if ($version -notmatch '^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$') { throw "VERSION is not a version: '$version'" }
node (Join-Path $root "tools\prepare.js")
if ($LASTEXITCODE) { throw "tools\prepare.js failed (core at core.ref: set coreRepo in local.config.json)" }
$work = Join-Path $root "out\release"
if (Test-Path $work) { Remove-Item -Recurse -Force $work }
New-Item -ItemType Directory -Force $work, $Out | Out-Null
$Out = (Resolve-Path $Out).Path

# 1. helpers for the README files below
$crlf = { param($s) $s.Replace("`r`n", "`n").Replace("`n", "`r`n") }
$utf8 = New-Object Text.UTF8Encoding $false

# 2. the Studio desktop app as an MO2 mod (Tools\OStim VN Studio\)
if (-not $StudioExe) { $StudioExe = Join-Path $root "app\src-tauri\target\release\OStimVNStudio.exe" }
$studioApp = Join-Path $work "OStimVN-Studio-$version"
$studioLic = $null
if (Test-Path $StudioExe) {
	$appDir = Join-Path $studioApp "Tools\OStim VN Studio"
	New-Item -ItemType Directory -Force $appDir | Out-Null
	Copy-Item $StudioExe (Join-Path $appDir "OStimVNStudio.exe")
	Copy-Item (Get-RootFile "LICENSE") (Join-Path $appDir "LICENSE.txt")
	Copy-Item (Get-RootFile "LICENSE-EXCEPTIONS.md") (Join-Path $appDir "LICENSE-EXCEPTIONS.md")
	Copy-Item (Join-Path $vendorCore "THIRD-PARTY-NOTICES.md") (Join-Path $appDir "THIRD-PARTY-NOTICES.txt")
	Copy-Item (Join-Path $root "web/vendor/three/LICENSE") (Join-Path $appDir "LICENSE-three.txt")
	# the crates' own licence texts (they name their authors' addresses: shipped as they are, see step 4)
	$studioLic = Join-Path $appDir "THIRD-PARTY-LICENSES-studio.txt"
	node (Join-Path $root "tools\studio-app-licenses.js") $studioLic
	if ($LASTEXITCODE) { throw "tools\studio-app-licenses.js failed" }
	[IO.File]::WriteAllText((Join-Path $appDir "README.txt"), (& $crlf @"
OStim VN Studio $version

Write and play OStim VN stories without the game. One portable program: no install step, nothing written next to it.
It keeps its own files in %LOCALAPPDATA%\OStimVN Studio (settings, your packs, the 3D previews) and exports mods to
Documents\OStim VN Studio\mods.

Install it like a mod in Mod Organizer 2, then add it as an executable (like BodySlide):
  1. Install this archive in MO2 and tick it (it has no plugin).
  2. In MO2: the executables menu (the gears next to Run) > Edit Executables > + > Add from file, then pick
     mods\<this mod>\Tools\OStim VN Studio\OStimVNStudio.exe. Apply.
  3. Pick "OStimVNStudio" in MO2's Run list and press Run. Run from MO2, it sees your game's Data folder with every
     enabled mod, so the first-run setup only has to scan your scenes (and make the 3D previews).
It also runs on its own (double-click the exe): then it looks for your MO2 instance and reads it.

Needs the Microsoft Edge WebView2 Runtime (part of Windows 10 and 11; the Studio says so if it is missing).
The 3D previews are made from your own game files and stay on your PC: never share them.

Licence: GNU GPL version 3 or later (LICENSE.txt), with CC0 exceptions and an additional permission (LICENSE-EXCEPTIONS.md). Source: https://github.com/JognSkyrim43/ostimvn-studio (app/,
tools/osv-anim/). Third-party licences and notices: THIRD-PARTY-NOTICES.txt, THIRD-PARTY-LICENSES-studio.txt, LICENSE-three.txt.
"@), $utf8)
} else { Write-Warning "no Studio exe ($StudioExe): build it with cargo build --release in app\src-tauri; OStimVN-Studio-$version is left out" }

# 3. the Jenassa example as its own mod (the folder as it is, minus the writers' README and TEST.md, plus a short README.txt)
$jenassa = $null
if ($Jenassa) {
$exampleDir = Join-Path $root "examples\jenassa-showcase"
$examplePack = Get-Content -Raw (Join-Path $exampleDir "OStimVN\scripts\jenassa-showcase\pack.json") | ConvertFrom-Json
if ($examplePack.status -eq "draft") { throw "examples\jenassa-showcase is a draft (pack.json status): it is not finished" }
$jenassa = Join-Path $work "OStimVN-Jenassa-$version"
New-Item -ItemType Directory -Force $jenassa | Out-Null
Get-ChildItem $exampleDir | Where-Object { $_.Name -notin "README.md", "TEST.md" } | ForEach-Object { Copy-Item -Recurse $_.FullName $jenassa }
foreach ($need in "OSVEx_JenassaShowcase.esp", "SEQ\OSVEx_JenassaShowcase.seq", "OStimVN\scripts\jenassa-showcase\pack.json") {
	if (-not (Test-Path (Join-Path $jenassa $need))) { throw "the Jenassa example has no $need" }
}
node (Join-Path $vendorCore "lib\pex-scrub.js") --check (Get-ChildItem (Join-Path $jenassa "Scripts") -Filter *.pex | ForEach-Object FullName)
if ($LASTEXITCODE) { throw "the Jenassa example's .pex files are not scrubbed (core's node tools\pex-scrub.js)" }
[IO.File]::WriteAllText((Join-Path $jenassa "OSVEx_JenassaShowcase-README.txt"), (& $crlf @"
Jenassa: Coin and Company (an example story for OStim VN $version)

A short story with Jenassa, the Dunmer sellsword in the Drunken Huntsman (Whiterun), for a female player.
Requires OStim VN $version or later. Recommended: Open Animations RE for OStim Standalone (without it, base OStim
scenes stand in, and one version of chapter 2 is off).

Install as its own mod and enable OSVEx_JenassaShowcase.esp (a light plugin). The quest "Coin and Company" starts by
itself: talk to Jenassa ("You look like you've seen a few fights."), then come back between 18:00 and 04:00 ("About
those terms."). Chapter 2 plays later, with Jenassa hired as a follower, from the Play button in an OStim scene.

Licence: CC0-1.0 (an OStim VN example; see the OStim VN repository's examples folder for the source).
"@), $utf8)
}

# 4. no personal or machine data in what ships
$vendor = @()
if ($studioLic) { $vendor += @("--vendor", $studioLic) }   # third-party licence texts, as their authors wrote them
$appDirs = if (Test-Path $studioApp) { @("--dir", $studioApp) } else { @() }
$jenassaDirs = if ($jenassa) { @("--dir", $jenassa) } else { @() }
node (Join-Path $root "tools\privacy-check.js") --no-tracked @jenassaDirs @appDirs @vendor
if ($LASTEXITCODE) { throw "privacy check failed on the staged release: nothing packed" }

# 5. archives (entries in a fixed order with the commit's time, so a commit packs the same bytes again)
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$stamp = (cmd /c "git -C `"$root`" log -1 --format=%cI 2>nul")
$time = if ($stamp) { [DateTimeOffset]::Parse($stamp) } else { [DateTimeOffset]::Now }
function New-Zip([string]$dir, [string]$zip) {
	if (Test-Path $zip) { Remove-Item $zip }
	$fs = [IO.File]::Open($zip, [IO.FileMode]::CreateNew)
	$za = New-Object IO.Compression.ZipArchive($fs, [IO.Compression.ZipArchiveMode]::Create)
	try {
		$base = (Resolve-Path $dir).Path.TrimEnd('\') + '\'
		Get-ChildItem -Recurse -File $dir | Sort-Object FullName | ForEach-Object {
			$name = $_.FullName.Substring($base.Length).Replace('\', '/')
			$e = $za.CreateEntry($name, [IO.Compression.CompressionLevel]::Optimal)
			$e.LastWriteTime = $time
			$w = $e.Open(); $r = [IO.File]::OpenRead($_.FullName)
			try { $r.CopyTo($w) } finally { $r.Dispose(); $w.Dispose() }
		}
	} finally { $za.Dispose(); $fs.Dispose() }
}
$sevenZip = (Get-Command 7z.exe -ErrorAction SilentlyContinue).Source
if (-not $sevenZip) { foreach ($c in "$env:ProgramFiles\7-Zip\7z.exe", "${env:ProgramFiles(x86)}\7-Zip\7z.exe") { if (Test-Path $c) { $sevenZip = $c } } }
# only this script's own archives: core's release script packs the player file into the same folder
Get-ChildItem $Out -File | Where-Object { $_.Name -match '^OStimVN-(Studio|Jenassa)-' } | Remove-Item
# a mod archive (its folder's contents at the root): .7z with 7-Zip, else .zip
function New-ModArchive([string]$dir, [string]$name) {
	if ($sevenZip) {
		$archive = Join-Path $Out "$name.7z"
		Push-Location $dir
		try { & $sevenZip a -t7z -mx=9 -bd $archive * | Out-Null; if ($LASTEXITCODE) { throw "7-Zip failed" } } finally { Pop-Location }
	} else {
		$archive = Join-Path $Out "$name.zip"
		New-Zip $dir $archive
	}
}
if (-not $sevenZip) { Write-Warning "7-Zip is not installed: the mod files are .zip for now; plan.md wants .7z" }
if ($jenassa) { New-ModArchive $jenassa "OStimVN-Jenassa-$version" }
if (Test-Path $studioApp) { New-ModArchive $studioApp "OStimVN-Studio-$version" }

$sums = Get-ChildItem $Out -File | Where-Object { $_.Name -like "OStimVN-*" } | Sort-Object Name | ForEach-Object {
	"{0}  {1}" -f (Get-FileHash -Algorithm SHA256 $_.FullName).Hash.ToLower(), $_.Name
}
[IO.File]::WriteAllLines((Join-Path $Out "SHA256SUMS.txt"), [string[]]$sums)
Get-ChildItem $Out -File | Where-Object { $_.Name -like "OStimVN-*" -or $_.Name -eq "SHA256SUMS.txt" } | ForEach-Object { Write-Host ("{0,-36} {1,12:N0} bytes" -f $_.Name, $_.Length) }
Write-Host "STUDIO RELEASE $version -> $Out"
