use tauri::Runtime;
use tauri::plugin::{Builder, TauriPlugin};

#[cfg(target_os = "android")]
mod picture_maker;
#[cfg(target_os = "android")]
mod take_request;
#[cfg(target_os = "android")]
mod taken_picture;

#[cfg(target_os = "android")]
pub use picture_maker::PictureMaker;

// Brings the Kotlin code into the Android project. The app asks it for pictures through
// `PictureMaker`, which is in the app's state.
pub struct PagePicture;

impl PagePicture {
    pub fn init<R: Runtime>() -> TauriPlugin<R> {
        Builder::new("page-picture")
            .setup(|_app, _api| {
                #[cfg(target_os = "android")]
                {
                    use tauri::Manager;
                    let kotlin = _api.register_android_plugin(
                        "com.alaydriem.folium.pictures",
                        "PicturePlugin",
                    )?;
                    _app.manage(PictureMaker::new(kotlin));
                }
                Ok(())
            })
            .build()
    }
}
