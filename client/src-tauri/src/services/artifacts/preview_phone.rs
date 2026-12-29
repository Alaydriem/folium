use std::fs::File;
use std::io::Write;
use std::os::fd::{FromRawFd, OwnedFd};
use std::panic::{self, AssertUnwindSafe};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use common::errors::RendererLost;
use jni::JNIEnv;
use jni::objects::{JObject, JObjectArray, JString};
use jni::sys::jint;
use tauri::http::{Request, Response, StatusCode};
use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_curia::curia;
use tauri_plugin_page_picture::PictureMaker;

use super::ArtifactGuard;
use crate::app_state::AppState;

// The app whose protocol answers the process of the pictures.
static APP: OnceLock<AppHandle> = OnceLock::new();
// True while Folium is not on the screen.
static AWAY: AtomicBool = AtomicBool::new(false);

// The Android side of the library pictures. The page is drawn in a process of its own, which
// does not load Rust: it gets each file of the page from here.
pub(crate) struct PreviewPhone;

impl PreviewPhone {
    pub(crate) fn serve_from(handle: AppHandle) {
        let _ = APP.set(handle);
    }

    pub(crate) fn on_screen(shown: bool) {
        AWAY.store(!shown, Ordering::SeqCst);
    }

    pub(crate) fn ready() -> bool {
        !AWAY.load(Ordering::SeqCst)
    }

    // The page at `url` as a JPEG picture.
    pub(crate) async fn render(handle: &AppHandle, url: &str) -> Result<Vec<u8>, anyhow::Error> {
        let maker = handle
            .try_state::<PictureMaker<Wry>>()
            .ok_or_else(|| anyhow::anyhow!("no maker of pictures"))?;
        match maker.take(url, ArtifactGuard::FRAME_SCRIPT).await {
            Ok(picture) => Ok(STANDARD.decode(picture)?),
            Err(e) if PictureMaker::<Wry>::lost(&e) => Err(RendererLost.into()),
            Err(e) => Err(e.into()),
        }
    }

    fn answer(method: &str, url: &str) -> Response<Vec<u8>> {
        let request = Request::builder().method(method).uri(url).body(Vec::new());
        let state = APP.get().and_then(|handle| handle.try_state::<AppState>());
        match (request, state) {
            (Ok(request), Some(state)) => state.artifacts.serve(&request),
            _ => {
                let mut refused = Response::new(Vec::new());
                *refused.status_mut() = StatusCode::NOT_FOUND;
                refused
            }
        }
    }

    // The head of an answer that could not be made.
    fn broken() -> Vec<String> {
        vec![StatusCode::INTERNAL_SERVER_ERROR.as_u16().to_string()]
    }

    // The status, then each header name and its value. The body is written into `body` on a
    // thread of its own, because the reader takes it only after this returns.
    fn send(method: &str, url: &str, body: File) -> Vec<String> {
        let response = Self::answer(method, url);
        let mut head = vec![response.status().as_u16().to_string()];
        for (name, value) in response.headers() {
            if let Ok(value) = value.to_str() {
                head.extend([name.as_str().to_string(), value.to_string()]);
            }
        }
        let bytes = response.into_body();
        let written = std::thread::Builder::new().spawn(move || {
            let mut body = body;
            // A page that is gone reads no more.
            let _ = body.write_all(&bytes);
        });
        match written {
            Ok(_) => head,
            Err(e) => {
                curia::error!("a file of a preview was not given", { "error": e.to_string() });
                Self::broken()
            }
        }
    }

    fn strings<'local>(
        env: &mut JNIEnv<'local>,
        texts: &[String],
    ) -> Result<JObjectArray<'local>, jni::errors::Error> {
        let size = jint::try_from(texts.len()).unwrap_or(0);
        let array = env.new_object_array(size, "java/lang/String", JObject::null())?;
        for (at, text) in (0..size).zip(texts) {
            let text = env.new_string(text)?;
            env.set_object_array_element(&array, at, &text)?;
            env.delete_local_ref(text)?;
        }
        Ok(array)
    }

    #[unsafe(no_mangle)]
    #[allow(non_snake_case)]
    pub extern "system" fn Java_com_alaydriem_folium_pictures_PageFiles_nativeServe<'local>(
        mut env: JNIEnv<'local>,
        _files: JObject<'local>,
        method: JString<'local>,
        url: JString<'local>,
        body: jint,
    ) -> JObjectArray<'local> {
        // SAFETY: Kotlin detached this descriptor, so only this side closes it.
        let body = File::from(unsafe { OwnedFd::from_raw_fd(body) });
        // A panic that leaves this function would end Folium.
        let head = panic::catch_unwind(AssertUnwindSafe(|| {
            let method: String = env.get_string(&method).map(Into::into).unwrap_or_default();
            let url: String = env.get_string(&url).map(Into::into).unwrap_or_default();
            Self::send(&method, &url, body)
        }))
        .unwrap_or_else(|_| Self::broken());
        panic::catch_unwind(AssertUnwindSafe(|| {
            Self::strings(&mut env, &head).unwrap_or_else(|e| {
                curia::error!("a file of a preview was not given", { "error": e.to_string() });
                let _ = env.exception_clear();
                JObjectArray::default()
            })
        }))
        .unwrap_or_default()
    }
}
