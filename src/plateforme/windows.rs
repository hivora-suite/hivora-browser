//! Windows : WebView2.

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::io;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::{Duration, Instant};

use tao::event_loop::EventLoopWindowTarget;
use tao::platform::windows::{IconExtWindows, WindowBuilderExtWindows, WindowExtWindows};
use tao::window::{Icon, Window, WindowBuilder};
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{
    AcceleratorKeyPressedEventHandler, AddScriptToExecuteOnDocumentCreatedCompletedHandler,
    BasicAuthenticationRequestedEventHandler, BrowserExtensionEnableCompletedHandler,
    BrowserExtensionRemoveCompletedHandler, BytesReceivedChangedEventHandler,
    CallDevToolsProtocolMethodCompletedHandler, ClearBrowsingDataCompletedHandler,
    ContainsFullScreenElementChangedEventHandler, ContentLoadingEventHandler,
    DOMContentLoadedEventHandler, DevToolsProtocolEventReceivedEventHandler,
    DownloadStartingEventHandler, ExecuteScriptCompletedHandler, FaviconChangedEventHandler,
    FocusChangedEventHandler, FrameCreatedEventHandler, GetCookiesCompletedHandler,
    GetFaviconCompletedHandler, GetNonDefaultPermissionSettingsCompletedHandler,
    HistoryChangedEventHandler, IsDocumentPlayingAudioChangedEventHandler,
    NavigationCompletedEventHandler, NavigationStartingEventHandler,
    NewWindowRequestedEventHandler, PermissionRequestedEventHandler, ProcessFailedEventHandler,
    ProfileAddBrowserExtensionCompletedHandler, ProfileGetBrowserExtensionsCompletedHandler,
    SetPermissionStateCompletedHandler, SourceChangedEventHandler, StateChangedEventHandler,
    TrySuspendCompletedHandler, WebResourceRequestedEventHandler, WindowCloseRequestedEventHandler,
    take_pwstr,
};
use windows::Win32::Foundation::{
    ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND, HLOCAL, HWND, LPARAM, LRESULT, LocalFree, RECT,
    WIN32_ERROR, WPARAM,
};
use windows::Win32::Globalization::GetUserDefaultUILanguage;
use windows::Win32::Graphics::Dwm::{
    DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND, DwmFlush, DwmSetWindowAttribute,
};
use windows::Win32::Networking::WinHttp::*;
use windows::Win32::Security::Cryptography::UI::CryptUIDlgViewContext;
use windows::Win32::Security::Cryptography::{
    BCRYPT_KEY_HANDLE, BCRYPT_PAD_PKCS1, BCRYPT_PKCS1_PADDING_INFO, BCRYPT_SHA256_ALG_HANDLE,
    BCRYPT_SHA256_ALGORITHM, BCRYPT_USE_SYSTEM_PREFERRED_RNG, BCryptDestroyKey, BCryptGenRandom,
    BCryptHash, BCryptVerifySignature, CERT_PUBLIC_KEY_INFO, CERT_STORE_CERTIFICATE_CONTEXT,
    CRYPT_IMPORT_PUBLIC_KEY_FLAGS, CRYPT_INTEGER_BLOB, CRYPT_STRING_BASE64,
    CRYPTPROTECT_UI_FORBIDDEN, CertCreateCertificateContext, CertFreeCertificateContext,
    CryptDecodeObjectEx, CryptImportPublicKeyInfoEx2, CryptProtectData, CryptStringToBinaryA,
    CryptUnprotectData, X509_ASN_ENCODING, X509_PUBLIC_KEY_INFO,
};
use windows::Win32::System::Com::{
    CLSCTX_ALL, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
    CoUninitialize, IPersistFile, IStream,
};
use windows::Win32::System::Registry::{
    HKEY_CURRENT_USER, REG_DWORD, REG_SZ, REG_VALUE_TYPE, RRF_RT_REG_SZ, RegDeleteKeyValueW,
    RegDeleteTreeW, RegGetValueW, RegSetKeyValueW,
};
use windows::Win32::System::SystemInformation::GetLocalTime;
use windows::Win32::UI::HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetActiveWindow, GetFocus, GetKeyState, VK_CONTROL, VK_MENU, VK_SHIFT,
};
use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
use windows::Win32::UI::Shell::{
    DefSubclassProc, FILEOPENDIALOGOPTIONS, FOLDERID_Desktop, FOLDERID_Programs,
    FOLDERID_UserProgramFiles, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS,
    FileOpenDialog, IFileOpenDialog, IShellLinkW, KF_FLAG_CREATE, SHCNE_ASSOCCHANGED, SHCNF_IDLIST,
    SHChangeNotify, SHGetKnownFolderPath, SIGDN_FILESYSPATH, SetWindowSubclass, ShellExecuteW,
    ShellLink,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GWL_STYLE, GetWindowLongW, HWND_BOTTOM, HWND_TOP, IDYES, IsZoomed, MB_ICONINFORMATION,
    MB_YESNO, MessageBoxW, NCCALCSIZE_PARAMS, SM_CXPADDEDBORDER, SM_CYSIZEFRAME,
    SPI_GETCLIENTAREAANIMATION, SW_HIDE, SW_SHOWNOACTIVATE, SW_SHOWNORMAL, SWP_FRAMECHANGED,
    SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SetWindowPos, ShowWindow,
    SystemParametersInfoW, WM_NCCALCSIZE, WS_THICKFRAME,
};
use windows::core::{BOOL, HSTRING, Interface, PCWSTR, PWSTR, Result, w};
use wry::{
    NewWindowFeatures, WebView, WebViewBuilder, WebViewBuilderExtWindows, WebViewExtWindows,
};

use super::{Connexion, Fin, Signal, SurRaccourci};
use crate::Evenement;
use crate::adresse;
use crate::blocage::{Bloqueur, Page};
use crate::commandes::{Raccourci, Volet};
use crate::comptes::Service;
use crate::droits::{Droit, Droits};
use crate::espaces::PERSONNEL;
use crate::extensions::{Pose, Voulu};
use crate::fichiers;
use crate::listes::Reponse;
use crate::reglages::Theme;
use crate::telechargements::{Etat, Suivi};
use crate::veille::{Delais, Figee};

/// Page de l'interface, servie par nous sous le protocole `hivora`.
pub const INTERFACE: &str = "http://hivora.localhost/";
const PROFIL_INTERFACE: &str = "interface";
pub const PANNEAU: &str = "http://hivora.localhost/panneau";

pub fn dossier_donnees() -> PathBuf {
    // Les essais ont leur propre dossier.
    if cfg!(debug_assertions)
        && let Some(dossier) = std::env::var_os("HIVORA_DONNEES")
    {
        return dossier.into();
    }
    std::env::var_os("LOCALAPPDATA")
        .map_or_else(std::env::temp_dir, PathBuf::from)
        .join("Hivora Browser")
}

/// Chiffré par Windows pour cette personne sur ce PC (DPAPI), comme le moteur chiffre ses cookies.
pub fn chiffrer(octets: &[u8]) -> io::Result<Vec<u8>> {
    let entree = blob(octets)?;
    let mut sortie = CRYPT_INTEGER_BLOB::default();
    // SAFETY: Windows lit `octets` pendant l'appel, puis remplit `sortie`, que `prendre` libère.
    unsafe {
        CryptProtectData(
            &entree,
            None,
            None,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut sortie,
        )?;
        Ok(prendre(sortie))
    }
}

pub fn dechiffrer(octets: &[u8]) -> io::Result<Vec<u8>> {
    let entree = blob(octets)?;
    let mut sortie = CRYPT_INTEGER_BLOB::default();
    // SAFETY: comme `chiffrer`.
    unsafe {
        CryptUnprotectData(
            &entree,
            None,
            None,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut sortie,
        )?;
        Ok(prendre(sortie))
    }
}

fn blob(octets: &[u8]) -> io::Result<CRYPT_INTEGER_BLOB> {
    Ok(CRYPT_INTEGER_BLOB {
        cbData: u32::try_from(octets.len()).map_err(io::Error::other)?,
        pbData: octets.as_ptr().cast_mut(),
    })
}

/// SAFETY: `b` vient de Windows, et n'est libéré qu'ici.
unsafe fn prendre(b: CRYPT_INTEGER_BLOB) -> Vec<u8> {
    if b.pbData.is_null() {
        return Vec::new();
    }
    // SAFETY: Windows a écrit `cbData` octets à cette adresse.
    unsafe {
        let octets = std::slice::from_raw_parts(b.pbData, b.cbData as usize).to_vec();
        _ = LocalFree(Some(HLOCAL(b.pbData.cast())));
        octets
    }
}

/// Un autre programme ne peut pas régler le moteur par l'environnement, ni l'ouvrir au débogage.
pub fn fermer_l_environnement() {
    if cfg!(debug_assertions) {
        return; // les essais pilotent le moteur ainsi
    }
    for (nom, _) in std::env::vars_os() {
        if nom
            .to_string_lossy()
            .to_uppercase()
            .starts_with("WEBVIEW2_")
        {
            // SAFETY: appelé au tout début, avant tout autre fil.
            unsafe { std::env::remove_var(nom) }
        }
    }
}

/// Les navigateurs dont on sait lire les favoris, et où sont leurs profils.
pub fn navigateurs() -> Vec<(&'static str, PathBuf)> {
    // Les essais ne lisent jamais les vrais.
    let faux = std::env::var_os("HIVORA_IMPORT").filter(|_| cfg!(debug_assertions));
    [
        (
            "Brave",
            "LOCALAPPDATA",
            r"BraveSoftware\Brave-Browser\User Data",
        ),
        ("Chrome", "LOCALAPPDATA", r"Google\Chrome\User Data"),
        ("Edge", "LOCALAPPDATA", r"Microsoft\Edge\User Data"),
        ("Vivaldi", "LOCALAPPDATA", r"Vivaldi\User Data"),
        ("Chromium", "LOCALAPPDATA", r"Chromium\User Data"),
        ("Opera", "APPDATA", r"Opera Software"),
    ]
    .into_iter()
    .filter_map(|(nom, racine, dossier)| {
        let racine = faux.clone().or_else(|| std::env::var_os(racine))?;
        Some((nom, PathBuf::from(racine).join(dossier)))
    })
    .collect()
}

