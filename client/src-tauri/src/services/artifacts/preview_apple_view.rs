use std::cell::Cell;
use std::ffi::c_void;

use block2::RcBlock;
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyObject, ProtocolObject};
#[cfg(target_os = "macos")]
use objc2::sel;
use objc2::{MainThreadMarker, MainThreadOnly, class, msg_send};
use objc2_foundation::{NSError, NSNumber, NSPoint, NSRect, NSSize, NSString, NSURL, NSURLRequest};
use objc2_web_kit::{
    WKAudiovisualMediaTypes, WKContentRuleList, WKSnapshotConfiguration, WKUserContentController,
    WKUserScript, WKUserScriptInjectionTime, WKWebViewConfiguration, WKWebsiteDataStore,
};
use tokio::sync::mpsc;

#[cfg(target_os = "ios")]
use objc2_web_kit::WKContentMode;

#[cfg(target_os = "macos")]
use objc2_app_kit::{
    NSBackingStoreType, NSBitmapImageFileType, NSBitmapImageRep, NSImage, NSImageCompressionFactor,
    NSView, NSWindow, NSWindowCollectionBehavior, NSWindowStyleMask,
};
#[cfg(target_os = "macos")]
use objc2_foundation::NSDictionary;
#[cfg(target_os = "ios")]
use objc2_ui_kit::{
    NSObjectUIAccessibility, UIImage, UIScrollView, UIScrollViewContentInsetAdjustmentBehavior,
    UITraitEnvironment, UIView,
};

use super::ArtifactGuard;
use super::preview_apple::{Answer, PreviewServe};
use super::preview_apple_delegate::PreviewAppleDelegate;
use super::preview_apple_event::PreviewAppleEvent;

#[cfg(target_os = "ios")]
type PlatformView = UIView;
#[cfg(target_os = "macos")]
type PlatformView = NSView;
#[cfg(target_os = "ios")]
type PlatformImage = UIImage;
#[cfg(target_os = "macos")]
type PlatformImage = NSImage;

// The webview of one picture, which shares nothing with the webview of the app. It has no script
// message handler and no file access, keeps no data, and loads only the artifact protocol. The
// view is made and driven with messages, because the bindings name no `WKWebView` class on iOS.
pub(super) struct PreviewAppleView {
    view: Retained<PlatformView>,
    // The view holds its delegates weakly.
    delegate: Retained<PreviewAppleDelegate>,
    // Outside every screen and behind all windows. A view draws only in a window.
    #[cfg(target_os = "macos")]
    window: Retained<NSWindow>,
    // The pixels of one point where the view draws.
    scale: f64,
}

impl PreviewAppleView {
    const WIDTH: f64 = 1400.0;
    const HEIGHT: f64 = 900.0;
    const PICTURE_WIDTH: f64 = 560.0;
    const QUALITY: f64 = 0.8;
    // Where the window is on macOS: far left of and below every screen.
    #[cfg(target_os = "macos")]
    const OUTSIDE: f64 = -20000.0;

    // Whether there is anything to see in a page that did not finish.
    const SHOWS: &str = "!!(document.body && (document.body.firstElementChild \
         || document.body.textContent.trim()))";

