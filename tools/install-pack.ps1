# Install a story pack into the MO2 instance as a new "(Claude)" mod folder: tools/install-pack.js does the work (see
# its header). MO2 and the game must be closed. Paths come from local.config.json (mo2, profile, gameRoot, backups,
# changelog).
#   powershell -ExecutionPolicy Bypass -File tools\install-pack.ps1 -Pack riverwood-comfort -Replaces "Riverwood Comfort (Claude)" -DryRun
param(
	[Parameter(Mandatory = $true)][string]$Pack,
	[string]$ModName = "",
	[string]$Replaces = "",
	[switch]$RemoveReplaced,
	[string]$Separator = "",
	[string]$Why = "",
	[switch]$DryRun,
	[switch]$Json
)
$a = @((Join-Path $PSScriptRoot "install-pack.js"), "--pack", $Pack)
if ($ModName) { $a += @("--mod-name", $ModName) }
if ($Replaces) { $a += @("--replaces", $Replaces) }
if ($RemoveReplaced) { $a += "--remove-replaced" }
if ($Separator) { $a += @("--separator", $Separator) }
if ($Why) { $a += @("--why", $Why) }
if ($DryRun) { $a += "--dry-run" }
if ($Json) { $a += "--json" }
& node @a
exit $LASTEXITCODE
