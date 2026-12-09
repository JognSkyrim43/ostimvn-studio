# Every test suite of OStim VN Studio with one summary (tools/run-tests.js; CI and people call the same list).
# usage: powershell -ExecutionPolicy Bypass -File tools\run-tests.ps1 [-Cargo] [-Only a,b] [-Skip a,b] [-List]
param(
	[switch]$Cargo,
	[string[]]$Only = @(),
	[string[]]$Skip = @(),
	[switch]$List
)
$a = @((Join-Path $PSScriptRoot "run-tests.js"))
if ($Cargo) { $a += "--cargo" }
if ($Only) { $a += "--only", ($Only -join ",") }
if ($Skip) { $a += "--skip", ($Skip -join ",") }
if ($List) { $a += "--list" }
& node @a
exit $LASTEXITCODE