/// Réglages communs à toutes les vues : elles partagent le même moteur, qui les veut identiques.
/// Sans cette ligne, `wry` coupe SmartScreen.
/// Un processus par site et non par onglet ; deux sites différents restent séparés.
pub fn regler(vue: WebViewBuilder<'_>) -> WebViewBuilder<'_> {
    vue.with_browser_extensions_enabled(true)
        .with_additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI --process-per-site")
}

/// L'icône du programme, ajoutée par `build.rs`.
pub fn habiller(fenetre: WindowBuilder) -> WindowBuilder {
    let icone = Icon::from_resource(1, None).ok();
    fenetre
        .with_window_icon(icone.clone())
        .with_taskbar_icon(icone)
}

/// Celle où l'on travaille, parmi les nôtres.
pub fn est_active(fenetre: &Window) -> bool {
    // SAFETY: simple lecture.
    unsafe { GetActiveWindow() == poignee(fenetre) }
}

/// Pour un autre fil.
pub fn numero(fenetre: &Window) -> isize {
    fenetre.hwnd()
}

fn poignee(fenetre: &Window) -> HWND {
    HWND(fenetre.hwnd() as _)
}

/// Retire la barre de titre et garde le reste du cadre de Windows : ombre, coins, bords à étirer,
/// ancrage sur les côtés de l'écran.
pub fn retirer_titre(fenetre: &Window) -> Result<()> {
    let fenetre = poignee(fenetre);
    // SAFETY: la fenêtre est vivante et appartient à ce fil ; `sans_titre` ne garde aucun pointeur.
    unsafe {
        SetWindowSubclass(fenetre, Some(sans_titre), 1, 0).ok()?;
        let seulement_le_cadre =
            SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE;
        SetWindowPos(fenetre, None, 0, 0, 0, 0, seulement_le_cadre)
    }
}

unsafe extern "system" fn sans_titre(
    f: HWND,
    message: u32,
    w: WPARAM,
    l: LPARAM,
    _: usize,
    _: usize,
) -> LRESULT {
    // SAFETY: appelée par Windows ; pour ce message avec `w` non nul, `l` désigne un `NCCALCSIZE_PARAMS`.
    unsafe {
        if message != WM_NCCALCSIZE || w.0 == 0 {
            return DefSubclassProc(f, message, w, l);
        }
        let zone = l.0 as *mut NCCALCSIZE_PARAMS;
        let haut = (*zone).rgrc[0].top;
        let reponse = DefSubclassProc(f, message, w, l);
        // Agrandie, la fenêtre dépasse de l'écran de l'épaisseur de son cadre.
        let cadre = GetWindowLongW(f, GWL_STYLE) as u32 & WS_THICKFRAME.0 != 0;
        let depasse = if cadre && IsZoomed(f).as_bool() {
            let ppp = GetDpiForWindow(f);
            GetSystemMetricsForDpi(SM_CYSIZEFRAME, ppp)
                + GetSystemMetricsForDpi(SM_CXPADDEDBORDER, ppp)
        } else {
            0
        };
        (*zone).rgrc[0].top = haut + depasse;
        reponse
    }
}

/// La fenêtre des panneaux : au-dessus de la nôtre et des sites, sans cadre, transparente autour.
pub fn fenetre_flottante(
    boucle: &EventLoopWindowTarget<Evenement>,
    dessous: &Window,
) -> std::result::Result<Window, tao::error::OsError> {
    WindowBuilder::new()
        .with_title("Hivora")
        .with_owner_window(dessous.hwnd())
        .with_decorations(false)
        .with_undecorated_shadow(false)
        .with_transparent(true)
        .with_resizable(false)
        .with_visible(false)
        .with_focused(false)
        .build(boucle)
}

/// Au-dessus de la fenêtre, qui garde le clavier. À refermer par `cacher_fenetre` : tao ne la sait pas montrée.
pub fn montrer_sans_clavier(fenetre: &Window) {
    // SAFETY: la fenêtre est vivante et appartient à ce fil.
    _ = unsafe { ShowWindow(HWND(fenetre.hwnd() as _), SW_SHOWNOACTIVATE) };
}

pub fn cacher_fenetre(fenetre: &Window) {
    // SAFETY: la fenêtre est vivante et appartient à ce fil.
    _ = unsafe { ShowWindow(HWND(fenetre.hwnd() as _), SW_HIDE) };
}

/// La vue ouverte par l'interface avec `open` : même moteur et même processus, elle peut la remplir.
pub fn vue_liee(ouvrante: &NewWindowFeatures) -> WebViewBuilder<'static> {
    WebViewBuilder::new()
        .with_environment(ouvrante.opener.environment.clone())
        .with_incognito(fichiers::prive())
        .with_profile_name(PROFIL_INTERFACE)
}

/// Une extension agit sur toutes les pages de son profil : l'interface a le sien, où il n'y en a aucune.
pub fn dans_son_profil(interface: WebViewBuilder<'_>) -> WebViewBuilder<'_> {
    interface
        .with_incognito(fichiers::prive())
        .with_profile_name(PROFIL_INTERFACE)
}

/// La fenêtre d'une extension, sous son bouton.
pub fn fenetre_extension(
    boucle: &EventLoopWindowTarget<Evenement>,
    dessous: &Window,
) -> std::result::Result<Window, tao::error::OsError> {
    let fenetre = WindowBuilder::new()
        .with_title("Hivora")
        .with_owner_window(dessous.hwnd())
        .with_decorations(false)
        .with_resizable(false)
        .with_visible(false)
        .with_focused(false)
        .build(boucle)?;
    let coins = DWMWCP_ROUND;
    // SAFETY: `coins` a la taille annoncée. Windows 10 refuse : les coins restent droits.
    _ = unsafe {
        DwmSetWindowAttribute(
            poignee(&fenetre),
            DWMWA_WINDOW_CORNER_PREFERENCE,
            (&raw const coins).cast(),
            size_of_val(&coins) as u32,
        )
    };
    Ok(fenetre)
}

/// Appelle `fermer` quand la page le demande, ou (vrai) quand elle perd le clavier.
pub fn brancher_fermeture(vue: &WebView, fermer: impl Fn(bool) + Clone + 'static) -> Result<()> {
    let ailleurs = fermer.clone();
    // SAFETY: la vue est vivante et appartient à ce fil.
    unsafe {
        vue.controller().add_LostFocus(
            &FocusChangedEventHandler::create(Box::new(move |_, _| {
                ailleurs(true);
                Ok(())
            })),
            &mut Default::default(),
        )?;
        vue.webview().add_WindowCloseRequested(
            &WindowCloseRequestedEventHandler::create(Box::new(move |_, _| {
                fermer(false);
                Ok(())
            })),
            &mut Default::default(),
        )
    }
}

fn attendu(e: webview2_com::Error) -> windows::core::Error {
    windows::core::Error::new(windows::Win32::Foundation::E_FAIL, format!("{e:?}"))
}

/// Met les extensions du profil de cette vue comme il faut, et attend que ce soit fait.
pub fn poser_extensions(vue: &WebView, poses: Vec<Pose>) -> Result<()> {
    // SAFETY: la vue est vivante et appartient à ce fil.
    let profil: ICoreWebView2Profile7 = unsafe {
        let page = vue.webview().cast::<ICoreWebView2_13>()?;
        page.Profile()?.cast()?
    };
    let la = Rc::new(RefCell::new(HashMap::new()));
    let (p, l) = (profil.clone(), la.clone());
    ProfileGetBrowserExtensionsCompletedHandler::wait_for_async_operation(
        // SAFETY: comme ci-dessus.
        Box::new(move |fini| unsafe { p.GetBrowserExtensions(&fini).map_err(Into::into) }),
        Box::new(move |resultat, liste| {
            resultat?;
            let Some(liste) = liste else { return Ok(()) };
            // SAFETY: la liste est valide ; `take_pwstr` libère le texte.
            unsafe {
                let mut nombre = 0;
                liste.Count(&mut nombre)?;
                for i in 0..nombre {
                    let extension = liste.GetValueAtIndex(i)?;
                    let mut id = PWSTR::null();
                    extension.Id(&mut id)?;
                    l.borrow_mut().insert(take_pwstr(id), extension);
                }
            }
            Ok(())
        }),
    )
    .map_err(attendu)?;
    for pose in poses {
        let deja = la.borrow_mut().remove(&pose.id);
        match (pose.quoi, deja) {
            (Voulu::Active { refaire: false, .. }, Some(e)) => activer_extension(e, true)?,
            (Voulu::Active { chemin, .. }, _) => {
                let (p, chemin) = (profil.clone(), HSTRING::from(chemin.as_path()));
                ProfileAddBrowserExtensionCompletedHandler::wait_for_async_operation(
                    // SAFETY: comme ci-dessus.
                    Box::new(move |fini| unsafe {
                        p.AddBrowserExtension(&chemin, &fini).map_err(Into::into)
                    }),
                    Box::new(|resultat, _| resultat),
                )
                .map_err(attendu)?;
            }
            (Voulu::Coupee, Some(e)) => activer_extension(e, false)?,
            (Voulu::Retiree, Some(e)) => {
                BrowserExtensionRemoveCompletedHandler::wait_for_async_operation(
                    // SAFETY: comme ci-dessus.
                    Box::new(move |fini| unsafe { e.Remove(&fini).map_err(Into::into) }),
                    Box::new(|resultat| resultat),
                )
                .map_err(attendu)?;
            }
            (Voulu::Coupee | Voulu::Retiree, None) => {}
        }
    }
    Ok(())
}

fn activer_extension(e: ICoreWebView2BrowserExtension, oui: bool) -> Result<()> {
    let mut active = BOOL::default();
    // SAFETY: l'extension est vivante et appartient à ce fil.
    unsafe { e.IsEnabled(&mut active)? };
    if active.as_bool() == oui {
        return Ok(());
    }
    BrowserExtensionEnableCompletedHandler::wait_for_async_operation(
        // SAFETY: comme ci-dessus.
        Box::new(move |fini| unsafe { e.Enable(oui, &fini).map_err(Into::into) }),
        Box::new(|resultat| resultat),
    )
    .map_err(attendu)
}

/// Le choix d'un dossier, dans la fenêtre habituelle de Windows. Depuis un autre fil que celui de la fenêtre.
pub fn choisir_dossier(proprietaire: isize) -> Option<PathBuf> {
    choisir(proprietaire, "HIVORA_EXTENSION", FOS_PICKFOLDERS)
}

pub fn choisir_pdf(proprietaire: isize) -> Option<PathBuf> {
    choisir(proprietaire, "HIVORA_PDF", FOS_FILEMUSTEXIST)
}

fn choisir(proprietaire: isize, essai: &str, options: FILEOPENDIALOGOPTIONS) -> Option<PathBuf> {
    // Les essais ne savent pas cliquer dans une fenêtre de Windows.
    if cfg!(debug_assertions)
        && let Some(dossier) = std::env::var_os(essai)
    {
        return Some(dossier.into());
    }
    // SAFETY: COM est ouvert puis fermé sur ce fil, après la fin de `choix` ; `CoTaskMemFree` libère le texte.
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok().ok()?;
        let demander = || -> Result<PathBuf> {
            let choix: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_ALL)?;
            choix.SetOptions(options | FOS_FORCEFILESYSTEM)?;
            if options != FOS_PICKFOLDERS {
                choix.SetFileTypes(&[COMDLG_FILTERSPEC {
                    pszName: w!("PDF"),
                    pszSpec: w!("*.pdf"),
                }])?;
            }
            choix.Show(Some(HWND(proprietaire as _)))?;
            let chemin = choix.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
            let texte = chemin.to_string();
            CoTaskMemFree(Some(chemin.as_ptr().cast()));
            Ok(texte?.into())
        };
        let choisi = demander().ok(); // annulé, c'est aussi une erreur
        CoUninitialize();
        choisi
    }
}

/// Sans WebView2, rien ne s'affiche : un message de Windows, et le téléchargement officiel si la personne veut.
pub fn proposer_le_moteur() {
    let texte = if en_francais() {
        w!(
            "Hivora a besoin de WebView2, un composant gratuit de Microsoft qui manque à ce PC.\n\nLe télécharger chez Microsoft ? Installez-le, puis relancez Hivora."
        )
    } else {
        w!(
            "Hivora needs WebView2, a free Microsoft component missing from this PC.\n\nDownload it from Microsoft? Install it, then start Hivora again."
        )
    };
    // SAFETY: les textes sont fixes.
    let oui = unsafe {
        MessageBoxW(
            None,
            texte,
            w!("Hivora Browser"),
            MB_YESNO | MB_ICONINFORMATION,
        )
    };
    if oui == IDYES {
        _ = ouvrir_fichier(Path::new(
            "https://go.microsoft.com/fwlink/p/?LinkId=2124703",
        ));
    }
}

