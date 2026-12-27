//! Ouvre `page.html` dans le moteur du système et écrit ses résultats dans la console.
//! Avec `--quitter`, se ferme dès que les résultats sont là (ou après 55 s, en erreur).

use std::borrow::Cow;
use std::time::{Duration, Instant};

use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::window::WindowBuilder;
use wry::WebViewBuilder;
use wry::http::{Request, Response};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let quitter = std::env::args().any(|a| a == "--quitter");
    let limite = Instant::now() + Duration::from_secs(55);
    let boucle = EventLoopBuilder::<String>::with_user_event().build();
    let proxy = boucle.create_proxy();
    let fenetre = WindowBuilder::new().with_title("Hivora Browser : essai du moteur").build(&boucle)?;
    println!("moteur : {}", wry::webview_version()?);

    // Un protocole à nous plutôt que du HTML brut : les protections vidéo exigent une origine sûre.
    let _vue = WebViewBuilder::new()
        .with_custom_protocol("essai".into(), |_, _| {
            Response::builder()
                .header("Content-Type", "text/html; charset=utf-8")
                .body(Cow::from(include_bytes!("page.html").as_slice()))
                .expect("réponse fixe valide")
        })
        .with_ipc_handler(move |r: Request<String>| {
            let _ = proxy.send_event(r.into_body());
        })
        .with_url("essai://localhost/")
        .build(&fenetre)?;

    boucle.run(move |evenement, _, suite| {
        *suite = if quitter { ControlFlow::WaitUntil(limite) } else { ControlFlow::Wait };
        match evenement {
            Event::UserEvent(texte) => {
                println!("{texte}");
                if quitter {
                    *suite = ControlFlow::Exit;
                }
            }
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => *suite = ControlFlow::Exit,
            _ if quitter && Instant::now() >= limite => {
                eprintln!("aucun résultat après 55 s");
                *suite = ControlFlow::ExitWithCode(1);
            }
            _ => {}
        }
    });
}
