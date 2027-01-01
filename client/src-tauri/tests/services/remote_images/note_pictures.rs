use std::collections::HashMap;
use std::sync::Arc;

use common::structs::AppSettings;
use folium_lib::services::remote_images::{NotePictures, RemoteImageService};

use super::names::Names;
use super::reply::Reply;
use super::web::{Asked, Web};
use crate::services::files::fixture::Fixture;
use crate::services::outside::soil_logger::SoilLogger;

// The web pictures of an outside file and of a notebook.
struct Shown {
    soil: SoilLogger,
    pictures: NotePictures<Names, Web>,
    asked: Asked,
}

impl Shown {
    const ADDRESS: &'static str = "https://pictures.example/a.svg";

    fn new() -> Self {
        let soil = SoilLogger::new(&[]);
        let asked = Asked::default();
        let web = Web {
            pages: HashMap::from([(
                Self::ADDRESS,
                Reply::Image("image/svg+xml", vec![b"<svg/>".to_vec()]),
            )]),
            asked: asked.clone(),
            open: Arc::default(),
            most: Arc::default(),
        };
        let names = Names(HashMap::from([("pictures.example", vec!["93.184.215.14"])]));
        let web = Arc::new(RemoteImageService::with(names, web));
        Self {
            pictures: NotePictures::new(soil.base.repos.clone(), web),
            soil,
            asked,
        }
    }

    async fn external(&self, on: bool) {
        let settings = AppSettings {
            external_content: on,
            ..AppSettings::default()
        };
        let repos = &self.soil.base.repos;
        repos.set_app_settings(settings).await.unwrap();
    }
}

#[tokio::test]
async fn an_outside_file_asks_nothing_of_the_web_while_the_setting_is_off() {
    let shown = Shown::new();
    shown.external(false).await;

    let refused = shown.pictures.load(&shown.soil.id, Shown::ADDRESS).await;

    assert_eq!(
        refused.unwrap_err().to_string(),
        "Web pictures are off for files outside a notebook"
    );
    assert!(shown.asked.lock().is_empty());
}

#[tokio::test]
async fn an_outside_file_shows_web_pictures_when_the_setting_is_on() {
    let shown = Shown::new();
    shown.external(true).await;

    let loaded = shown.pictures.load(&shown.soil.id, Shown::ADDRESS).await;

    assert_eq!(loaded.unwrap(), "data:image/svg+xml;base64,PHN2Zy8+");
}

#[tokio::test]
async fn a_notebook_shows_web_pictures_with_the_setting_on_or_off() {
    let shown = Shown::new();
    for on in [false, true] {
        shown.external(on).await;
        let loaded = shown.pictures.load(Fixture::REPO, Shown::ADDRESS).await;
        assert!(loaded.is_ok(), "{on}");
    }
}