/// Les programmes de la personne, son menu Démarrer et son bureau (il peut être dans OneDrive).
pub fn dossiers_d_installation() -> io::Result<[PathBuf; 3]> {
    let trouver = |id| {
        // SAFETY: Windows rend un texte à nous, libéré après lecture.
        unsafe {
            let texte = SHGetKnownFolderPath(id, KF_FLAG_CREATE, None)?;
            let chemin = texte.to_string();
            CoTaskMemFree(Some(texte.as_ptr().cast()));
            io::Result::Ok(PathBuf::from(chemin.map_err(io::Error::other)?))
        }
    };
    Ok([
        trouver(&FOLDERID_UserProgramFiles)?,
        trouver(&FOLDERID_Programs)?,
        trouver(&FOLDERID_Desktop)?,
    ])
}

pub fn creer_raccourci(raccourci: &Path, programme: &Path) -> io::Result<()> {
    // SAFETY: COM est ouvert sur ce fil avant l'objet et fermé après lui ; les textes vivent pendant les appels.
    unsafe {
        let ouvert = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        let creer = || -> Result<()> {
            let lien: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_ALL)?;
            lien.SetPath(&HSTRING::from(programme))?;
            if let Some(dossier) = programme.parent() {
                lien.SetWorkingDirectory(&HSTRING::from(dossier))?;
            }
            lien.cast::<IPersistFile>()?
                .Save(&HSTRING::from(raccourci), true)
        };
        let fait = creer();
        if ouvert {
            CoUninitialize();
        }
        Ok(fait?)
    }
}

/// Icônes et associations ont changé.
pub fn prevenir_l_explorateur() {
    // SAFETY: cet avis ne porte aucune donnée.
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) }
}

/// Une clé sous `HKEY_CURRENT_USER`. Ce qui n'existe pas est déjà retiré.
pub struct Registre(pub String);

impl Registre {
    fn mettre(&self, nom: &str, genre: REG_VALUE_TYPE, octets: &[u8]) -> io::Result<()> {
        // SAFETY: Windows copie `octets`, dont la taille est donnée.
        let etat = unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                &HSTRING::from(&self.0),
                &HSTRING::from(nom),
                genre.0,
                Some(octets.as_ptr().cast()),
                octets.len() as u32,
            )
        };
        Ok(etat.ok()?)
    }

    /// Sans nom : la valeur par défaut.
    pub fn ecrire(&self, nom: &str, texte: &str) -> io::Result<()> {
        let lettres = texte.encode_utf16().chain([0]);
        let octets: Vec<u8> = lettres.flat_map(u16::to_le_bytes).collect();
        self.mettre(nom, REG_SZ, &octets)
    }

    pub fn ecrire_nombre(&self, nom: &str, nombre: u32) -> io::Result<()> {
        self.mettre(nom, REG_DWORD, &nombre.to_le_bytes())
    }

    pub fn lire(&self, nom: &str) -> Option<String> {
        let mut lettres = [0u16; 1024];
        let mut taille = size_of_val(&lettres) as u32;
        // SAFETY: Windows écrit au plus `taille` octets et finit le texte par un zéro.
        let etat = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                &HSTRING::from(&self.0),
                &HSTRING::from(nom),
                RRF_RT_REG_SZ,
                None,
                Some(lettres.as_mut_ptr().cast()),
                Some(&mut taille),
            )
        };
        etat.ok().ok()?;
        let fin = lettres.iter().position(|l| *l == 0)?;
        Some(String::from_utf16_lossy(&lettres[..fin]))
    }

    /// Une seule valeur.
    pub fn retirer(&self, nom: &str) -> io::Result<()> {
        // SAFETY: les textes vivent pendant l'appel.
        absent_ou(unsafe {
            RegDeleteKeyValueW(
                HKEY_CURRENT_USER,
                &HSTRING::from(&self.0),
                &HSTRING::from(nom),
            )
        })
    }

    /// La clé et tout ce qu'elle contient.
    pub fn supprimer(&self) -> io::Result<()> {
        assert!(self.0.matches('\\').count() >= 1, "jamais une racine");
        // SAFETY: le texte vit pendant l'appel.
        absent_ou(unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(&self.0)) })
    }
}

fn absent_ou(etat: WIN32_ERROR) -> io::Result<()> {
    match etat {
        ERROR_FILE_NOT_FOUND | ERROR_PATH_NOT_FOUND => Ok(()),
        e => Ok(e.ok()?),
    }
}

/// Des octets que personne ne peut deviner.
pub fn hasard(octets: &mut [u8]) {
    // SAFETY: Windows remplit `octets` pendant l'appel.
    let etat = unsafe { BCryptGenRandom(None, octets, BCRYPT_USE_SYSTEM_PREFERRED_RNG) };
    assert!(etat.is_ok(), "le hasard fait partie de Windows");
}

pub fn en_francais() -> bool {
    // SAFETY: simple lecture ; les dix bits du bas sont la langue, 12 le français.
    unsafe { GetUserDefaultUILanguage() & 0x3ff == 12 }
}

/// Si la page affichée est un PDF, son contenu, demandé par elle-même : le site y retrouve ses cookies.
pub fn lire_pdf(vue: &WebView, rendre: impl Fn(Vec<u8>) + 'static) -> Result<()> {
    #[derive(serde::Deserialize)]
    struct Reponse {
        result: Valeur,
    }
    #[derive(serde::Deserialize)]
    struct Valeur {
        value: String,
    }
    let script = r#"(async () => {
        if (document.contentType !== "application/pdf") return "";
        try {
            const r = await fetch(location.href, { cache: "force-cache" }), b = await r.blob();
            if (!r.ok || b.size > MAX || !(await b.slice(0, 1024).text()).includes("%PDF-")) return "";
            return await new Promise((rendre) => { const f = new FileReader(); f.onload = () => rendre(f.result.split(",")[1]); f.onerror = () => rendre(""); f.readAsDataURL(b); });
        } catch { return ""; }
    })()"#
        .replace("MAX", &crate::pdf::TAILLE_MAX.to_string());
    let demande =
        serde_json::json!({ "expression": script, "awaitPromise": true, "returnByValue": true });
    // SAFETY: la vue est vivante et appartient à ce fil.
    unsafe {
        vue.webview().CallDevToolsProtocolMethod(
            w!("Runtime.evaluate"),
            &HSTRING::from(demande.to_string()),
            &CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |etat, json| {
                etat?;
                let lue = serde_json::from_str::<Reponse>(&json);
                if let Some(octets) = lue.ok().and_then(|r| de_base64(&r.result.value)) {
                    rendre(octets);
                }
                Ok(())
            })),
        )
    }
}

fn de_base64(texte: &str) -> Option<Vec<u8>> {
    if texte.is_empty() {
        return None; // Windows chercherait la fin du texte bien plus loin
    }
    let mut taille = 0;
    // SAFETY: le premier appel donne la taille, le second remplit un tampon de cette taille.
    unsafe {
        let lire = |sortie, taille: &mut u32| {
            CryptStringToBinaryA(
                texte.as_bytes(),
                CRYPT_STRING_BASE64,
                sortie,
                taille,
                None,
                None,
            )
        };
        lire(None, &mut taille).ok()?;
        let mut octets = vec![0; taille as usize];
        lire(Some(octets.as_mut_ptr()), &mut taille).ok()?;
        (!octets.is_empty()).then_some(octets)
    }
}

pub fn sha256(octets: &[u8]) -> [u8; 32] {
    let mut empreinte = [0; 32];
    // SAFETY: les tampons vivent pendant l'appel.
    let etat = unsafe { BCryptHash(BCRYPT_SHA256_ALG_HANDLE, None, octets, &mut empreinte) };
    assert!(etat.is_ok(), "SHA-256 fait partie de Windows");
    empreinte
}

/// Une signature RSA (PKCS#1, SHA-256) de ce message. `cle` : publique, en DER.
pub fn signature_valide(cle: &[u8], message: &[u8], signature: &[u8]) -> bool {
    let mut taille = 0;
    // SAFETY: sans tampon, l'appel ne donne que la taille.
    let lue = unsafe {
        CryptDecodeObjectEx(
            X509_ASN_ENCODING,
            X509_PUBLIC_KEY_INFO,
            cle,
            0,
            None,
            None,
            &mut taille,
        )
    };
    if lue.is_err() {
        return false;
    }
    // Des `u64` pour l'alignement de la structure.
    let mut tampon = vec![0u64; (taille as usize).div_ceil(8)];
    let mut poignee = BCRYPT_KEY_HANDLE::default();
    let genre = BCRYPT_PKCS1_PADDING_INFO {
        pszAlgId: BCRYPT_SHA256_ALGORITHM,
    };
    // SAFETY: le tampon a la taille demandée et vit jusqu'à la fin ; la clé est libérée une seule fois.
    unsafe {
        let info = tampon.as_mut_ptr();
        if CryptDecodeObjectEx(
            X509_ASN_ENCODING,
            X509_PUBLIC_KEY_INFO,
            cle,
            0,
            None,
            Some(info.cast()),
            &mut taille,
        )
        .is_err()
            || CryptImportPublicKeyInfoEx2(
                X509_ASN_ENCODING,
                info.cast::<CERT_PUBLIC_KEY_INFO>(),
                CRYPT_IMPORT_PUBLIC_KEY_FLAGS(0),
                None,
                &mut poignee,
            )
            .is_err()
        {
            return false;
        }
        let etat = BCryptVerifySignature(
            poignee,
            Some((&raw const genre).cast()),
            &sha256(message),
            signature,
            BCRYPT_PAD_PKCS1,
        );
        _ = BCryptDestroyKey(poignee);
        etat.is_ok()
    }
}

/// Avec le `tar` de Windows, qui lit les `.zip` et refuse ce qui sortirait du dossier. Il ne lit pas un nom écrit
/// dans un autre alphabet que celui du PC : .NET, plus lent, prend alors le relais avec la même protection.
pub fn extraire(archive: &Path, dossier: &Path) -> io::Result<()> {
    const SANS_FENETRE: u32 = 0x0800_0000;
    let windows = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
    let systeme = Path::new(&windows).join("System32");
    let etat = std::process::Command::new(systeme.join("tar.exe"))
        .arg("-xf")
        .arg(archive)
        .arg("-C")
        .arg(dossier)
        .creation_flags(SANS_FENETRE)
        .status()?;
    if etat.success() {
        return Ok(());
    }
    std::fs::remove_dir_all(dossier)?;
    // Les chemins passent par l'environnement : rien à échapper dans la commande.
    let etat = std::process::Command::new(systeme.join(r"WindowsPowerShell\v1.0\powershell.exe"))
        .args(["-NoProfile", "-NonInteractive", "-Command"])
        .arg("$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($env:HIVORA_ARCHIVE, $env:HIVORA_DOSSIER)")
        .env("HIVORA_ARCHIVE", archive)
        .env("HIVORA_DOSSIER", dossier)
        .creation_flags(SANS_FENETRE)
        .status()?;
    if etat.success() {
        Ok(())
    } else {
        Err(io::Error::other(format!("archive : {etat}")))
    }
}

/// Bouge le cadre d'un site sans redimensionner sa page : ce qui dépasse est coupé. En pixels de l'écran.
pub fn poser_cadre(vue: &WebView, [x, y, l, h]: [i32; 4]) -> Result<()> {
    let mut cadre = HWND::default();
    // SAFETY: la vue est vivante et appartient à ce fil.
    unsafe {
        vue.controller().ParentWindow(&mut cadre)?;
        SetWindowPos(cadre, None, x, y, l, h, SWP_NOACTIVATE | SWP_NOZORDER)
    }
}

/// Redimensionne la page sans toucher à son cadre.
pub fn etendre_page(vue: &WebView, largeur: i32, hauteur: i32) -> Result<()> {
    // SAFETY: la vue est vivante et appartient à ce fil.
    unsafe {
        vue.controller().SetBounds(RECT {
            left: 0,
            top: 0,
            right: largeur,
            bottom: hauteur,
        })
    }
}

