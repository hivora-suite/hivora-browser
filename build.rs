use std::fmt::Write;
use std::path::Path;

/// PDF.js entier dans le programme : une fonction qui rend un fichier par son chemin.
fn mettre_pdfjs() {
    fn suivre(dossier: &Path, racine: &Path, code: &mut String) {
        let mut entrees: Vec<_> = std::fs::read_dir(dossier).unwrap().flatten().collect();
        entrees.sort_by_key(std::fs::DirEntry::path);
        for e in entrees.iter().map(std::fs::DirEntry::path) {
            if e.is_dir() {
                suivre(&e, racine, code);
            } else {
                let nom = e.strip_prefix(racine).unwrap().to_str().unwrap();
                let nom = nom.replace('\\', "/");
                writeln!(code, "{nom:?} => include_bytes!({e:?}),").unwrap();
            }
        }
    }
    println!("cargo:rerun-if-changed=assets/pdfjs");
    let racine = Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap()).join("assets/pdfjs");
    let mut code =
        "fn fichier(chemin: &str) -> Option<&'static [u8]> { Some(match chemin {\n".into();
    suivre(&racine, &racine, &mut code);
    code.push_str("_ => return None }) }");
    let sortie = Path::new(&std::env::var("OUT_DIR").unwrap()).join("pdfjs.rs");
    std::fs::write(sortie, code).unwrap();
}

fn main() {
    mettre_pdfjs();
    println!("cargo:rerun-if-changed=assets/hivora.ico");
    #[cfg(windows)]
    winresource::WindowsResource::new()
        .set_icon("assets/hivora.ico")
        .set("ProductName", "Hivora Browser")
        .set("FileDescription", "Hivora Browser")
        .set("CompanyName", "Hivora")
        .compile()
        .expect("l'icône doit pouvoir être ajoutée au programme (SDK Windows)");
}
