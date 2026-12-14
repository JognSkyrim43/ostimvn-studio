# Smoke test of the portable Studio exe on Windows (CI, or by hand on any Windows PC). Uses fake game folders made
# here, never real game files.
#   1. The exe alone in an empty folder starts with no install step: its server answers, the WebView2 window starts
#      with its profile in the app's own folder (%LOCALAPPDATA%\OStimVN Studio\webview), nothing is written next to
#      the exe. A screenshot goes to -Shot when given.
#   2. Placed in a fake game's Data\Tools\OStim VN Studio\ (where MO2's VFS shows it), it reads that Data folder: the
#      scenes and actor types there, with no setup.
#   3. A fake global MO2 instance in %LOCALAPPDATA%\ModOrganizer is found (the fallback outside MO2).
#   4. Writes from another origin are refused.
# usage: powershell -ExecutionPolicy Bypass -File tools\studio-app-smoke.ps1 -Exe <OStimVNStudio.exe> [-Shot out.png] [-NoWindow]
param(
	[Parameter(Mandatory = $true)][string]$Exe,
	[string]$Shot = "",
	[switch]$NoWindow
)
$ErrorActionPreference = "Stop"
$Exe = (Resolve-Path $Exe).Path
$tmp = if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { [IO.Path]::GetTempPath() }
$work = Join-Path $tmp "osv-studio-smoke"
if (Test-Path $work) { Remove-Item -Recurse -Force $work }
New-Item -ItemType Directory -Force $work | Out-Null
$fails = 0
function Check([bool]$ok, [string]$what) {
	if ($ok) { Write-Host "PASS $what" } else { Write-Host "FAIL $what"; $script:fails++ }
}
function Get-Json([string]$url, [int]$timeout = 10) {
	(Invoke-WebRequest -UseBasicParsing -TimeoutSec $timeout $url).Content | ConvertFrom-Json
}
function Wait-Server([string]$url, [int]$seconds = 60) {
	$end = (Get-Date).AddSeconds($seconds)
	while ((Get-Date) -lt $end) {
		try { return Get-Json $url } catch { Start-Sleep -Milliseconds 500 }
	}
	throw "no answer from $url in $seconds s"
}
function Write-Text([string]$path, [string]$text) {
	New-Item -ItemType Directory -Force (Split-Path $path) | Out-Null
	[IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $false))
}
$scene = '{"name": "Smoke", "length": 1.0, "actors": [{"intendedSex": "male"}, {"intendedSex": "female"}], "speeds": [{"animation": "smoke"}], "navigations": []}'

# 1. portable, with the window
if (-not $NoWindow) {
	$plain = Join-Path $work "plain"
	New-Item -ItemType Directory -Force $plain | Out-Null
	Copy-Item $Exe $plain
	$p = Start-Process -PassThru -FilePath (Join-Path $plain (Split-Path $Exe -Leaf)) -WorkingDirectory $plain
	try {
		$info = Wait-Server "http://127.0.0.1:8777/api/app/info"
		Check ($info.app -eq $true -and $info.dev -eq $false) "the portable exe serves its API on 127.0.0.1:8777 (portable mode)"
		$state = Join-Path $env:LOCALAPPDATA "OStimVN Studio"
		Check ($info.state -eq $state) "the app's folder is %LOCALAPPDATA%\OStimVN Studio"
		Check (Test-Path (Join-Path $state "bundled")) "the embedded files were unpacked into the app's folder"
		$studio = Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:8777/dev/studio/"
		Check ($studio.Content -match "OStim VN Studio") "the Studio page is served"
		$wv = $null
		$end = (Get-Date).AddSeconds(45)
		while (-not $wv -and (Get-Date) -lt $end) {
			$wv = Get-CimInstance Win32_Process -Filter "Name = 'msedgewebview2.exe'" | Where-Object { $_.CommandLine -like "*OStimVN Studio\webview*" }
			if (-not $wv) { Start-Sleep -Milliseconds 500 }
		}
		Check ([bool]$wv) "the window's WebView2 runs with its profile in the app's folder"
		Check (Test-Path (Join-Path $state "webview")) "the WebView2 profile folder exists in the app's folder"
		Check (-not $p.HasExited) "the app is still running"
		if ($Shot) {
			Start-Sleep -Seconds 4
			Add-Type -AssemblyName System.Windows.Forms, System.Drawing
			$b = [Windows.Forms.Screen]::PrimaryScreen.Bounds
			$bmp = New-Object Drawing.Bitmap $b.Width, $b.Height
			$g = [Drawing.Graphics]::FromImage($bmp)
			$g.CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size)
			$bmp.Save($Shot, [Drawing.Imaging.ImageFormat]::Png)
			$g.Dispose(); $bmp.Dispose()
			Write-Host "screenshot: $Shot"
		}
	} finally {
		if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force }
		Start-Sleep -Seconds 2
	}
	$left = @(Get-ChildItem -Force $plain | Where-Object { $_.Name -ne (Split-Path $Exe -Leaf) })
	Check ($left.Count -eq 0) "nothing was written next to the exe ($($left.Name -join ', '))"
}