/// Appelle `image` à chaque rafraîchissement de l'écran, depuis un autre fil, tant qu'il rend vrai.
pub fn a_chaque_image(image: impl Fn() -> bool + Send + 'static) {
    std::thread::spawn(move || {
        while image() {
            // SAFETY: sans argument. En échec (bureau à distance), une pause évite de tourner à vide.
            if unsafe { DwmFlush() }.is_err() {
                std::thread::sleep(std::time::Duration::from_millis(8));
            }
        }
    });
}

/// Faux si la personne a coupé les animations de Windows.
pub fn animations() -> bool {
    let mut oui = BOOL(1);
    // SAFETY: `oui` a la taille attendue et vit pendant l'appel.
    let lu = unsafe {
        SystemParametersInfoW(
            SPI_GETCLIENTAREAANIMATION,
            0,
            Some((&raw mut oui).cast()),
            Default::default(),
        )
    };
    lu.is_err() || oui.as_bool()
}

/// Le site passe devant l'interface, qui occupe toute la fenêtre, ou derrière elle.
pub fn mettre_devant(vue: &WebView, devant: bool) -> Result<()> {
    let mut cadre = HWND::default();
    // SAFETY: la vue est vivante et appartient à ce fil.
    unsafe {
        vue.controller().ParentWindow(&mut cadre)?;
        SetWindowPos(
            cadre,
            Some(if devant { HWND_TOP } else { HWND_BOTTOM }),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        )
    }
}

/// Le moteur doit le savoir pour ouvrir ses listes et menus au bon endroit.
pub fn fenetre_deplacee(vue: &WebView) -> Result<()> {
    // SAFETY: la vue est vivante et appartient à ce fil.
    unsafe { vue.controller().NotifyParentWindowPositionChanged() }
}

/// Le clavier est sur la fenêtre elle-même : ni l'interface ni un site ne reçoit les touches.
pub fn clavier_perdu(fenetre: &Window) -> bool {
    // SAFETY: simple lecture.
    unsafe { GetFocus() == poignee(fenetre) }
}

pub fn brancher_raccourcis(vue: &WebView, envoyer: SurRaccourci) -> Result<()> {
    let gestion = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        let mut genre = COREWEBVIEW2_KEY_EVENT_KIND::default();
        let mut touche = 0;
        // SAFETY: `args` est valide pendant l'appel.
        unsafe {
            args.KeyEventKind(&mut genre)?;
            args.VirtualKey(&mut touche)?;
        }
        if genre != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN
            && genre != COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN
        {
            return Ok(());
        }
        // SAFETY: lecture de l'état du clavier, sans condition.
        let enfoncee = |t: u16| unsafe { GetKeyState(t.into()) } < 0;
        if let Some(r) = raccourci(
            touche,
            enfoncee(VK_CONTROL.0),
            enfoncee(VK_SHIFT.0),
            enfoncee(VK_MENU.0),
        ) {
            // SAFETY: comme plus haut.
            unsafe { args.SetHandled(true)? };
            envoyer(r);
        }
        Ok(())
    }));
    // SAFETY: la vue est vivante et appartient à ce fil.
    unsafe {
        vue.controller()
            .add_AcceleratorKeyPressed(&gestion, &mut Default::default())
    }
}

fn raccourci(touche: u32, ctrl: bool, maj: bool, alt: bool) -> Option<Raccourci> {
    const TAB: u32 = 0x09;
    const GAUCHE: u32 = 0x25;
    const DROITE: u32 = 0x27;
    const F5: u32 = 0x74;
    let lettre = char::from_u32(touche).unwrap_or('\0');
    match (ctrl, alt, maj) {
        (true, false, _) if touche == TAB => Some(if maj {
            Raccourci::OngletPrecedent
        } else {
            Raccourci::OngletSuivant
        }),
        // Ctrl+Maj+Page haut ou Page bas.
        (true, false, true) if touche == 0x21 || touche == 0x22 => Some(Raccourci::Decaler {
            en_avant: touche == 0x22,
        }),
        (true, false, true) if lettre == 'T' => Some(Raccourci::Rouvrir),
        (true, false, true) if lettre == 'N' => Some(Raccourci::FenetrePrivee),
        // Ctrl et Alt ensemble, c'est AltGr : du texte.
        (true, false, false) => match lettre {
            'T' => Some(Raccourci::Nouveau),
            'W' => Some(Raccourci::Fermer),
            'L' => Some(Raccourci::Adresse),
            'R' => Some(Raccourci::Recharger),
            'D' => Some(Raccourci::Favori),
            'H' => Some(Raccourci::Volet(Volet::Historique)),
            'J' => Some(Raccourci::Volet(Volet::Telechargements)),
            _ => None,
        },
        (false, true, false) if touche == GAUCHE => Some(Raccourci::Precedent),
        (false, true, false) if touche == DROITE => Some(Raccourci::Suivant),
        (false, false, false) if touche == F5 => Some(Raccourci::Recharger),
        _ => None,
    }
}

/// Signale le premier contenu dessiné, après chaque `guetter_le_dessin`.
pub fn brancher_dessin(vue: &WebView, envoyer: impl Fn(Signal) + Clone + 'static) -> Result<()> {
    // Rien pour la page d'erreur du moteur : l'interface a la sienne.
    const COULEUR: PCWSTR = w!(
        "(() => {
            if (document.getElementById('main-frame-error')) return null;
            for (const e of [document.body, document.documentElement]) {
                const c = e && getComputedStyle(e).backgroundColor;
                if (c && !/[,/] ?0\\)$/.test(c)) return c;
            }
            const sombre = getComputedStyle(document.documentElement).colorScheme.includes('dark');
            return sombre && matchMedia('(prefers-color-scheme: dark)').matches ? '#121212' : '#fff';
        })()"
    );
    let page = vue.webview();
    let jeton = &mut Default::default();
    let e = envoyer.clone();
    // SAFETY: la vue est vivante et appartient à ce fil ; `take_pwstr` libère le texte.
    unsafe {
        page.cast::<ICoreWebView2_10>()?
            .add_BasicAuthenticationRequested(
                &BasicAuthenticationRequestedEventHandler::create(Box::new(move |_, _| {
                    e(Signal::Question);
                    Ok(())
                })),
                jeton,
            )?;
        let site = page.clone();
        page.GetDevToolsProtocolEventReceiver(w!("Page.lifecycleEvent"))?
            .add_DevToolsProtocolEventReceived(
                &DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else { return Ok(()) };
                    let mut texte = PWSTR::null();
                    args.ParameterObjectAsJson(&mut texte)?;
                    if !take_pwstr(texte).contains("\"firstContentfulPaint\"") {
                        return Ok(());
                    }
                    let (e, s) = (envoyer.clone(), site.clone());
                    site.ExecuteScript(
                        COULEUR,
                        &ExecuteScriptCompletedHandler::create(Box::new(move |_, json| {
                            if let Ok(couleur) = serde_json::from_str::<String>(&json) {
                                e(Signal::Peinte(couleur.chars().take(100).collect()));
                                s.CallDevToolsProtocolMethod(w!("Page.disable"), w!("{}"), None)?;
                            }
                            Ok(())
                        })),
                    )
                })),
                jeton,
            )
    }
}

pub fn guetter_le_dessin(vue: &WebView) -> Result<()> {
    let page = vue.webview();
    // SAFETY: la vue est vivante et appartient à ce fil.
    unsafe {
        page.CallDevToolsProtocolMethod(w!("Page.enable"), w!("{}"), None)?;
        page.CallDevToolsProtocolMethod(
            w!("Page.setLifecycleEventsEnabled"),
            w!("{\"enabled\":true}"),
            None,
        )
    }
}

/// Une recherche lancée depuis la page du moteur demande aussi son résumé. Rend vrai si elle repart ainsi.
fn relancer_avec_resume(
    page: &ICoreWebView2,
    args: &ICoreWebView2NavigationStartingEventArgs,
) -> Result<bool> {
    // SAFETY: les arguments sont valides pendant l'appel ; `take_pwstr` libère les textes.
    unsafe {
        let mut genre = COREWEBVIEW2_NAVIGATION_KIND::default();
        args.cast::<ICoreWebView2NavigationStartingEventArgs3>()?
            .NavigationKind(&mut genre)?;
        let (mut vers, mut depuis) = (PWSTR::null(), PWSTR::null());
        args.Uri(&mut vers)?;
        page.Source(&mut depuis)?;
        let (vers, depuis) = (take_pwstr(vers), take_pwstr(depuis));
        // Pas en revenant en arrière, et pas dans un onglet neuf, où une page abandonnée le viderait.
        if genre != COREWEBVIEW2_NAVIGATION_KIND_NEW_DOCUMENT || depuis == "about:blank" {
            return Ok(false);
        }
        let Some(adresse) = adresse::avec_resume(&vers) else {
            return Ok(false);
        };
        args.SetCancel(true)?;
        page.Navigate(&HSTRING::from(adresse))?;
        Ok(true)
    }
}

/// Le moteur prévient n'importe quelle vue de l'espace quand une extension ouvre une de ses pages : ici, un onglet.
/// Un site n'a pas le droit d'en ouvrir une. L'origine donnée est la page de cette vue, même si la demande vient
/// du service de fond : sur un site, on ne peut pas les distinguer, donc on refuse.
pub fn brancher_pages_d_extension(vue: &WebView, ouvrir: impl Fn(String) + 'static) -> Result<()> {
    // SAFETY: la vue est vivante et appartient à ce fil ; `take_pwstr` libère les textes.
    unsafe {
        vue.webview().add_NewWindowRequested(
            &NewWindowRequestedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut url = PWSTR::null();
                args.Uri(&mut url)?;
                let url = take_pwstr(url);
                if !url.starts_with("chrome-extension://") {
                    return Ok(());
                }
                let cadre = args
                    .cast::<ICoreWebView2NewWindowRequestedEventArgs3>()?
                    .OriginalSourceFrameInfo()?;
                let mut source = PWSTR::null();
                cadre.Source(&mut source)?;
                let source = take_pwstr(source);
                if source.is_empty() || source.starts_with("chrome-extension://") {
                    ouvrir(url);
                }
                Ok(())
            })),
            &mut Default::default(),
        )
    }
}