    #[cfg_attr(target_os = "macos", allow(unused_variables))]
    pub(super) fn open(
        mtm: MainThreadMarker,
        app_view: *mut c_void,
        rules: &WKContentRuleList,
        url: &str,
        serve: PreviewServe,
        events: mpsc::UnboundedSender<PreviewAppleEvent>,
    ) -> Result<Self, anyhow::Error> {
        let address = NSURL::URLWithString(&NSString::from_str(url))
            .ok_or_else(|| anyhow::anyhow!("the address of the page is not one"))?;
        let page = address
            .absoluteString()
            .ok_or_else(|| anyhow::anyhow!("the address of the page is not one"))?;
        // The window of the app holds its view, and this one goes below it.
        #[cfg(target_os = "ios")]
        let (below, scale) = {
            // SAFETY: the pointer is the webview of the app, which is a view and is alive.
            let app_view = unsafe { (app_view as *const UIView).as_ref() }
                .ok_or_else(|| anyhow::anyhow!("the app has no view"))?;
            let below = app_view
                .superview()
                .ok_or_else(|| anyhow::anyhow!("the app has no window"))?;
            // SAFETY: read on the main thread.
            let scale = unsafe { below.traitCollection().displayScale() };
            (below, scale.max(1.0))
        };

        let delegate = PreviewAppleDelegate::new(mtm, page.to_string(), serve, events);
        // SAFETY: all on the main thread, with objects that are alive.
        let configuration = unsafe {
            let configuration = WKWebViewConfiguration::new(mtm);
            let content = WKUserContentController::new(mtm);
            content.addContentRuleList(rules);
            let script = WKUserScript::initWithSource_injectionTime_forMainFrameOnly(
                WKUserScript::alloc(mtm),
                &NSString::from_str(ArtifactGuard::FRAME_SCRIPT),
                WKUserScriptInjectionTime::AtDocumentStart,
                false,
            );
            content.addUserScript(&script);
            configuration.setUserContentController(&content);
            configuration.setWebsiteDataStore(&WKWebsiteDataStore::nonPersistentDataStore(mtm));
            configuration.setURLSchemeHandler_forURLScheme(
                Some(ProtocolObject::from_ref(&*delegate)),
                &NSString::from_str(ArtifactGuard::SCHEME),
            );
            // No sound and no video starts by itself.
            configuration.setMediaTypesRequiringUserActionForPlayback(WKAudiovisualMediaTypes::All);
            // A phone lays a page out as a desktop does, at the width of the view.
            #[cfg(target_os = "ios")]
            configuration
                .defaultWebpagePreferences()
                .setPreferredContentMode(WKContentMode::Desktop);
            configuration
        };

        let frame = NSRect::new(
            NSPoint::new(0.0, 0.0),
            NSSize::new(Self::WIDTH, Self::HEIGHT),
        );
        // SAFETY: WKWebView is a view, and this is its designated initializer.
        let view: Retained<PlatformView> = unsafe {
            let allocated: Allocated<PlatformView> = msg_send![class!(WKWebView), alloc];
            msg_send![allocated, initWithFrame: frame, configuration: &*configuration]
        };
        // SAFETY: both delegates are one object, which answers the methods of both.
        unsafe {
            let _: () = msg_send![&*view, setNavigationDelegate: &*delegate];
            let _: () = msg_send![&*view, setUIDelegate: &*delegate];
        }

        #[cfg(target_os = "ios")]
        {
            view.setUserInteractionEnabled(false);
            view.setAccessibilityElementsHidden(true, mtm);
            // SAFETY: a WKWebView has a scroll view.
            let scroll: Retained<UIScrollView> = unsafe { msg_send![&*view, scrollView] };
            // The safe area of the screen must not move the page.
            scroll.setContentInsetAdjustmentBehavior(
                UIScrollViewContentInsetAdjustmentBehavior::Never,
            );
            scroll.setShowsVerticalScrollIndicator(false);
            scroll.setShowsHorizontalScrollIndicator(false);
            below.insertSubview_atIndex(&view, 0);
        }

        #[cfg(target_os = "macos")]
        let (window, scale) = {
            // SAFETY: made on the main thread. It is not released when it closes, so the one
            // owner stays here.
            let window = unsafe {
                let window = NSWindow::initWithContentRect_styleMask_backing_defer(
                    NSWindow::alloc(mtm),
                    frame,
                    NSWindowStyleMask::Borderless,
                    NSBackingStoreType::Buffered,
                    false,
                );
                window.setReleasedWhenClosed(false);
                window
            };
            window.setContentView(Some(&view));
            window.setFrameOrigin(NSPoint::new(Self::OUTSIDE, Self::OUTSIDE));
            window.setHasShadow(false);
            window.setIgnoresMouseEvents(true);
            window.setExcludedFromWindowsMenu(true);
            // Not in Mission Control and not in the cycle of the windows.
            window.setCollectionBehavior(
                NSWindowCollectionBehavior::Transient
                    | NSWindowCollectionBehavior::IgnoresCycle
                    | NSWindowCollectionBehavior::FullScreenNone,
            );
            // WebKit draws no frames in a window that no screen shows. This switch of its own
            // turns that rule off. It is not public, so it is asked for first.
            // SAFETY: the message is sent only to a view that has the method.
            unsafe {
                let switch = sel!(_setWindowOcclusionDetectionEnabled:);
                let has: bool = msg_send![&*view, respondsToSelector: switch];
                if has {
                    let _: () = msg_send![&*view, _setWindowOcclusionDetectionEnabled: false];
                }
            }
            // A view in a window that was never ordered in counts as not visible. This does not
            // take the focus.
            window.orderBack(None);
            let scale = window.backingScaleFactor().max(1.0);
            (window, scale)
        };

        let request = NSURLRequest::requestWithURL(&address);
        // SAFETY: a message of WKWebView with a request.
        let _: Option<Retained<AnyObject>> = unsafe { msg_send![&*view, loadRequest: &*request] };
        Ok(Self {
            view,
            delegate,
            #[cfg(target_os = "macos")]
            window,
            scale,
        })
    }

