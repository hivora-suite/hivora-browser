# Hivora Browser

Le navigateur de la suite [Hivora](https://github.com/hivora-suite) : sans pubs ni traqueurs, avec des espaces séparés et un éditeur de PDF. Vos données restent sur votre PC. En français et en anglais, pour Windows 10 et 11.

## Installer

Téléchargez `Hivora-Browser-…-Setup.exe` dans les [releases](https://github.com/hivora-suite/hivora-browser/releases) et ouvrez-le. Il s'installe pour vous seulement, sans droits d'administrateur. Ouvrir une version plus récente met à jour ; vos données restent.

Pour l'enlever : *Paramètres › Applications* de Windows. Vos données ne sont effacées que si vous le demandez.

Sans fenêtre : `Hivora-Browser-…-Setup.exe /S`.

## Fabriquer

Il faut [Rust](https://rustup.rs) et les outils C++ de Visual Studio.

```powershell
cargo run                                  # l'essayer
cargo test
node essais/installation.mjs <hivora-browser.exe de débogage>
.\outils\release.ps1 -Sortie C:\sortie     # l'installateur et sa somme de contrôle
```

Une étiquette `vX.Y.Z` prépare la release en brouillon sur GitHub, avec les notes de `docs/notes/vX.Y.Z.md`.

## En savoir plus

[Architecture](docs/ARCHITECTURE.md) · [Design](docs/DESIGN.md) · [Feuille de route](docs/ROADMAP.md) · Licence : [AGPL-3.0](LICENSE) · Licences des composants : [ui/licences.txt](ui/licences.txt)
