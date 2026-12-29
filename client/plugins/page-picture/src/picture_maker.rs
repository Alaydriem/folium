use tauri::Runtime;
use tauri::plugin::PluginHandle;
use tauri::plugin::mobile::PluginInvokeError;

use crate::take_request::TakeRequest;
use crate::taken_picture::TakenPicture;

// Asks the Kotlin side for the picture of one page.
pub struct PictureMaker<R: Runtime> {
    kotlin: PluginHandle<R>,
}

impl<R: Runtime> PictureMaker<R> {
    // The code of a failure that is not the fault of the page.
    const LOST: &str = "lost";

    pub(crate) fn new(kotlin: PluginHandle<R>) -> Self {
        Self { kotlin }
    }

    // The JPEG as base64. `frame_script` runs in the page before its own scripts.
    pub async fn take(&self, url: &str, frame_script: &str) -> Result<String, PluginInvokeError> {
        let request = TakeRequest {
            url: url.to_string(),
            frame_script: frame_script.to_string(),
        };
        self.kotlin
            .run_mobile_plugin_async::<TakenPicture>("take", request)
            .await
            .map(|taken| taken.picture)
    }

    // True when the process of the pictures ended, so that the page can be tried again.
    pub fn lost(error: &PluginInvokeError) -> bool {
        matches!(
            error,
            PluginInvokeError::InvokeRejected(answer) if answer.code.as_deref() == Some(Self::LOST)
        )
    }
}
