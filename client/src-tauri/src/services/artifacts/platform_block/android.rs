use jni::objects::JValue;
use tauri::WebviewWindow;
use tauri_plugin_curia::curia;

// The webview loads nothing from the network. The app's own protocols answer before the network.
pub struct AndroidBlock;

impl AndroidBlock {
    pub fn apply(window: &WebviewWindow, external: bool) {
        let applied = window.with_webview(move |webview| {
            webview.jni_handle().exec(move |env, _activity, view| {
                let done = env
                    .call_method(view, "getSettings", "()Landroid/webkit/WebSettings;", &[])
                    .and_then(|settings| settings.l())
                    .and_then(|settings| {
                        env.call_method(
                            &settings,
                            "setBlockNetworkLoads",
                            "(Z)V",
                            &[JValue::Bool(u8::from(!external))],
                        )
                        .map(|_| ())
                    });
                if let Err(e) = done {
                    curia::warn!("the network block was not set", { "error": e.to_string() });
                }
            });
        });
        if let Err(e) = applied {
            curia::warn!("the network block was not set", { "error": e.to_string() });
        }
    }
}
