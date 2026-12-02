$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
$source = Join-Path $PSScriptRoot 'Launcher.cs'
$output = Join-Path $PSScriptRoot 'PC Runner.exe'
& $compiler /nologo /target:exe /platform:anycpu /optimize+ "/out:$output" $source
if ($LASTEXITCODE -ne 0) { throw "C# compilation failed ($LASTEXITCODE)." }
Write-Output $output
