use std::cell::Cell;
use std::future::Future;
use std::sync::Arc;
#[cfg(target_os = "ios")]
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

use common::errors::RendererLost;
use dispatch2::{DispatchQueue, MainThreadBound};
use objc2::MainThreadMarker;
use objc2::rc::Retained;
#[cfg(target_os = "ios")]
use objc2_ui_kit::{UIApplication, UIApplicationState};
use objc2_web_kit::WKContentRuleList;
use tauri::WebviewWindow;
use tauri::http::{Request, Response};
use tokio::sync::{mpsc, oneshot};
use tokio::time::{Instant, sleep, timeout, timeout_at};

use super::ArtifactProtocol;
use super::platform_block::apple::AppleBlock;
use super::preview_apple_event::PreviewAppleEvent;
use super::preview_apple_view::PreviewAppleView;

// Answers one request of the pictured page. It reads the disk, so it runs off the main thread.
pub(super) type PreviewServe =
    Arc<dyn Fn(Request<Vec<u8>>) -> Response<Vec<u8>> + Send + Sync + 'static>;

// True while Folium is not on the screen. iOS can start it in the background.
#[cfg(target_os = "ios")]
static AWAY: AtomicBool = AtomicBool::new(true);
// How often Folium left the screen.
#[cfg(target_os = "ios")]
static LEFT: AtomicU64 = AtomicU64::new(0);

// One picture of a page on iPhone and macOS, from its start to its end. Dropping it removes the
// view, also after a failure or a caller that stopped waiting. All of WebKit runs on the main
// thread.
pub(crate) struct PreviewApple {
    view: Option<Arc<MainThreadBound<PreviewAppleView>>>,
    events: mpsc::UnboundedReceiver<PreviewAppleEvent>,
    // The page of one picture is pictured only when its picture is there.
    whole: bool,
    deadline: Instant,
}

impl PreviewApple {
    // The page is pictured when it is loaded, or after this long.
    const LOAD: Duration = Duration::from_secs(20);
    const DRAW: Duration = Duration::from_millis(800);
    const ANSWER: Duration = Duration::from_secs(5);
    // All waits of one picture together. It is less than what `PreviewService` gives a renderer.
    const TOTAL: Duration = Duration::from_secs(26);

    #[cfg(target_os = "ios")]
    pub(crate) fn left() {
        LEFT.fetch_add(1, Ordering::SeqCst);
        AWAY.store(true, Ordering::SeqCst);
    }

    // iOS tells that the app comes to the screen while its state is still the background.
    #[cfg(target_os = "ios")]
    pub(crate) fn entered() {
        AWAY.store(false, Ordering::SeqCst);
    }

    // The app started or has the focus. A window gets the focus also in a start in the
    // background, so the state of the app decides. True when Folium counted as away until now.
    #[cfg(target_os = "ios")]
    pub(crate) fn shown() -> bool {
        let Some(mtm) = MainThreadMarker::new() else {
            return false;
        };
        if UIApplication::sharedApplication(mtm).applicationState()
            == UIApplicationState::Background
        {
            return false;
        }
        AWAY.swap(false, Ordering::SeqCst)
    }

    #[cfg(target_os = "ios")]
    pub(crate) fn ready() -> bool {
        !AWAY.load(Ordering::SeqCst)
    }

    // The page at `url` as a JPEG picture. A picture that got no answer in time, or during
    // which Folium left the screen, counts as a lost renderer, so the page is tried again.
    pub(super) async fn render(
        app: &WebviewWindow,
        url: &str,
        serve: PreviewServe,
    ) -> Result<Vec<u8>, anyhow::Error> {
        #[cfg(target_os = "ios")]
        let left = LEFT.load(Ordering::SeqCst);
        let taken = timeout(Self::TOTAL, async {
            Self::open(app, url, serve).await?.picture().await
        })
        .await
        .unwrap_or_else(|_| Err(RendererLost.into()));
        #[cfg(target_os = "ios")]
        if taken.is_err() && LEFT.load(Ordering::SeqCst) != left {
            return Err(RendererLost.into());
        }
        taken
    }

