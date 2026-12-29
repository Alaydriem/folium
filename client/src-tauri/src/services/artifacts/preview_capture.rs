use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tokio::sync::{mpsc, oneshot};
use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_8;
use windows_core::{HSTRING, Interface};

use super::ArtifactProtocol;

// One preview window, from its start to its end. Dropping it closes the window, also after a
// hang, a crash or a caller that stopped waiting.
pub(super) struct PreviewCapture {
    window: WebviewWindow,
    page: Url,
    loaded: mpsc::Receiver<()>,
}

impl PreviewCapture {
    const WIDTH: u32 = 1400;
    const HEIGHT: u32 = 900;

    // The picture is this much smaller than the page: 560 by 360.
    const SCALE: f64 = 0.4;

    // The page is pictured when it is loaded and has had a moment to draw, or after this long.
    const IDLE: Duration = Duration::from_secs(4);
    // The page of one picture is pictured only with its picture, however long a large file takes.
    const WHOLE: Duration = Duration::from_secs(20);
    const DRAW: Duration = Duration::from_millis(800);
    const ANSWER: Duration = Duration::from_secs(5);

    // Ends a preview window. Closing a webview waits on another process and takes the messages of
    // other programs meanwhile. Left to the end of the window, it closes while the runtime holds
    // its list of windows, and a message that asks for that list ends the app. So the webview is
    // closed first: the close at the end of the window then has nothing to do.
    pub(super) fn end(window: &WebviewWindow) {
        let _ = window.with_webview(|webview| {
            let _ = unsafe { webview.controller().Close() };
        });
        let _ = window.destroy();
    }

    pub(super) fn open(
        handle: &AppHandle,
        label: String,
        url: &str,
    ) -> Result<Self, anyhow::Error> {
        let page: Url = url.parse()?;
        let arguments = handle
            .config()
            .app
            .windows
            .iter()
            .find(|window| window.label == "main")
            .and_then(|window| window.additional_browser_args.clone());
        let (finished, loaded) = mpsc::channel(1);
        let (wanted, target) = (page.clone(), page.clone());
        let blank: Url = "about:blank".parse()?;
        let data = handle.path().app_cache_dir()?.join("preview_webview");
        let mut builder =
            WebviewWindowBuilder::new(handle, label, WebviewUrl::External(blank.clone()))
                .title("Folium preview")
                .visible(false)
                .focused(false)
                .focusable(false)
                .skip_taskbar(true)
                .decorations(false)
                .inner_size(f64::from(Self::WIDTH), f64::from(Self::HEIGHT))
                // The page is at the top here, so no frame rule of the app holds it. This keeps
                // it on its page. The request can still be sent: only the dead proxy of the
                // browser arguments stops that.
                .on_navigation(move |to| *to == wanted || *to == blank)
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .on_download(|_, _| false)
                .on_page_load(move |_, load| {
                    if load.event() == PageLoadEvent::Finished && *load.url() == target {
                        let _ = finished.try_send(());
                    }
                });
        // A data folder of its own: the main window can be open to the network, and webviews
        // that share a folder must have the same arguments.
        builder = builder.data_directory(data);
        if let Some(arguments) = &arguments {
            builder = builder.additional_browser_args(arguments);
        }
        Ok(Self {
            window: builder.build()?,
            page,
            loaded,
        })
    }

    pub(super) async fn picture(mut self) -> Result<Vec<u8>, anyhow::Error> {
        self.prepare().await?;
        self.call(
            "Emulation.setDeviceMetricsOverride",
            serde_json::json!({
                "width": Self::WIDTH,
                "height": Self::HEIGHT,
                "deviceScaleFactor": 1,
                "mobile": false,
            }),
        )
        .await?;
        self.call(
            "Emulation.setScrollbarsHidden",
            serde_json::json!({ "hidden": true }),
        )
        .await?;
        self.window.navigate(self.page.clone())?;
        let started = tokio::time::Instant::now();
        let whole = self.page.path().ends_with(ArtifactProtocol::COPY_PAGE);
        let wait = if whole { Self::WHOLE } else { Self::IDLE };
        if tokio::time::timeout(wait, self.loaded.recv()).await.is_ok() {
            tokio::time::sleep(Self::DRAW.min(wait.saturating_sub(started.elapsed()))).await;
        } else if whole {
            anyhow::bail!("the picture did not load");
        }
        let answer = self
            .call(
                "Page.captureScreenshot",
                serde_json::json!({
                    "format": "jpeg",
                    "quality": 80,
                    "clip": {
                        "x": 0,
                        "y": 0,
                        "width": Self::WIDTH,
                        "height": Self::HEIGHT,
                        "scale": Self::SCALE,
                    },
                }),
            )
            .await?;
        let answer: serde_json::Value = serde_json::from_str(&answer)?;
        let data = answer["data"]
            .as_str()
            .ok_or_else(|| anyhow::anyhow!("the webview gave no picture"))?;
        Ok(STANDARD.decode(data)?)
    }

    // Silences the webview and lets it draw while its window stays hidden. Both happen before
    // the page is there.
    async fn prepare(&self) -> Result<(), anyhow::Error> {
        let (done, prepared) = oneshot::channel();
        self.window.with_webview(move |webview| {
            let controller = webview.controller();
            let muted = unsafe {
                controller
                    .CoreWebView2()
                    .and_then(|core| core.cast::<ICoreWebView2_8>())
                    .and_then(|core| core.SetIsMuted(true))
                    .and_then(|()| controller.SetIsVisible(true))
            };
            let _ = done.send(muted);
        })?;
        tokio::time::timeout(Self::ANSWER, prepared).await???;
        Ok(())
    }

    // One call of the DevTools protocol, which the app can make with no debugging port.
    async fn call(
        &self,
        method: &'static str,
        parameters: serde_json::Value,
    ) -> Result<String, anyhow::Error> {
        let (done, answer) = oneshot::channel();
        let parameters = parameters.to_string();
        self.window.with_webview(move |webview| {
            let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(
                move |result, json| {
                    let _ = done.send(result.map(|()| json));
                    Ok(())
                },
            ));
            // A call that fails drops the handler, and the receiver then fails too.
            let _ = unsafe {
                webview.controller().CoreWebView2().and_then(|core| {
                    core.CallDevToolsProtocolMethod(
                        &HSTRING::from(method),
                        &HSTRING::from(parameters),
                        &handler,
                    )
                })
            };
        })?;
        Ok(tokio::time::timeout(Self::ANSWER, answer).await???)
    }
}

impl Drop for PreviewCapture {
    fn drop(&mut self) {
        Self::end(&self.window);
    }
}
