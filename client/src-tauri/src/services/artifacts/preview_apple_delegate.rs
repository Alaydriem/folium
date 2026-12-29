use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::panic::{self, AssertUnwindSafe};

use block2::DynBlock;
use dispatch2::{DispatchQueue, GlobalQueueIdentifier, MainThreadBound};
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, ProtocolObject};
use objc2::{
    AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly, Message, define_class, exception,
    msg_send,
};
use objc2_foundation::{
    NSData, NSError, NSHTTPURLResponse, NSMutableDictionary, NSObject, NSObjectProtocol, NSString,
};
use objc2_web_kit::{
    WKMediaCaptureType, WKNavigationAction, WKNavigationActionPolicy, WKNavigationResponse,
    WKNavigationResponsePolicy, WKPermissionDecision, WKURLSchemeHandler, WKURLSchemeTask,
};
use tauri::http::{Request, Response, StatusCode};
use tokio::sync::mpsc;

use super::preview_apple::PreviewServe;
use super::preview_apple_event::PreviewAppleEvent;
use super::preview_apple_state::PreviewAppleState;

define_class!(
    // Answers the artifact protocol of one pictured page, and keeps that page where it is.
    // SAFETY: NSObject asks nothing of a subclass, and this class has no Drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = PreviewAppleState]
    pub(super) struct PreviewAppleDelegate;

    // SAFETY: NSObjectProtocol asks nothing more.
    unsafe impl NSObjectProtocol for PreviewAppleDelegate {}

    // SAFETY: the methods have the signatures of the protocol.
    unsafe impl WKURLSchemeHandler for PreviewAppleDelegate {
        #[unsafe(method(webView:startURLSchemeTask:))]
        fn start(&self, _view: &AnyObject, task: &ProtocolObject<dyn WKURLSchemeTask>) {
            self.serve(task);
        }

        // A task that stopped takes no answer: an answer to it ends the app.
        #[unsafe(method(webView:stopURLSchemeTask:))]
        fn stop(&self, _view: &AnyObject, task: &ProtocolObject<dyn WKURLSchemeTask>) {
            self.ivars()
                .tasks
                .borrow_mut()
                .retain(|_, held| !std::ptr::addr_eq(&**held, task));
        }
    }

    // The navigation and the interface delegate.
    impl PreviewAppleDelegate {
        // The view itself shows only the page. A frame may be empty or hold a file of the
        // artifact, under the same rules. No new window and no other address.
        #[unsafe(method(webView:decidePolicyForNavigationAction:decisionHandler:))]
        fn navigation(
            &self,
            _view: &AnyObject,
            action: &WKNavigationAction,
            decide: &DynBlock<dyn Fn(WKNavigationActionPolicy)>,
        ) {
            // SAFETY: read on the main thread.
            let (main, address) = unsafe {
                (
                    action.targetFrame().map(|frame| frame.isMainFrame()),
                    action.request().URL().and_then(|url| url.absoluteString()),
                )
            };
            let allowed = match (main, address) {
                (Some(main), Some(address)) => self.allows(main, &address.to_string()),
                _ => false,
            };
            decide.call((if allowed {
                WKNavigationActionPolicy::Allow
            } else {
                WKNavigationActionPolicy::Cancel
            },));
        }

        // What cannot be shown would be a download.
        #[unsafe(method(webView:decidePolicyForNavigationResponse:decisionHandler:))]
        fn response(
            &self,
            _view: &AnyObject,
            response: &WKNavigationResponse,
            decide: &DynBlock<dyn Fn(WKNavigationResponsePolicy)>,
        ) {
            // SAFETY: read on the main thread.
            let shown = unsafe { response.canShowMIMEType() };
            decide.call((if shown {
                WKNavigationResponsePolicy::Allow
            } else {
                WKNavigationResponsePolicy::Cancel
            },));
        }

        #[unsafe(method(webView:didFinishNavigation:))]
        fn finished(&self, _view: &AnyObject, _navigation: Option<&AnyObject>) {
            self.tell(PreviewAppleEvent::Loaded);
        }

        #[unsafe(method(webView:didFailNavigation:withError:))]
        fn failed(&self, _view: &AnyObject, _navigation: Option<&AnyObject>, _error: &NSError) {
            self.tell(PreviewAppleEvent::Failed);
        }

        #[unsafe(method(webView:didFailProvisionalNavigation:withError:))]
        fn refused(&self, _view: &AnyObject, _navigation: Option<&AnyObject>, _error: &NSError) {
            self.tell(PreviewAppleEvent::Failed);
        }

        #[unsafe(method(webViewWebContentProcessDidTerminate:))]
        fn ended(&self, _view: &AnyObject) {
            self.tell(PreviewAppleEvent::Lost);
        }

        // No camera and no microphone.
        #[unsafe(method(webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:))]
        fn capture(
            &self,
            _view: &AnyObject,
            _origin: &AnyObject,
            _frame: &AnyObject,
            _kind: WKMediaCaptureType,
            decide: &DynBlock<dyn Fn(WKPermissionDecision)>,
        ) {
            decide.call((WKPermissionDecision::Deny,));
        }
    }
);