pub fn brancher_onglet(vue: &WebView, envoyer: impl Fn(Signal) + Clone + 'static) -> Result<()> {
    let page = vue.webview();
    let jeton = &mut Default::default();
    // SAFETY: la vue est vivante et appartient à ce fil ; les arguments sont valides pendant chaque appel.
    unsafe {
        let e = envoyer.clone();
        page.add_NavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(move |page, args| {
                if let (Some(page), Some(args)) = (page, args)
                    && relancer_avec_resume(&page, &args)?
                {
                    return Ok(());
                }
                e(Signal::Debut);
                Ok(())
            })),
            jeton,
        )?;

        let e = envoyer.clone();
        page.add_NavigationCompleted(
            &NavigationCompletedEventHandler::create(Box::new(move |page, args| {
                let (Some(page), Some(args)) = (page, args) else {
                    return Ok(());
                };
                let mut reussie = BOOL::default();
                let mut etat = COREWEBVIEW2_WEB_ERROR_STATUS::default();
                let mut http = 0;
                args.IsSuccess(&mut reussie)?;
                args.WebErrorStatus(&mut etat)?;
                if let Ok(args) = args.cast::<ICoreWebView2NavigationCompletedEventArgs2>() {
                    args.HttpStatusCode(&mut http)?;
                }
                match fin(reussie.as_bool(), etat, http) {
                    Some(fin) => e(Signal::Fin(fin)),
                    // Connexion refusée ou avertissement de SmartScreen : le moteur donne le même état.
                    // Sa page les distingue, et un avertissement doit rester affiché.
                    None => {
                        let e = e.clone();
                        page.ExecuteScript(
                            w!("!!document.getElementById('main-frame-error')"),
                            &ExecuteScriptCompletedHandler::create(Box::new(move |_, reseau| {
                                e(Signal::Fin(if reseau == "true" {
                                    Fin::Erreur("connexion")
                                } else {
                                    Fin::Affichee
                                }));
                                Ok(())
                            })),
                        )?;
                    }
                }
                Ok(())
            })),
            jeton,
        )?;

        let e = envoyer.clone();
        page.add_SourceChanged(
            &SourceChangedEventHandler::create(Box::new(move |page, _| {
                page.map_or(Ok(()), |p| adresse(&p).map(&e))
            })),
            jeton,
        )?;
        let e = envoyer.clone();
        page.add_HistoryChanged(
            &HistoryChangedEventHandler::create(Box::new(move |page, _| {
                page.map_or(Ok(()), |p| adresse(&p).map(&e))
            })),
            jeton,
        )?;

        let e = envoyer.clone();
        vue.controller().add_GotFocus(
            &FocusChangedEventHandler::create(Box::new(move |_, _| {
                e(Signal::Clavier);
                Ok(())
            })),
            jeton,
        )?;

        let e = envoyer.clone();
        page.add_ContainsFullScreenElementChanged(
            &ContainsFullScreenElementChangedEventHandler::create(Box::new(move |page, _| {
                let Some(page) = page else { return Ok(()) };
                let mut plein = BOOL::default();
                page.ContainsFullScreenElement(&mut plein)?;
                e(Signal::PleinEcran(plein.as_bool()));
                Ok(())
            })),
            jeton,
        )?;

        if let Ok(page) = page.cast::<ICoreWebView2_15>() {
            let e = envoyer.clone();
            page.add_FaviconChanged(
                &FaviconChangedEventHandler::create(Box::new(move |page, _| {
                    let Some(page) = page else { return Ok(()) };
                    let page = page.cast::<ICoreWebView2_15>()?;
                    let mut lien = PWSTR::null();
                    page.FaviconUri(&mut lien)?;
                    if take_pwstr(lien).is_empty() {
                        e(Signal::Icone(Vec::new())); // sinon le moteur donne son globe
                        return Ok(());
                    }
                    let e = e.clone();
                    page.GetFavicon(
                        COREWEBVIEW2_FAVICON_IMAGE_FORMAT_PNG,
                        &GetFaviconCompletedHandler::create(Box::new(move |_, flux| {
                            e(Signal::Icone(flux.map(|f| lire(&f)).unwrap_or_default()));
                            Ok(())
                        })),
                    )
                })),
                jeton,
            )?;
        }

        page.add_ProcessFailed(
            &ProcessFailedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut genre = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                args.ProcessFailedKind(&mut genre)?;
                if genre == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED {
                    envoyer(Signal::Plantage);
                }
                Ok(())
            })),
            jeton,
        )
    }
}

/// Le bloqueur : chaque requête du site, de ses cadres et de ses tâches de fond passe par ici.
/// Rien n'est ouvert au site : c'est nous qui interrogeons la page.
pub fn brancher_blocage(
    vue: &WebView,
    bloqueur: Rc<Bloqueur>,
    page: Rc<Page>,
    signaler: impl Fn() + Clone + 'static,
) -> Result<()> {
    let site = vue.webview();
    let moteur = vue.environment();
    let jeton = &mut Default::default();
    let prevenir = {
        let page = page.clone();
        move || {
            if !page.signale.replace(true) {
                signaler();
            }
        }
    };
    // SAFETY: la vue est vivante et appartient à ce fil ; les arguments sont valides pendant chaque appel.
    unsafe {
        let (p, prevenir_debut) = (page.clone(), prevenir.clone());
        site.add_NavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut adresse = PWSTR::null();
                args.Uri(&mut adresse)?;
                *p.adresse.borrow_mut() = take_pwstr(adresse);
                p.bloques.set(0);
                prevenir_debut();
                Ok(())
            })),
            jeton,
        )?;
        // Une navigation abandonnée (téléchargement) laisse la page d'avant ; une page peut aussi changer
        // d'adresse sans se recharger.
        let p = page.clone();
        site.add_SourceChanged(
            &SourceChangedEventHandler::create(Box::new(move |site, _| {
                site.map_or(Ok(()), |s| relire_adresse(&s, &p))
            })),
            jeton,
        )?;
        let p = page.clone();
        site.add_NavigationCompleted(
            &NavigationCompletedEventHandler::create(Box::new(move |site, _| {
                site.map_or(Ok(()), |s| relire_adresse(&s, &p))
            })),
            jeton,
        )?;

        match site.cast::<ICoreWebView2_22>() {
            Ok(site) => site.AddWebResourceRequestedFilterWithRequestSourceKinds(
                w!("*"),
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
            )?,
            // Vieux moteur : sans les tâches de fond.
            Err(_) => {
                site.AddWebResourceRequestedFilter(w!("*"), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?
            }
        }
        let (b, p) = (bloqueur.clone(), page.clone());
        site.add_WebResourceRequested(
            &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let demande = args.Request()?;
                let mut texte = PWSTR::null();
                demande.Uri(&mut texte)?;
                let url = take_pwstr(texte);
                let mut contexte = COREWEBVIEW2_WEB_RESOURCE_CONTEXT::default();
                args.ResourceContext(&mut contexte)?;
                let document = contexte == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT;
                let adresse = p.adresse.borrow();
                // La page demandée par la personne n'est jamais bloquée.
                if document && url == *adresse {
                    return Ok(());
                }
                let mut texte = PWSTR::null();
                let source = match demande.Headers()?.GetHeader(w!("Referer"), &mut texte) {
                    Ok(()) => take_pwstr(texte),
                    Err(_) => adresse.clone(),
                };
                if b.bloque(&adresse, &source, &url, genre(contexte)) {
                    // Un cadre refusé montrerait une page d'erreur : il est vide à la place.
                    let etat = if document { 200 } else { 403 };
                    args.SetResponse(&moteur.CreateWebResourceResponse(
                        None,
                        etat,
                        w!("Bloque"),
                        w!(""),
                    )?)?;
                    p.bloques.set(p.bloques.get() + 1);
                    p.a_compter.set(p.a_compter.get() + 1);
                    prevenir();
                }
                Ok(())
            })),
            jeton,
        )?;

        let (b, p) = (bloqueur.clone(), page.clone());
        site.add_ContentLoading(
            &ContentLoadingEventHandler::create(Box::new(move |site, _| {
                site.map_or(Ok(()), |s| cacher(&s, &b.a_cacher(&p.adresse.borrow())))
            })),
            jeton,
        )?;
        // Les emplacements généraux : à l'arrivée du texte, puis une fois tout chargé.
        let (b, p) = (bloqueur.clone(), page.clone());
        site.cast::<ICoreWebView2_2>()?.add_DOMContentLoaded(
            &DOMContentLoadedEventHandler::create(Box::new(move |site, _| {
                site.map_or(Ok(()), |s| cacher_le_general(&s, &b, &p))
            })),
            jeton,
        )?;
        site.add_NavigationCompleted(
            &NavigationCompletedEventHandler::create(Box::new(move |site, _| {
                site.map_or(Ok(()), |s| cacher_le_general(&s, &bloqueur, &page))
            })),
            jeton,
        )
    }
}

fn relire_adresse(site: &ICoreWebView2, page: &Page) -> Result<()> {
    let mut texte = PWSTR::null();
    // SAFETY: `site` est vivant ; `take_pwstr` libère le texte.
    let adresse = unsafe {
        site.Source(&mut texte)?;
        take_pwstr(texte)
    };
    *page.adresse.borrow_mut() = adresse;
    Ok(())
}

/// Le genre de requête, dans les mots des listes de filtres.
fn genre(contexte: COREWEBVIEW2_WEB_RESOURCE_CONTEXT) -> &'static str {
    match contexte {
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT => "subdocument",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_STYLESHEET => "stylesheet",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_IMAGE => "image",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_MEDIA => "media",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FONT => "font",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_SCRIPT => "script",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_XML_HTTP_REQUEST
        | COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FETCH => "xmlhttprequest",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_WEBSOCKET => "websocket",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_PING => "ping",
        _ => "other",
    }
}

/// Une feuille ajoutée ainsi marche même sur les sites qui interdisent les styles d'ailleurs.
fn cacher(site: &ICoreWebView2, css: &str) -> Result<()> {
    if css.is_empty() {
        return Ok(());
    }
    let script = format!(
        "(()=>{{const s=new CSSStyleSheet();s.replaceSync({});document.adoptedStyleSheets=[...document.adoptedStyleSheets,s]}})()",
        serde_json::Value::from(css)
    );
    // SAFETY: `site` est vivant et le texte vit pendant l'appel.
    unsafe { site.ExecuteScript(&HSTRING::from(script), None) }
}

fn cacher_le_general(site: &ICoreWebView2, bloqueur: &Rc<Bloqueur>, page: &Rc<Page>) -> Result<()> {
    if !bloqueur.pret() || !bloqueur.actif_sur(&page.adresse.borrow()) {
        return Ok(());
    }
    let (b, p, s) = (bloqueur.clone(), page.clone(), site.clone());
    // SAFETY: `site` est vivant et appartient à ce fil.
    unsafe {
        site.ExecuteScript(
            w!(
                "(()=>{const c=new Set,i=new Set;for(const e of document.querySelectorAll('[class],[id]')){for(const x of e.classList)c.add(x);const n=e.getAttribute('id');if(n)i.add(n);if(c.size+i.size>20000)break}return[[...c],[...i]]})()"
            ),
            &ExecuteScriptCompletedHandler::create(Box::new(move |_, vus| {
                // Vient de la page : au pire, de mauvais noms qui ne correspondent à aucune règle.
                let Ok((classes, ids)) = serde_json::from_str::<(Vec<String>, Vec<String>)>(&vus)
                else {
                    return Ok(());
                };
                cacher(&s, &b.a_cacher_parmi(&p.adresse.borrow(), &classes, &ids))
            })),
        )
    }
}

/// Les essais n'attendent pas une heure : `HIVORA_VEILLE=figer,fermer`, en millisecondes.
pub fn delais_de_veille() -> Delais {
    let mut delais = Delais::default();
    if cfg!(debug_assertions)
        && let Ok(texte) = std::env::var("HIVORA_VEILLE")
        && let Some((figer, fermer)) = texte.split_once(',')
        && let (Ok(figer), Ok(fermer)) = (figer.parse(), fermer.parse())
    {
        delais.figer = Duration::from_millis(figer);
        delais.fermer = Duration::from_millis(fermer);
        delais.ronde = Duration::from_millis(200);
    }
    if cfg!(debug_assertions)
        && let Ok(texte) = std::env::var("HIVORA_REPOS")
        && let Ok(secondes) = texte.parse()
    {
        delais.reposer = Duration::from_secs(secondes);
    }
    delais
}

/// Les cadres d'une page : une vidéo intégrée est souvent dans celui d'un autre site.
#[derive(Default)]
pub struct Cadres(RefCell<Vec<ICoreWebView2Frame>>);