# 2. inside a fake game's Data folder, as MO2's VFS shows it
$data = Join-Path $work "Game\Data"
Write-Text (Join-Path $data "Skyrim.esm") ""
Write-Text (Join-Path $data "SKSE\Plugins\OStim\scenes\SmokeSceneMF.json") $scene
Write-Text (Join-Path $data "SKSE\Plugins\OStim\actor properties\wolf.json") '{"type": "Wolf"}'
$tools = Join-Path $data "Tools\OStim VN Studio"
New-Item -ItemType Directory -Force $tools | Out-Null
Copy-Item $Exe $tools
# 3. a fake global MO2 instance
$inst = Join-Path $env:LOCALAPPDATA "ModOrganizer\OSV Smoke Instance"
Write-Text (Join-Path $inst "ModOrganizer.ini") "[General]`r`ngameName=Skyrim Special Edition`r`nselected_profile=@ByteArray(Default)`r`n"
Write-Text (Join-Path $inst "profiles\Default\modlist.txt") "+Smoke Pack`r`n"
Write-Text (Join-Path $inst "mods\Smoke Pack\SKSE\Plugins\OStim\scenes\SmokeMo2MF.json") $scene
$state2 = Join-Path $work "state"
$p = Start-Process -PassThru -FilePath (Join-Path $tools (Split-Path $Exe -Leaf)) -WorkingDirectory $tools -ArgumentList @("--serve", "--port", "8778", "--state", "`"$state2`"")
try {
	$info = Wait-Server "http://127.0.0.1:8778/api/app/info"
	Check ($info.data -like "*\osv-studio-smoke\Game\Data") "in Data\Tools it reads that Data folder ($($info.data))"
	Check ($info.setupDone -eq $false -and $info.source.kind -eq "data") "the source is that Data folder without any setup"
	Check ($info.modsPath -eq (Join-Path $state2 "mods")) "--state keeps exports with app state"
	$scenes = Get-Json "http://127.0.0.1:8778/api/scenes"
	Check (@($scenes | Where-Object { $_.id -eq "SmokeSceneMF" }).Count -eq 1) "/api/scenes lists the Data folder's scene"
	$types = Get-Json "http://127.0.0.1:8778/api/actor-types"
	Check (@($types) -contains "Wolf") "/api/actor-types lists the Data folder's actor type"
	# the first detect of a cold start reads this PC's real MO2 instances too: about 10 s with several
	$det = Get-Json "http://127.0.0.1:8778/api/app/detect" 30
	$found = @($det.instances | Where-Object { $_.name -eq "OSV Smoke Instance" })
	Check ($found.Count -eq 1 -and $found[0].selectedProfile -eq "Default" -and
		$found[0].profileReadiness.Default.scenes -eq $true -and $found[0].profileReadiness.Default.ostimVn -eq $false) "the fake global MO2 instance reports readiness for its Default profile"
	try {
		Invoke-WebRequest -UseBasicParsing -Method Post -ContentType "application/json" -Headers @{ Origin = "https://evil.example" } -Body '{"dir":"x"}' "http://127.0.0.1:8778/api/studio/new" | Out-Null
		Check $false "a write from another origin is refused"
	} catch { Check ($_.Exception.Response.StatusCode.value__ -eq 403) "a write from another origin is refused" }
	$r = Invoke-WebRequest -UseBasicParsing -Method Post -ContentType "application/json" -Body '{"name":"Smoke Mod","path":"Scripts/a.pex","base64":"AAEC"}' "http://127.0.0.1:8778/api/studio/mod-file"
	Check ($r.StatusCode -eq 200) "mod-file writes into the exported mod folder"
} finally {
	if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force }
	Remove-Item -Recurse -Force $inst -ErrorAction SilentlyContinue
}
$left = @(Get-ChildItem -Force $tools | Where-Object { $_.Name -ne (Split-Path $Exe -Leaf) })
Check ($left.Count -eq 0) "nothing was written into Data\Tools next to the exe"
if ($fails) { throw "$fails smoke check(s) failed" }
Write-Host "SMOKE OK"