    // Answers whether the page has anything in it.
    pub(super) fn shows_something(&self, done: Answer<bool>) {
        let done = Cell::new(Some(done));
        let answered = RcBlock::new(move |value: *mut AnyObject, _: *mut NSError| {
            // SAFETY: WebKit gives an object that lives through this call, or null.
            let shows = unsafe { value.as_ref() }
                .and_then(|value| value.downcast_ref::<NSNumber>())
                .is_some_and(NSNumber::as_bool);
            if let Some(done) = done.take() {
                let _ = done.send(shows);
            }
        });
        // SAFETY: a message of WKWebView with a string and a completion block.
        unsafe {
            let _: () = msg_send![
                &*self.view,
                evaluateJavaScript: &*NSString::from_str(Self::SHOWS),
                completionHandler: &*answered
            ];
        }
    }

    // Answers the view as a JPEG picture, 560 by 360 pixels.
    pub(super) fn snapshot(&self, mtm: MainThreadMarker, done: Answer<Option<Vec<u8>>>) {
        // SAFETY: made and set on the main thread.
        let configuration = unsafe {
            let configuration = WKSnapshotConfiguration::new(mtm);
            // The width is in points.
            configuration
                .setSnapshotWidth(Some(&NSNumber::new_f64(Self::PICTURE_WIDTH / self.scale)));
            configuration.setAfterScreenUpdates(true);
            configuration
        };
        let done = Cell::new(Some(done));
        let taken = RcBlock::new(move |image: *mut PlatformImage, _: *mut NSError| {
            // SAFETY: WebKit gives an image that lives through this call, or null.
            let picture = unsafe { image.as_ref() }.and_then(Self::jpeg);
            if let Some(done) = done.take() {
                let _ = done.send(picture);
            }
        });
        // SAFETY: a message of WKWebView with a configuration and a completion block.
        unsafe {
            let _: () = msg_send![
                &*self.view,
                takeSnapshotWithConfiguration: &*configuration,
                completionHandler: &*taken
            ];
        }
    }

    #[cfg(target_os = "ios")]
    fn jpeg(image: &UIImage) -> Option<Vec<u8>> {
        image
            .jpeg_representation(Self::QUALITY)
            .map(|data| data.to_vec())
    }

    #[cfg(target_os = "macos")]
    fn jpeg(image: &NSImage) -> Option<Vec<u8>> {
        let bitmap = NSBitmapImageRep::imageRepWithData(&*image.TIFFRepresentation()?)?;
        let quality = NSNumber::new_f64(Self::QUALITY);
        let value: &AnyObject = &quality;
        // SAFETY: the key is a constant of AppKit, and its value is a number.
        let data = unsafe {
            let properties = NSDictionary::from_slices(&[NSImageCompressionFactor], &[value]);
            bitmap.representationUsingType_properties(NSBitmapImageFileType::JPEG, &properties)
        }?;
        Some(data.to_vec())
    }
}

impl Drop for PreviewAppleView {
    fn drop(&mut self) {
        // SAFETY: a view is only dropped on the main thread, which these messages need.
        unsafe {
            let _: () = msg_send![&*self.view, stopLoading];
            let none: Option<&AnyObject> = None;
            let _: () = msg_send![&*self.view, setNavigationDelegate: none];
            let _: () = msg_send![&*self.view, setUIDelegate: none];
        }
        self.delegate.close();
        #[cfg(target_os = "ios")]
        self.view.removeFromSuperview();
        #[cfg(target_os = "macos")]
        {
            self.window.orderOut(None);
            self.window.setContentView(None);
            self.window.close();
        }
    }
}