/// Dit quand la page joue du son, et suit ses cadres.
pub fn brancher_son(vue: &WebView, envoyer: impl Fn(Signal) + 'static) -> Result<Rc<Cadres>> {
    let (page, jeton) = (vue.webview(), &mut Default::default());
    let cadres = Rc::new(Cadres::default());
    // SAFETY: la vue est vivante et appartient à ce fil ; les arguments sont valides pendant chaque appel.
    unsafe {
        page.cast::<ICoreWebView2_8>()?
            .add_IsDocumentPlayingAudioChanged(
                &IsDocumentPlayingAudioChangedEventHandler::create(Box::new(move |page, _| {
                    let Some(page) = page else { return Ok(()) };
                    let mut son = BOOL::default();
                    page.cast::<ICoreWebView2_8>()?
                        .IsDocumentPlayingAudio(&mut son)?;
                    envoyer(Signal::Son(son.as_bool()));
                    Ok(())
                })),
                jeton,
            )?;
        // ponytail: les cadres directs de la page ; ceux d'un cadre demanderaient ICoreWebView2Frame7.
        let c = cadres.clone();
        page.cast::<ICoreWebView2_4>()?.add_FrameCreated(
            &FrameCreatedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut liste = c.0.borrow_mut();
                liste.retain(|f| {
                    let mut fini = BOOL::default();
                    f.IsDestroyed(&mut fini).is_ok() && !fini.as_bool()
                });
                liste.push(args.Frame()?);
                Ok(())
            })),
            jeton,
        )?;
    }
    Ok(cadres)
}

pub fn couper_son(vue: &WebView, oui: bool) -> Result<()> {
    // SAFETY: la vue est vivante et appartient à ce fil.
    unsafe { vue.webview().cast::<ICoreWebView2_8>()?.SetIsMuted(oui) }
}

/// Arrête ce qui joue, ou reprend seulement ce qu'on avait arrêté. Prévient si quelque chose a changé.
pub fn mettre_en_pause(
    vue: &WebView,
    cadres: &Cadres,
    oui: bool,
    envoyer: impl Fn(Signal) + Clone + 'static,
) -> Result<()> {
    let script =
        HSTRING::from(include_str!("../pause.js").replacen("%PAUSE%", &oui.to_string(), 1));
    let fini = || {
        let envoyer = envoyer.clone();
        ExecuteScriptCompletedHandler::create(Box::new(move |_, reponse| {
            if reponse == "true" {
                envoyer(Signal::Pause(oui));
            }
            Ok(())
        }))
    };
    // SAFETY: la vue et ses cadres appartiennent à ce fil ; un cadre disparu rend une erreur.
    unsafe {
        for cadre in cadres.0.borrow().iter() {
            _ = cadre
                .cast::<ICoreWebView2Frame2>()
                .and_then(|c| c.ExecuteScript(&script, &fini()));
        }
        vue.webview().ExecuteScript(&script, &fini())
    }
}

/// La page continue de vivre ; le moteur vide ses caches et rend la mémoire dont elle ne se sert pas.
pub fn alleger(vue: &WebView, oui: bool) -> Result<()> {
    let niveau = if oui {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
    } else {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
    };
    // SAFETY: la vue est vivante et appartient à ce fil.
    unsafe {
        vue.webview()
            .cast::<ICoreWebView2_19>()?
            .SetMemoryUsageTargetLevel(niveau)
    }
}

/// Fige une page cachée, sauf si elle joue du son. `envoyer` n'est appelé que si elle l'est vraiment ;
/// le moteur la réveille tout seul quand on la montre.
pub fn figer(vue: &WebView, envoyer: impl Fn(Signal) + Clone + 'static) -> Result<()> {
    #[derive(serde::Deserialize)]
    struct Page(bool, f64);
    let page = vue.webview();
    // SAFETY: la vue est vivante et appartient à ce fil ; les arguments sont valides pendant chaque appel.
    unsafe {
        let mut son = BOOL::default();
        page.cast::<ICoreWebView2_8>()?
            .IsDocumentPlayingAudio(&mut son)?;
        if son.as_bool() {
            return Ok(());
        }
        let page2 = page.cast::<ICoreWebView2_3>()?;
        page.ExecuteScript(
            w!(
                "[[...document.querySelectorAll('input,textarea,[contenteditable]')].some(e=>e.isContentEditable?e.textContent.trim()!=='':e.type==='hidden'?false:e.type==='checkbox'||e.type==='radio'?e.checked!==e.defaultChecked:e.value!==e.defaultValue),scrollY]"
            ),
            &ExecuteScriptCompletedHandler::create(Box::new(move |_, reponse| {
                // Dans le doute, on garde la page.
                let Page(saisie, defilement) =
                    serde_json::from_str(&reponse).unwrap_or(Page(true, 0.0));
                let envoyer = envoyer.clone();
                page2.TrySuspend(&TrySuspendCompletedHandler::create(Box::new(
                    move |_, reussi| {
                        if reussi {
                            envoyer(Signal::Figee(Figee { saisie, defilement }));
                        }
                        Ok(())
                    },
                )))
            })),
        )
    }
}

/// Une page figée revit sans être montrée.
pub fn degeler(vue: &WebView) -> Result<()> {
    // SAFETY: la vue est vivante et appartient à ce fil.
    unsafe { vue.webview().cast::<ICoreWebView2_3>()?.Resume() }
}

/// Les téléchargements en cours, pour pouvoir les annuler.
#[derive(Default)]
pub struct Operations {
    dernier: Cell<u64>,
    ouvertes: RefCell<HashMap<u64, ICoreWebView2DownloadOperation>>,
}

impl Operations {
    /// `depart` : plus grand que tous les numéros des sessions d'avant.
    pub fn depuis(depart: u64) -> Self {
        Self {
            dernier: Cell::new(depart),
            ..Self::default()
        }
    }

    pub fn annuler(&self, id: u64) -> Result<()> {
        let operation = self.ouvertes.borrow().get(&id).cloned();
        // SAFETY: l'opération est gardée en vie par `operation`.
        operation.map_or(Ok(()), |o| unsafe { o.Cancel() })
    }
}

/// On observe seulement : la bulle du moteur reste, car elle porte ses avertissements de sécurité.
pub fn brancher_telechargements(
    vue: &WebView,
    operations: Rc<Operations>,
    envoyer: impl Fn(u64, Suivi) + Clone + 'static,
) -> Result<()> {
    const RYTHME: Duration = Duration::from_millis(250);
    // SAFETY: la vue est vivante et appartient à ce fil ; les arguments sont valides pendant chaque appel.
    unsafe {
        // Les essais n'écrivent rien chez la personne.
        if cfg!(debug_assertions)
            && let Some(dossier) = std::env::var_os("HIVORA_DONNEES")
        {
            let profil = vue.webview().cast::<ICoreWebView2_13>()?.Profile()?;
            profil.SetDefaultDownloadFolderPath(&HSTRING::from(dossier.as_os_str()))?;
        }
        vue.webview()
            .cast::<ICoreWebView2_4>()?
            .add_DownloadStarting(
                &DownloadStartingEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else { return Ok(()) };
                    let operation = args.DownloadOperation()?;
                    let id = operations.dernier.get() + 1;
                    operations.dernier.set(id);

                    let (mut adresse, mut chemin, mut total) = (PWSTR::null(), PWSTR::null(), 0);
                    operation.Uri(&mut adresse)?;
                    args.ResultFilePath(&mut chemin)?;
                    operation.TotalBytesToReceive(&mut total)?;
                    operations
                        .ouvertes
                        .borrow_mut()
                        .insert(id, operation.clone());
                    envoyer(
                        id,
                        Suivi::Debut {
                            chemin: take_pwstr(chemin).into(),
                            adresse: take_pwstr(adresse).chars().take(2000).collect(),
                            total,
                        },
                    );

                    let (e, dernier) = (envoyer.clone(), Cell::new(Instant::now()));
                    operation.add_BytesReceivedChanged(
                        &BytesReceivedChangedEventHandler::create(Box::new(move |o, _| {
                            let Some(o) = o.filter(|_| dernier.get().elapsed() >= RYTHME) else {
                                return Ok(());
                            };
                            dernier.set(Instant::now());
                            let mut recus = 0;
                            o.BytesReceived(&mut recus)?;
                            e(id, Suivi::Avance { recus });
                            Ok(())
                        })),
                        &mut 0,
                    )?;
                    let (e, ops) = (envoyer.clone(), operations.clone());
                    operation.add_StateChanged(
                        &StateChangedEventHandler::create(Box::new(move |o, _| {
                            let Some(o) = o else { return Ok(()) };
                            let mut etat = COREWEBVIEW2_DOWNLOAD_STATE::default();
                            let mut raison = COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON::default();
                            let (mut chemin, mut recus) = (PWSTR::null(), 0);
                            o.State(&mut etat)?;
                            o.InterruptReason(&mut raison)?;
                            if etat == COREWEBVIEW2_DOWNLOAD_STATE_IN_PROGRESS
                                || raison == COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_USER_PAUSED
                            {
                                return Ok(());
                            }
                            o.ResultFilePath(&mut chemin)?;
                            o.BytesReceived(&mut recus)?;
                            ops.ouvertes.borrow_mut().remove(&id);
                            e(
                                id,
                                Suivi::Fin {
                                    chemin: take_pwstr(chemin).into(),
                                    etat: if etat == COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED {
                                        Etat::Fini
                                    } else if raison
                                        == COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_USER_CANCELED
                                    {
                                        Etat::Annule
                                    } else {
                                        Etat::Echec
                                    },
                                    recus,
                                },
                            );
                            Ok(())
                        })),
                        &mut 0,
                    )
                })),
                &mut 0,
            )
    }
}

/// Comme un double-clic dans l'Explorateur : Windows garde ses avertissements.
pub fn ouvrir_fichier(chemin: &Path) -> io::Result<()> {
    // SAFETY: les textes vivent pendant l'appel.
    let reponse = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            &HSTRING::from(chemin),
            None,
            None,
            SW_SHOWNORMAL,
        )
    };
    // D'après Windows, 32 ou moins est une erreur.
    if reponse.0 as usize > 32 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

pub fn montrer_fichier(chemin: &Path) -> io::Result<()> {
    // Un chemin Windows ne peut pas contenir de guillemet.
    std::process::Command::new("explorer.exe")
        .raw_arg(format!("/select,\"{}\"", chemin.display()))
        .spawn()
        .map(drop)
}

/// Le cadre et les menus de la fenêtre.
pub fn mettre_theme_fenetre(fenetre: &Window, theme: Theme) {
    fenetre.set_theme(match theme {
        Theme::Clair => Some(tao::window::Theme::Light),
        Theme::Sombre => Some(tao::window::Theme::Dark),
        Theme::Auto => None,
    });
}

/// Vaut pour toutes les vues du même espace, et pour les sites qui ont les deux thèmes.
pub fn mettre_theme(vue: &WebView, theme: Theme) -> wry::Result<()> {
    vue.set_theme(match theme {
        Theme::Clair => wry::Theme::Light,
        Theme::Sombre => wry::Theme::Dark,
        Theme::Auto => wry::Theme::Auto,
    })
}

/// Remplace le script lancé avant chaque page et chaque cadre ; vide, il n'y en a plus. Rend de quoi l'enlever.
/// Attend le moteur : la page chargée juste après l'a forcément. Pas sur une vue figée, qui ne répondrait pas.
pub fn poser_script(vue: &WebView, ancien: &str, script: &str) -> Result<String> {
    let page = vue.webview();
    if !ancien.is_empty() {
        // SAFETY: la vue est vivante et appartient à ce fil.
        unsafe { page.RemoveScriptToExecuteOnDocumentCreated(&HSTRING::from(ancien))? };
    }
    if script.is_empty() {
        return Ok(String::new());
    }
    let (script, rendu) = (HSTRING::from(script), Rc::new(RefCell::new(String::new())));
    let r = rendu.clone();
    AddScriptToExecuteOnDocumentCreatedCompletedHandler::wait_for_async_operation(
        // SAFETY: comme ci-dessus.
        Box::new(move |fini| unsafe {
            page.AddScriptToExecuteOnDocumentCreated(&script, &fini)
                .map_err(Into::into)
        }),
        Box::new(move |resultat, id| {
            *r.borrow_mut() = id;
            resultat
        }),
    )
    .map_err(attendu)?;
    Ok(rendu.take())
}

