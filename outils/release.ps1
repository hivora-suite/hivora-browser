# Fabrique l'installateur Windows et sa somme de contrôle : outils\release.ps1 -Sortie <dossier>
param([Parameter(Mandatory)][string]$Sortie)
$ErrorActionPreference = "Stop"
$projet = Split-Path $PSScriptRoot
$cible = "x86_64-pc-windows-msvc"
$cargo = if ($env:CARGO_HOME) { $env:CARGO_HOME } else { "$HOME\.cargo" }
# crt-static : sinon il faudrait le « Visual C++ Redistributable », absent d'un Windows neuf.
# Les autres : aucun chemin de ce PC dans le programme.
$env:CARGO_ENCODED_RUSTFLAGS = @("-Ctarget-feature=+crt-static", "--remap-path-prefix=$cargo=cargo", "--remap-path-prefix=$projet=hivora", "-Clink-arg=/PDBALTPATH:%_PDB%") -join [char]0x1f
Push-Location $projet
try {
    cargo build --release --locked --target $cible
    if ($LASTEXITCODE) { throw "la compilation a échoué" }
    $infos = cargo metadata --no-deps --format-version 1 | ConvertFrom-Json
} finally { Pop-Location; Remove-Item Env:CARGO_ENCODED_RUSTFLAGS }
New-Item -ItemType Directory -Force $Sortie | Out-Null
$nom = "Hivora-Browser-$($infos.packages[0].version)-Setup.exe"
$setup = Join-Path (Resolve-Path $Sortie) $nom
Copy-Item "$($infos.target_directory)\$cible\release\hivora-browser.exe" $setup -Force
$somme = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLower()
[IO.File]::WriteAllText("$setup.sha256", "$somme  $nom`n")
"$setup`n$somme"
