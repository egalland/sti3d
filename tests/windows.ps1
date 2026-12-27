# Tests hors ligne sur des copies jetables. N'installe aucun assistant.
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
$before = $env:STRATE_TEST_DIR
try {
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    $opt = @('/nologo','/target:exe','/optimize+','/codepage:65001','/r:System.IO.Compression.dll','/r:System.Web.Extensions.dll','/r:System.Windows.Forms.dll')
    $run = [Guid]::NewGuid().ToString('N')
    $root = New-Item -ItemType Directory -Force -Path 'tests\tmp'
    $env:STRATE_TEST_DIR = Join-Path $root.FullName "essai-clic-$run"
    & $compiler @opt /main:Verifications /out:tests\tmp\Verifications.exe windows\Paquet.cs windows\Assistant.cs tests\Verifications.cs
    if ($LASTEXITCODE) {throw 'Compilation des contrôles impossible.'}
    & '.\tests\tmp\Verifications.exe' (Join-Path $root.FullName "essai-maj-$run")
    if ($LASTEXITCODE) {throw 'Échec des contrôles de mise à jour.'}
    & $compiler @opt /main:EssaiClic /out:tests\tmp\EssaiClic.exe windows\Paquet.cs windows\Assistant.cs tests\EssaiClic.cs
    if ($LASTEXITCODE) {throw 'Compilation de la simulation impossible.'}
    node --test tests/extension.test.cjs
    if ($LASTEXITCODE) {throw 'Échec de la simulation côté navigateur.'}
} finally {
    $env:STRATE_TEST_DIR = $before
    Pop-Location
}