/// Décide de chaque demande d'un site d'après `droits.json`, sans jamais laisser le moteur poser la question.
pub fn brancher_droits(
    vue: &WebView,
    dossier: PathBuf,
    refus: impl Fn(Droit) + 'static,
) -> Result<()> {
    // SAFETY: la vue est vivante et appartient à ce fil ; les arguments sont valides pendant l'appel.
    unsafe {
        vue.webview().add_PermissionRequested(
            &PermissionRequestedEventHandler::create(Box::new(move |page, args| {
                let (Some(page), Some(args)) = (page, args) else {
                    return Ok(());
                };
                let mut genre = COREWEBVIEW2_PERMISSION_KIND::default();
                args.PermissionKind(&mut genre)?;
                let Some(droit) = droit(genre) else {
                    return Ok(());
                };
                // Refusé d'abord : une erreur ensuite ne doit rien ouvrir.
                args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?;
                // Le moteur ne retient rien : nous seuls décidons, à chaque fois.
                args.cast::<ICoreWebView2PermissionRequestedEventArgs3>()?
                    .SetSavesInProfile(false)?;
                // Un cadre d'un autre site ne demande que si la page le lui permet : la page répond de lui.
                let mut source = PWSTR::null();
                page.Source(&mut source)?;
                if Droits::lire(&dossier).permet(&take_pwstr(source), droit) {
                    args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
                } else {
                    refus(droit);
                }
                Ok(())
            })),
            &mut Default::default(),
        )?;
    }
    oublier_les_reponses(vue)
}

/// Une réponse déjà gardée par le moteur (anciennes versions) passerait avant la nôtre.
fn oublier_les_reponses(vue: &WebView) -> Result<()> {
    // SAFETY: la vue est vivante et appartient à ce fil.
    unsafe {
        let profil = vue
            .webview()
            .cast::<ICoreWebView2_13>()?
            .Profile()?
            .cast::<ICoreWebView2Profile4>()?;
        let p = profil.clone();
        profil.GetNonDefaultPermissionSettings(
            &GetNonDefaultPermissionSettingsCompletedHandler::create(Box::new(move |_, liste| {
                let Some(liste) = liste else { return Ok(()) };
                let mut nombre = 0;
                liste.Count(&mut nombre)?;
                for i in 0..nombre {
                    let reponse = liste.GetValueAtIndex(i)?;
                    let mut genre = COREWEBVIEW2_PERMISSION_KIND::default();
                    let mut site = PWSTR::null();
                    reponse.PermissionKind(&mut genre)?;
                    reponse.PermissionOrigin(&mut site)?;
                    p.SetPermissionState(
                        genre,
                        &HSTRING::from(take_pwstr(site)),
                        COREWEBVIEW2_PERMISSION_STATE_DEFAULT,
                        &SetPermissionStateCompletedHandler::create(Box::new(|_| Ok(()))),
                    )?;
                }
                Ok(())
            })),
        )
    }
}

/// `None` : la lecture automatique des vidéos, que le moteur règle déjà.
fn droit(genre: COREWEBVIEW2_PERMISSION_KIND) -> Option<Droit> {
    Some(match genre {
        COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY => return None,
        COREWEBVIEW2_PERMISSION_KIND_CAMERA => Droit::Camera,
        COREWEBVIEW2_PERMISSION_KIND_MICROPHONE => Droit::Micro,
        COREWEBVIEW2_PERMISSION_KIND_GEOLOCATION => Droit::Position,
        COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS => Droit::Notifications,
        COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ => Droit::PressePapiers,
        COREWEBVIEW2_PERMISSION_KIND_FILE_READ_WRITE => Droit::Fichiers,
        COREWEBVIEW2_PERMISSION_KIND_MULTIPLE_AUTOMATIC_DOWNLOADS => Droit::Telechargements,
        COREWEBVIEW2_PERMISSION_KIND_OTHER_SENSORS => Droit::Capteurs,
        COREWEBVIEW2_PERMISSION_KIND_LOCAL_FONTS => Droit::Polices,
        COREWEBVIEW2_PERMISSION_KIND_MIDI_SYSTEM_EXCLUSIVE_MESSAGES => Droit::Midi,
        COREWEBVIEW2_PERMISSION_KIND_WINDOW_MANAGEMENT => Droit::Fenetres,
        _ => Droit::Autre,
    })
}

/// Demande au moteur, une seule fois, l'état de la connexion de la page et le nombre de ses cookies.
pub fn examiner(vue: &WebView, envoyer: impl Fn(Signal) + Clone + 'static) -> Result<()> {
    let page = vue.webview();
    // SAFETY: la vue est vivante et appartient à ce fil ; `take_pwstr` libère les textes.
    unsafe {
        let recepteur =
            page.GetDevToolsProtocolEventReceiver(w!("Security.visibleSecurityStateChanged"))?;
        let jeton = Rc::new(Cell::new(0));
        let (site, r, j, e) = (
            page.clone(),
            recepteur.clone(),
            jeton.clone(),
            envoyer.clone(),
        );
        let mut nouveau = 0;
        recepteur.add_DevToolsProtocolEventReceived(
            &DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut texte = PWSTR::null();
                args.ParameterObjectAsJson(&mut texte)?;
                e(Signal::Connexion(Box::new(Connexion::lire(&take_pwstr(
                    texte,
                )))));
                r.remove_DevToolsProtocolEventReceived(j.get())?;
                site.CallDevToolsProtocolMethod(w!("Security.disable"), w!("{}"), None)
            })),
            &mut nouveau,
        )?;
        jeton.set(nouveau);
        // Éteint d'abord : déjà allumé, il ne redirait rien.
        page.CallDevToolsProtocolMethod(w!("Security.disable"), w!("{}"), None)?;
        page.CallDevToolsProtocolMethod(w!("Security.enable"), w!("{}"), None)?;

        let mut adresse = PWSTR::null();
        page.Source(&mut adresse)?;
        page.cast::<ICoreWebView2_2>()?.CookieManager()?.GetCookies(
            &HSTRING::from(take_pwstr(adresse)),
            &GetCookiesCompletedHandler::create(Box::new(move |_, liste| {
                let mut nombre = 0;
                if let Some(liste) = liste {
                    liste.Count(&mut nombre)?;
                }
                envoyer(Signal::Cookies(nombre));
                Ok(())
            })),
        )
    }
}

/// La fenêtre de Windows, avec toute la chaîne. Dans son propre fil : elle attend qu'on la ferme.
pub fn voir_certificat(fenetre: &Window, certificat: Vec<u8>) {
    let parent = fenetre.hwnd();
    std::thread::spawn(move || {
        // SAFETY: Windows copie les octets ; le contexte est libéré après la fermeture de la fenêtre.
        unsafe {
            let contexte = CertCreateCertificateContext(X509_ASN_ENCODING, &certificat);
            if contexte.is_null() {
                return eprintln!("certificat : illisible");
            }
            _ = CryptUIDlgViewContext(
                CERT_STORE_CERTIFICATE_CONTEXT,
                contexte.cast(),
                Some(HWND(parent as _)),
                None,
                0,
                std::ptr::null(),
            );
            _ = CertFreeCertificateContext(Some(contexte));
        }
    });
}

/// Cookies (aussi ceux partagés avec ses sous-domaines) et données gardées par ce site, puis recharge la page.
pub fn oublier_site(vue: &WebView, origine: &str) -> Result<()> {
    let page = vue.webview();
    // SAFETY: la vue est vivante et appartient à ce fil ; `take_pwstr` libère les textes.
    unsafe {
        let gestion = page.cast::<ICoreWebView2_2>()?.CookieManager()?;
        let mut adresse = PWSTR::null();
        page.Source(&mut adresse)?;
        let demande = serde_json::json!({ "origin": origine, "storageTypes": "all" }).to_string();
        let g = gestion.clone();
        gestion.GetCookies(
            &HSTRING::from(take_pwstr(adresse)),
            &GetCookiesCompletedHandler::create(Box::new(move |_, liste| {
                if let Some(liste) = liste {
                    let mut nombre = 0;
                    liste.Count(&mut nombre)?;
                    for i in 0..nombre {
                        g.DeleteCookie(&liste.GetValueAtIndex(i)?)?;
                    }
                }
                let p = page.clone();
                page.CallDevToolsProtocolMethod(
                    w!("Storage.clearDataForOrigin"),
                    &HSTRING::from(&demande),
                    &CallDevToolsProtocolMethodCompletedHandler::create(Box::new(
                        move |resultat, _| {
                            resultat?;
                            p.ExecuteScript(
                                w!("try { sessionStorage.clear() } catch {} location.reload()"),
                                None,
                            )
                        },
                    )),
                )
            })),
        )
    }
}

/// Tous les cookies de ce service dans le profil, et ce que ses sites y gardent. `fini` une fois tout parti.
pub fn oublier_service(vue: &WebView, service: Service, fini: impl Fn() + 'static) -> Result<()> {
    let page = vue.webview();
    // SAFETY: la vue est vivante et appartient à ce fil ; `take_pwstr` libère les textes.
    unsafe {
        let gestion = page.cast::<ICoreWebView2_2>()?.CookieManager()?;
        let g = gestion.clone();
        let fini = Rc::new(fini);
        // Sans adresse : ceux de tout le profil.
        gestion.GetCookies(
            w!(""),
            &GetCookiesCompletedHandler::create(Box::new(move |_, liste| {
                if let Some(liste) = liste {
                    let mut nombre = 0;
                    liste.Count(&mut nombre)?;
                    for i in 0..nombre {
                        let cookie = liste.GetValueAtIndex(i)?;
                        let mut domaine = PWSTR::null();
                        cookie.Domain(&mut domaine)?;
                        if service.possede(&take_pwstr(domaine)) {
                            g.DeleteCookie(&cookie)?;
                        }
                    }
                }
                let restent = Rc::new(Cell::new(service.origines().len()));
                for origine in service.origines() {
                    let demande = serde_json::json!({ "origin": origine, "storageTypes": "all" });
                    let (restent, fini) = (restent.clone(), fini.clone());
                    page.CallDevToolsProtocolMethod(
                        w!("Storage.clearDataForOrigin"),
                        &HSTRING::from(demande.to_string()),
                        &CallDevToolsProtocolMethodCompletedHandler::create(Box::new(
                            move |_, _| {
                                restent.set(restent.get() - 1);
                                if restent.get() == 0 {
                                    fini();
                                }
                                Ok(())
                            },
                        )),
                    )?;
                }
                Ok(())
            })),
        )
    }
}

/// Cookies, connexions, données et cache de tous les sites du profil de cette vue.
pub fn effacer_donnees(vue: &WebView, fini: impl FnOnce() + 'static) -> Result<()> {
    // SAFETY: la vue est vivante et appartient à ce fil.
    unsafe {
        vue.webview()
            .cast::<ICoreWebView2_13>()?
            .Profile()?
            .cast::<ICoreWebView2Profile2>()?
            .ClearBrowsingData(
                COREWEBVIEW2_BROWSING_DATA_KINDS_ALL_SITE
                    | COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE,
                &ClearBrowsingDataCompletedHandler::create(Box::new(|resultat| {
                    resultat?;
                    fini();
                    Ok(())
                })),
            )
    }
}