impl PreviewAppleDelegate {
    pub(super) fn new(
        mtm: MainThreadMarker,
        page: String,
        serve: PreviewServe,
        events: mpsc::UnboundedSender<PreviewAppleEvent>,
    ) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(PreviewAppleState {
            page,
            serve,
            events,
            tasks: RefCell::new(HashMap::new()),
            count: Cell::new(0),
        });
        // SAFETY: the initializer of NSObject.
        unsafe { msg_send![super(this), init] }
    }

    // Answers nothing from here on.
    pub(super) fn close(&self) {
        self.ivars().tasks.borrow_mut().clear();
    }

    fn allows(&self, main: bool, address: &str) -> bool {
        let page = self.ivars().page.as_str();
        if main {
            return address == page;
        }
        // The files of the artifact are those below the folder of the page.
        let folder = page.rfind('/').map(|end| &page[..=end]);
        matches!(address, "about:blank" | "about:srcdoc")
            || folder.is_some_and(|folder| address.starts_with(folder))
    }

    fn tell(&self, event: PreviewAppleEvent) {
        // Nobody listens after the picture was given up.
        let _ = self.ivars().events.send(event);
    }

    // Reads the file off the main thread, and gives the answer back on it.
    fn serve(&self, task: &ProtocolObject<dyn WKURLSchemeTask>) {
        // SAFETY: read on the main thread from a task that runs.
        let (method, address) = unsafe {
            let request = task.request();
            (
                request.HTTPMethod(),
                request.URL().and_then(|url| url.absoluteString()),
            )
        };
        let method = method.map_or_else(|| "GET".to_string(), |method| method.to_string());
        let request = address.and_then(|address| {
            Request::builder()
                .method(method.as_str())
                .uri(address.to_string())
                .body(Vec::new())
                .ok()
        });
        let id = self.ivars().count.get();
        self.ivars().count.set(id + 1);
        self.ivars().tasks.borrow_mut().insert(id, task.retain());
        let Some(request) = request else {
            self.answer(id, Self::empty(StatusCode::NOT_FOUND));
            return;
        };
        let serve = self.ivars().serve.clone();
        let mtm = self.mtm();
        let delegate = MainThreadBound::new(self.retain(), mtm);
        DispatchQueue::global_queue(GlobalQueueIdentifier::Priority(
            dispatch2::DispatchQueueGlobalPriority::Default,
        ))
        .exec_async(move || {
            // A panic that leaves this thread would end Folium.
            let response = panic::catch_unwind(AssertUnwindSafe(|| serve(request)))
                .unwrap_or_else(|_| Self::empty(StatusCode::INTERNAL_SERVER_ERROR));
            DispatchQueue::main().exec_async(move || {
                if let Some(mtm) = MainThreadMarker::new() {
                    delegate.get(mtm).answer(id, response);
                }
            });
        });
    }

    fn empty(status: StatusCode) -> Response<Vec<u8>> {
        let mut response = Response::new(Vec::new());
        *response.status_mut() = status;
        response
    }

    fn answer(&self, id: u64, response: Response<Vec<u8>>) {
        let task = self.ivars().tasks.borrow_mut().remove(&id);
        let Some(task) = task else {
            return;
        };
        // SAFETY: the task is still in the list, so it was not stopped, and a stop comes only on
        // this thread.
        unsafe {
            let Some(url) = task.request().URL() else {
                return;
            };
            let headers = NSMutableDictionary::<NSString, NSString>::new();
            for (name, value) in response.headers() {
                if let Ok(value) = value.to_str() {
                    headers.insert(
                        &*NSString::from_str(name.as_str()),
                        &*NSString::from_str(value),
                    );
                }
            }
            let Some(head) = NSHTTPURLResponse::initWithURL_statusCode_HTTPVersion_headerFields(
                NSHTTPURLResponse::alloc(),
                &url,
                response.status().as_u16() as isize,
                Some(&NSString::from_str("HTTP/1.1")),
                Some(&headers),
            ) else {
                return;
            };
            // A task that WebKit gave up raises an exception, which would end Folium.
            let data = NSData::with_bytes(response.body());
            let _ = exception::catch(AssertUnwindSafe(|| task.didReceiveResponse(&head)))
                .and_then(|()| exception::catch(AssertUnwindSafe(|| task.didReceiveData(&data))))
                .and_then(|()| exception::catch(AssertUnwindSafe(|| task.didFinish())));
        }
    }
}
