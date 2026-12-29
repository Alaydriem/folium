use std::cell::{Cell, RefCell};
use std::collections::HashMap;

use objc2::rc::Retained;
use objc2::runtime::ProtocolObject;
use objc2_web_kit::WKURLSchemeTask;
use tokio::sync::mpsc;

use super::preview_apple::PreviewServe;
use super::preview_apple_event::PreviewAppleEvent;

// What the delegate of one pictured page holds.
pub(super) struct PreviewAppleState {
    // The one address that the view may go to.
    pub(super) page: String,
    pub(super) serve: PreviewServe,
    pub(super) events: mpsc::UnboundedSender<PreviewAppleEvent>,
    // The requests that wait for an answer.
    pub(super) tasks: RefCell<HashMap<u64, Retained<ProtocolObject<dyn WKURLSchemeTask>>>>,
    pub(super) count: Cell<u64>,
}