/// L'historique que le moteur garde de son côté (liens déjà visités), entre ces moments.
pub fn effacer_historique(
    vue: &WebView,
    de: u64,
    a: u64,
    fini: impl FnOnce() + 'static,
) -> Result<()> {
    // SAFETY: la vue est vivante et appartient à ce fil.
    unsafe {
        vue.webview()
            .cast::<ICoreWebView2_13>()?
            .Profile()?
            .cast::<ICoreWebView2Profile2>()?
            .ClearBrowsingDataInTimeRange(
                COREWEBVIEW2_BROWSING_DATA_KINDS_BROWSING_HISTORY,
                de as f64,
                a as f64,
                &ClearBrowsingDataCompletedHandler::create(Box::new(|_| {
                    fini();
                    Ok(())
                })),
            )
    }
}

/// Efface un profil : cookies, connexions, cache. Le moteur ferme toutes ses vues.
pub fn supprimer_profil(vue: &WebView) -> Result<()> {
    // SAFETY: la vue est vivante et appartient à ce fil.
    unsafe {
        vue.webview()
            .cast::<ICoreWebView2_13>()?
            .Profile()?
            .cast::<ICoreWebView2Profile8>()?
            .Delete()
    }
}

/// Une vue dont les données restent dans le profil de cet espace.
pub fn dans_le_profil<'a>(vue: WebViewBuilder<'a>, espace: &str) -> WebViewBuilder<'a> {
    let vue = vue.with_incognito(fichiers::prive());
    if espace == PERSONNEL {
        vue // le profil d'origine, d'avant les espaces
    } else {
        vue.with_profile_name(espace)
    }
}

/// La date locale, comme « 2026-12-27 ».
pub fn aujourd_hui() -> String {
    // SAFETY: simple lecture.
    let j = unsafe { GetLocalTime() };
    format!("{:04}-{:02}-{:02}", j.wYear, j.wMonth, j.wDay)
}

struct Poignee(*mut core::ffi::c_void);
impl Poignee {
    fn nouvelle(p: *mut core::ffi::c_void) -> io::Result<Self> {
        if p.is_null() {
            return Err(io::Error::last_os_error());
        }
        Ok(Self(p))
    }
}
impl Drop for Poignee {
    fn drop(&mut self) {
        // SAFETY: ouverte par WinHTTP et fermée une seule fois.
        _ = unsafe { WinHttpCloseHandle(self.0) };
    }
}

/// Télécharge un fichier en `https`, avec le proxy et les certificats de Windows.
/// `etag` : la version déjà reçue, ou vide.
pub fn telecharger(url: &str, etag: &str) -> io::Result<Reponse> {
    const MAX: usize = 100 * 1024 * 1024; // une extension passe déjà 30 Mo
    let adresse = url::Url::parse(url).map_err(io::Error::other)?;
    let hote = adresse
        .host_str()
        .filter(|_| adresse.scheme() == "https")
        .ok_or_else(|| io::Error::other("https seulement"))?;
    // SAFETY: les textes et tampons vivent pendant chaque appel ; `Poignee` ferme dans l'ordre inverse.
    unsafe {
        let session = Poignee::nouvelle(WinHttpOpen(
            w!("Mozilla/5.0"),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            None,
            None,
            0,
        ))?;
        WinHttpSetTimeouts(session.0, 15_000, 15_000, 15_000, 30_000)?;
        let port = adresse.port().unwrap_or(443);
        let liaison = Poignee::nouvelle(WinHttpConnect(session.0, &HSTRING::from(hote), port, 0))?;
        let demande = Poignee::nouvelle(WinHttpOpenRequest(
            liaison.0,
            w!("GET"),
            &HSTRING::from(&adresse[url::Position::BeforePath..url::Position::AfterQuery]),
            None,
            None,
            std::ptr::null(),
            WINHTTP_FLAG_SECURE,
        ))?;
        // Pas « deflate » : WinHTTP refuse la forme qu'envoient certains serveurs, dont la météo.
        let gzip = WINHTTP_DECOMPRESSION_FLAG_GZIP.to_ne_bytes();
        WinHttpSetOption(Some(demande.0), WINHTTP_OPTION_DECOMPRESSION, Some(&gzip))?;
        let entetes: Option<Vec<u16>> = (!etag.is_empty() && !etag.contains(['\r', '\n']))
            .then(|| format!("If-None-Match: {etag}").encode_utf16().collect());
        WinHttpSendRequest(demande.0, entetes.as_deref(), None, 0, 0, 0)?;
        WinHttpReceiveResponse(demande.0, std::ptr::null_mut())?;

        let (mut etat, mut taille) = (0u32, 4u32);
        WinHttpQueryHeaders(
            demande.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            PCWSTR::null(),
            Some((&raw mut etat).cast()),
            &mut taille,
            std::ptr::null_mut(),
        )?;
        match etat {
            200 => {}
            304 if entetes.is_some() => return Ok(Reponse::Pareille),
            _ => return Err(io::Error::other(format!("{hote} : réponse {etat}"))),
        }
        let mut tampon = [0u16; 256];
        let mut taille = size_of_val(&tampon) as u32;
        let etag = WinHttpQueryHeaders(
            demande.0,
            WINHTTP_QUERY_ETAG,
            PCWSTR::null(),
            Some(tampon.as_mut_ptr().cast()),
            &mut taille,
            std::ptr::null_mut(),
        )
        .map(|()| String::from_utf16_lossy(&tampon[..taille as usize / 2]))
        .unwrap_or_default();

        let mut texte = Vec::new();
        let mut bloc = vec![0u8; 64 * 1024];
        loop {
            let mut lus = 0;
            WinHttpReadData(
                demande.0,
                bloc.as_mut_ptr().cast(),
                bloc.len() as u32,
                &mut lus,
            )?;
            if lus == 0 {
                return Ok(Reponse::Nouvelle { texte, etag });
            }
            texte.extend_from_slice(&bloc[..lus as usize]);
            if texte.len() > MAX {
                return Err(io::Error::other(format!("{hote} : fichier trop gros")));
            }
        }
    }
}

/// Une icône trop lourde est laissée de côté.
fn lire(flux: &IStream) -> Vec<u8> {
    const MAX: usize = 128 * 1024;
    let mut tout = Vec::new();
    let mut bloc = [0u8; 4096];
    loop {
        let mut lus = 0;
        // SAFETY: `bloc` et `lus` vivent pendant l'appel, et la taille donnée est celle de `bloc`.
        let etat =
            unsafe { flux.Read(bloc.as_mut_ptr().cast(), bloc.len() as u32, Some(&mut lus)) };
        if etat.is_err() || tout.len() + lus as usize > MAX {
            return Vec::new();
        }
        if lus == 0 {
            return tout;
        }
        tout.extend_from_slice(&bloc[..lus as usize]);
    }
}

fn adresse(page: &ICoreWebView2) -> Result<Signal> {
    let mut texte = PWSTR::null();
    let (mut retour, mut avance) = (BOOL::default(), BOOL::default());
    // SAFETY: `page` est vivante ; `take_pwstr` libère le texte.
    let adresse = unsafe {
        page.Source(&mut texte)?;
        page.CanGoBack(&mut retour)?;
        page.CanGoForward(&mut avance)?;
        take_pwstr(texte)
    };
    Ok(Signal::Adresse {
        adresse,
        retour: retour.as_bool(),
        avance: avance.as_bool(),
    })
}

/// `None` : l'état ne suffit pas à trancher. Les erreurs de certificat gardent la page du moteur.
fn fin(reussie: bool, etat: COREWEBVIEW2_WEB_ERROR_STATUS, http: i32) -> Option<Fin> {
    if reussie || http != 0 && etat != COREWEBVIEW2_WEB_ERROR_STATUS_CONNECTION_ABORTED {
        return Some(Fin::Affichee);
    }
    match etat {
        COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED
        | COREWEBVIEW2_WEB_ERROR_STATUS_CONNECTION_ABORTED => Some(Fin::Annulee),
        COREWEBVIEW2_WEB_ERROR_STATUS_HOST_NAME_NOT_RESOLVED => Some(Fin::Erreur("introuvable")),
        COREWEBVIEW2_WEB_ERROR_STATUS_DISCONNECTED => Some(Fin::Erreur("horsLigne")),
        COREWEBVIEW2_WEB_ERROR_STATUS_TIMEOUT => Some(Fin::Erreur("delai")),
        COREWEBVIEW2_WEB_ERROR_STATUS_CANNOT_CONNECT
        | COREWEBVIEW2_WEB_ERROR_STATUS_CONNECTION_RESET
        | COREWEBVIEW2_WEB_ERROR_STATUS_SERVER_UNREACHABLE => Some(Fin::Erreur("connexion")),
        COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN => None,
        _ => Some(Fin::Affichee),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn les_raccourcis_sont_reconnus() {
        let t = |c: char, ctrl, maj, alt| raccourci(c as u32, ctrl, maj, alt);
        assert_eq!(t('T', true, false, false), Some(Raccourci::Nouveau));
        assert_eq!(t('T', true, true, false), Some(Raccourci::Rouvrir));
        assert_eq!(t('W', true, false, false), Some(Raccourci::Fermer));
        assert_eq!(t('D', true, false, false), Some(Raccourci::Favori));
        assert_eq!(
            t('H', true, false, false),
            Some(Raccourci::Volet(Volet::Historique))
        );
        assert_eq!(
            t('J', true, false, false),
            Some(Raccourci::Volet(Volet::Telechargements))
        );
        assert_eq!(t('L', true, false, false), Some(Raccourci::Adresse));
        assert_eq!(t('R', true, false, false), Some(Raccourci::Recharger));
        assert_eq!(
            raccourci(0x74, false, false, false),
            Some(Raccourci::Recharger)
        );
        assert_eq!(
            raccourci(0x09, true, false, false),
            Some(Raccourci::OngletSuivant)
        );
        assert_eq!(
            raccourci(0x09, true, true, false),
            Some(Raccourci::OngletPrecedent)
        );
        assert_eq!(
            raccourci(0x22, true, true, false),
            Some(Raccourci::Decaler { en_avant: true })
        );
        assert_eq!(
            raccourci(0x25, false, false, true),
            Some(Raccourci::Precedent)
        );
        assert_eq!(
            raccourci(0x27, false, false, true),
            Some(Raccourci::Suivant)
        );
    }

    #[test]
    fn le_base64_vide_ou_faux_ne_rend_rien() {
        assert_eq!(de_base64("JVBERi0=").unwrap(), b"%PDF-");
        assert_eq!([de_base64(""), de_base64("é*")], [None, None]);
    }

    #[test]
    fn la_saisie_n_est_pas_prise_pour_un_raccourci() {
        assert_eq!(raccourci('T' as u32, false, false, false), None);
        assert_eq!(raccourci('T' as u32, true, false, true), None, "AltGr");
        assert_eq!(raccourci('W' as u32, true, true, false), None);
        assert_eq!(raccourci(0x25, false, false, false), None);
        assert_eq!(raccourci(0x25, true, false, false), None, "mot précédent");
        assert_eq!(raccourci(0x09, false, false, false), None);
    }

    #[test]
    fn les_avertissements_ne_sont_jamais_masques() {
        assert_eq!(fin(false, COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN, 0), None);
        assert_eq!(
            fin(false, COREWEBVIEW2_WEB_ERROR_STATUS_CERTIFICATE_EXPIRED, 0),
            Some(Fin::Affichee)
        );
        assert_eq!(
            fin(false, COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN, 404),
            Some(Fin::Affichee)
        );
        assert_eq!(
            fin(false, COREWEBVIEW2_WEB_ERROR_STATUS_CONNECTION_ABORTED, 200),
            Some(Fin::Annulee)
        );
    }
}