    // Loads `url` in a view of its own, after the network rules are there.
    async fn open(
        app: &WebviewWindow,
        url: &str,
        serve: PreviewServe,
    ) -> Result<Self, anyhow::Error> {
        let rules = Self::rules().await?;
        let (events, heard) = mpsc::unbounded_channel();
        let (done, made) = oneshot::channel();
        let page = url.to_string();
        app.with_webview(move |webview| {
            let Some(mtm) = MainThreadMarker::new() else {
                return;
            };
            let view =
                PreviewAppleView::open(mtm, webview.inner(), rules.get(mtm), &page, serve, events);
            // A view that nobody waits for any more is removed here, on the main thread.
            let _ = done.send(view.map(|view| MainThreadBound::new(view, mtm)));
        })?;
        let view = timeout(Self::ANSWER, made)
            .await
            .map_err(|_| RendererLost)???;
        // Counted from here, so that a busy main thread does not eat the time of the load.
        let deadline = Instant::now() + Self::LOAD;
        Ok(Self {
            view: Some(Arc::new(view)),
            events: heard,
            whole: url.ends_with(ArtifactProtocol::COPY_PAGE),
            deadline,
        })
    }

    async fn picture(mut self) -> Result<Vec<u8>, anyhow::Error> {
        let finished = match timeout_at(self.deadline, self.events.recv()).await {
            Ok(Some(PreviewAppleEvent::Loaded)) => true,
            Ok(Some(PreviewAppleEvent::Failed)) => anyhow::bail!("the page did not load"),
            Ok(Some(PreviewAppleEvent::Lost) | None) => return Err(RendererLost.into()),
            Err(_) if self.whole => anyhow::bail!("the picture did not load"),
            Err(_) => false,
        };
        let view = self
            .view
            .clone()
            .ok_or_else(|| anyhow::anyhow!("the view is gone"))?;
        let events = &mut self.events;
        tokio::select! {
            taken = Self::take(view, finished) => match taken {
                Ok(picture) => Ok(picture),
                Err(e) => {
                    // A process that ends fails what waits for it first, and tells of its end
                    // in the same turn of the main thread.
                    Self::ask(|_, done| {
                        let _ = done.send(());
                    })
                    .await?;
                    while let Ok(event) = events.try_recv() {
                        if matches!(event, PreviewAppleEvent::Lost) {
                            return Err(RendererLost.into());
                        }
                    }
                    Err(e)
                }
            },
            () = Self::lost(events) => Err(RendererLost.into()),
        }
    }

    async fn take(
        view: Arc<MainThreadBound<PreviewAppleView>>,
        finished: bool,
    ) -> Result<Vec<u8>, anyhow::Error> {
        sleep(Self::DRAW).await;
        // A page that did not finish and shows nothing gives a failure, not an empty picture.
        // A page whose scripts hold its process gives no answer at all.
        if !finished {
            let asked = view.clone();
            let shows = Self::ask(move |mtm, done| asked.get(mtm).shows_something(done)).await?;
            if !shows {
                anyhow::bail!("the page did not finish and shows nothing");
            }
        }
        Self::ask(move |mtm, done| view.get(mtm).snapshot(mtm, done))
            .await?
            .ok_or_else(|| anyhow::anyhow!("the webview gave no picture"))
    }

    // Returns when the process of the page ended.
    async fn lost(events: &mut mpsc::UnboundedReceiver<PreviewAppleEvent>) {
        while let Some(event) = events.recv().await {
            if matches!(event, PreviewAppleEvent::Lost) {
                return;
            }
        }
    }

    // The rule list that blocks the network. It is closed for this page always.
    async fn rules() -> Result<MainThreadBound<Retained<WKContentRuleList>>, anyhow::Error> {
        Self::ask(|mtm, done| {
            let done = Cell::new(Some(done));
            AppleBlock::compile(mtm, move |list| {
                // SAFETY: WebKit gives a list that lives through this call, or null.
                let list = unsafe { Retained::retain(list) };
                if let Some(done) = done.take() {
                    let _ = done.send(list.map(|list| MainThreadBound::new(list, mtm)));
                }
            });
        })
        .await?
        .ok_or_else(|| anyhow::anyhow!("the network rules did not compile"))
    }

    // Runs `job` on the main thread and waits for its answer. A job that drops the sender fails.
    fn ask<T: Send + 'static>(
        job: impl FnOnce(MainThreadMarker, Answer<T>) + Send + 'static,
    ) -> impl Future<Output = Result<T, anyhow::Error>> + Send {
        let (done, answer) = oneshot::channel();
        DispatchQueue::main().exec_async(move || {
            if let Some(mtm) = MainThreadMarker::new() {
                job(mtm, done);
            }
        });
        async move {
            Ok(timeout(Self::ANSWER, answer)
                .await
                .map_err(|_| RendererLost)??)
        }
    }
}

// Where a job of the main thread puts its answer.
pub(super) type Answer<T> = oneshot::Sender<T>;

impl Drop for PreviewApple {
    fn drop(&mut self) {
        // Handed to the main thread with no wait, so that no thread blocks on it here.
        if let Some(view) = self.view.take() {
            DispatchQueue::main().exec_async(move || drop(view));
        }
    }
}
