use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2::rc::Retained;
use objc2_foundation::{NSError, NSString};
use objc2_web_kit::{WKContentRuleList, WKContentRuleListStore, WKUserContentController};
use tauri::WebviewWindow;
use tauri_plugin_curia::curia;

// A content rule list that blocks every load but those of the app's own protocols.
pub struct AppleBlock;

impl AppleBlock {
    const NAME: &str = "folium-network";

    // A url filter has no "or", so each protocol has its own rule.
    const RULES: &str = r#"[
{"trigger":{"url-filter":".*"},"action":{"type":"block"}},
{"trigger":{"url-filter":"^artifact:"},"action":{"type":"ignore-previous-rules"}},
{"trigger":{"url-filter":"^tauri:"},"action":{"type":"ignore-previous-rules"}},
{"trigger":{"url-filter":"^ipc:"},"action":{"type":"ignore-previous-rules"}},
{"trigger":{"url-filter":"^data:"},"action":{"type":"ignore-previous-rules"}},
{"trigger":{"url-filter":"^blob:"},"action":{"type":"ignore-previous-rules"}}
]"#;

    // Compiles the rules and gives the list to `done` on the main thread, null when they did not
    // compile. `done` is dropped when there is no rule store.
    pub(crate) fn compile(
        main_thread: MainThreadMarker,
        done: impl Fn(*mut WKContentRuleList) + 'static,
    ) {
        let Some(store) = (unsafe { WKContentRuleListStore::defaultStore(main_thread) }) else {
            curia::warn!("the network rules have no store");
            return;
        };
        let compiled =
            RcBlock::new(move |list: *mut WKContentRuleList, _: *mut NSError| done(list));
        unsafe {
            store.compileContentRuleListForIdentifier_encodedContentRuleList_completionHandler(
                Some(&NSString::from_str(Self::NAME)),
                Some(&NSString::from_str(Self::RULES)),
                Some(&compiled),
            );
        }
    }

    pub fn apply(window: &WebviewWindow, external: bool) {
        let installed = window.with_webview(move |webview| {
            let Some(main_thread) = MainThreadMarker::new() else {
                curia::warn!("the network block was not set: wrong thread");
                return;
            };
            // The controller of the webview lives as long as the webview.
            let controller =
                unsafe { Retained::retain(webview.controller() as *mut WKUserContentController) };
            let Some(controller) = controller else {
                curia::warn!("the network block was not set: no controller");
                return;
            };
            if external {
                unsafe { controller.removeAllContentRuleLists() };
                return;
            }
            Self::compile(main_thread, move |list| match unsafe { list.as_ref() } {
                // Removed only now, so that no save leaves a moment with no rules.
                Some(list) => unsafe {
                    controller.removeAllContentRuleLists();
                    controller.addContentRuleList(list);
                },
                None => curia::warn!("the network rules did not compile"),
            });
        });
        if let Err(e) = installed {
            curia::warn!("the network block was not set", {
                "error": e.to_string(),
            });
        }
    }
}
