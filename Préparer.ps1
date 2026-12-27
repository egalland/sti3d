# Génère les outils d'une instance. N'installe rien dans le navigateur.
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    if (-not $env:STRATE_ORIGIN -or $env:STRATE_ORIGIN -match '\.invalid$') {
        throw 'Définir STRATE_ORIGIN avec son propre domaine HTTPS avant de signer.'
    }
    node scripts/instance.mjs
    if ($LASTEXITCODE) {throw 'Configuration incomplète.'}
    Get-ChildItem -LiteralPath local\extension -Filter '*.js' -File | ForEach-Object {
        node --check $_.FullName
        if ($LASTEXITCODE) {throw "Erreur JavaScript dans $($_.Name)"}
    }
    & '.\tests\windows.ps1'
    if ($LASTEXITCODE) {throw 'Échec des tests Windows.'}

    $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    $opt = @('/nologo','/target:exe','/optimize+','/codepage:65001','/r:System.IO.Compression.dll','/r:System.Web.Extensions.dll')
    Set-Location -LiteralPath local
    & $compiler @opt /out:windows\Publication.exe windows\Paquet.cs windows\Publication.cs
    if ($LASTEXITCODE) {throw 'Échec de compilation du signataire.'}
    & '.\windows\Publication.exe'
    if ($LASTEXITCODE) {throw 'Publication annulée.'}
    & $compiler @opt /r:System.Windows.Forms.dll /resource:windows\verification.xml,verification.xml /out:windows\StrateMaj.exe windows\Paquet.cs windows\Assistant.cs
    if ($LASTEXITCODE) {throw "Échec de compilation de l’assistant."}
    & '.\windows\StrateMaj.exe' --verify
    if ($LASTEXITCODE) {throw 'Échec de la vérification.'}
    Get-FileHash -LiteralPath 'release\strate-makerworld.zip' | Select-Object Path,Hash
} finally {
    Pop-Location
}
