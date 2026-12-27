fn main() {
    println!("cargo:rerun-if-changed=assets/hivora.ico");
    #[cfg(windows)]
    winresource::WindowsResource::new()
        .set_icon("assets/hivora.ico")
        .set("ProductName", "Hivora Browser")
        .set("FileDescription", "Hivora Browser")
        .compile()
        .expect("l'icône doit pouvoir être ajoutée au programme (SDK Windows)");
}
