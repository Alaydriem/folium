use std::sync::atomic::{AtomicBool, Ordering};

#[cfg(desktop)]
use tauri::{AppHandle, Emitter, Manager};
#[cfg(desktop)]
use tauri_plugin_curia::curia;
#[cfg(desktop)]
use tauri_plugin_deep_link::DeepLinkExt;

#[cfg(all(windows, feature = "test-instance"))]
use super::test_menu::TestMenu;
#[cfg(desktop)]
use super::{OtherProgram, SaidLine, SignIn, StuckLine, TrayAction, TrayMenu};
use super::{QuitWatch, SessionSave};
#[cfg(desktop)]
use crate::app_state::AppState;
#[cfg(desktop)]
use crate::host::{FileDoor, LinkDoor, OpenRequest};

// Folium with its window away: the icon by the clock, the window it hides and shows, and Quit.
#[derive(Default)]
pub struct Background {
    icon: AtomicBool,
    page: AtomicBool,
    pub quit: QuitWatch,
    pub session: SessionSave,
}

impl Background {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn icon_made(&self) {
        self.icon.store(true, Ordering::SeqCst);
    }

    // Whether closing the window hides it. With no icon there would be no way back to it.
    pub fn stays(&self, keep_running: bool) -> bool {
        keep_running && self.icon.load(Ordering::SeqCst)
    }

    pub fn page_listens(&self) {
        self.page.store(true, Ordering::SeqCst);
    }

    // A page that never started can save nothing, so Quit does not wait for it.
    pub fn page_takes_quit(&self) -> bool {
        self.page.load(Ordering::SeqCst)
    }
}

#[cfg(desktop)]
impl Background {
    const WINDOW: &str = "main";

    // With no icon the app goes on, and closing its window ends it.
    pub(crate) fn make_icon(app: &AppHandle) {
        // On Linux the library of the icon panics when it is not installed.
        let made = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| Self::build_icon(app)));
        match made {
            Ok(Ok(())) => app.state::<Background>().icon_made(),
            Ok(Err(e)) => {
                curia::warn!("there is no icon by the clock", { "error": e.to_string() });
            }
            Err(_) => curia::warn!("there is no icon by the clock"),
        }
    }

    fn build_icon(app: &AppHandle) -> tauri::Result<()> {
        use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

        let menu = TrayMenu::build(app, None, false)?;
        let mut builder = TrayIconBuilder::with_id(Self::WINDOW)
            .tooltip(Self::tooltip(app, None))
            .menu(&menu)
            .show_menu_on_left_click(false)
            .on_menu_event(|app, event| {
                if let Some(action) = TrayMenu::action(event.id().as_ref()) {
                    Self::act(app, action);
                }
            })
            .on_tray_icon_event(|icon, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    Self::show(icon.app_handle());
                }
            });
        if let Some(picture) = app.default_window_icon() {
            builder = builder.icon(picture.clone());
        }
        let _icon = builder.build(app)?;
        #[cfg(all(windows, feature = "test-instance"))]
        TestMenu::note(&_icon, &menu);
        Ok(())
    }

    // The icon says which repos stand still, also while the window is away.
    pub(crate) fn follow_stuck(app: &AppHandle) {
        let mut stuck = app.state::<AppState>().sync.stuck();
        let mut pause = app.state::<AppState>().sync.pause_shown();
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            let mut said = SaidLine::new();
            let (mut line, mut paused) = (None, false);
            loop {
                let change = said.change(&stuck.borrow_and_update());
                let off = *pause.borrow_and_update();
                if change.is_some() || off != paused {
                    if let Some(new) = change {
                        line = new;
                    }
                    paused = off;
                    Self::say(&app, line.as_ref(), paused);
                }
                let heard = tokio::select! {
                    heard = stuck.changed() => heard,
                    heard = pause.changed() => heard,
                };
                if heard.is_err() {
                    break;
                }
            }
        });
    }

    fn say(app: &AppHandle, line: Option<&StuckLine>, paused: bool) {
        let Some(icon) = app.tray_by_id(Self::WINDOW) else {
            return;
        };
        let said = TrayMenu::build(app, line, paused)
            .and_then(|menu| {
                icon.set_menu(Some(menu.clone()))?;
                #[cfg(all(windows, feature = "test-instance"))]
                TestMenu::note(&icon, &menu);
                Ok(())
            })
            .and_then(|()| icon.set_tooltip(Some(Self::tooltip(app, line))));
        if let Err(e) = said {
            curia::warn!("the icon by the clock did not change", { "error": e.to_string() });
        }
    }

    fn tooltip(app: &AppHandle, line: Option<&StuckLine>) -> String {
        match line {
            Some(line) => line.text.clone(),
            None => format!("Folium {}", app.package_info().version),
        }
    }

    // The window, on the Sync screen of the repo that the line names.
    fn show_stuck(app: &AppHandle) {
        if let Some(state) = app.try_state::<AppState>() {
            let line = StuckLine::of(&state.sync.stuck().borrow());
            if let Some(line) = line {
                OpenRequest::put(line.repo_id);
            }
        }
        Self::show(app);
    }

    fn act(app: &AppHandle, action: TrayAction) {
        match action {
            TrayAction::Open => Self::show(app),
            TrayAction::SyncNow => {
                if let Some(state) = app.try_state::<AppState>() {
                    state.sync.sync_all_now();
                }
            }
            TrayAction::Quit => Self::ask_to_quit(app),
            TrayAction::OpenStuck => Self::show_stuck(app),
        }
    }

    // Whether the system has the icon now. Making it succeeds also when the system did not take
    // it.
    #[cfg(windows)]
    pub(crate) fn icon_answers(app: &AppHandle) -> bool {
        #[cfg(feature = "test-instance")]
        if TestMenu::quiet() {
            return app.tray_by_id(Self::WINDOW).is_some();
        }
        app.tray_by_id(Self::WINDOW)
            .is_some_and(|icon| matches!(icon.rect(), Ok(Some(_))))
    }

    // In its old place and size, also from minimized, with the focus.
    pub(crate) fn show(app: &AppHandle) {
        let Some(window) = app.get_webview_window(Self::WINDOW) else {
            curia::warn!("there is no main window to show");
            return;
        };
        let away = !window.is_visible().unwrap_or(true) || window.is_minimized().unwrap_or(false);
        app.try_state::<AppState>()
            .inspect(|state| state.sync.window_hidden(false));
        let shown = window
            .show()
            .and_then(|()| window.as_ref().show())
            .and_then(|()| match window.is_minimized()? {
                true => window.unminimize(),
                false => Ok(()),
            })
            .and_then(|()| window.set_focus());
        if let Err(e) = shown {
            curia::warn!("the window did not show", { "error": e.to_string() });
        }
        // A window that gets no focus would else not say that the person is back.
        if away && let Some(state) = app.try_state::<AppState>() {
            state.came_back();
        }
    }

    // The webview is hidden too, so that its page knows that nobody sees it and draws nothing.
    pub(crate) fn hide(app: &AppHandle) -> tauri::Result<()> {
        let Some(window) = app.get_webview_window(Self::WINDOW) else {
            return Ok(());
        };
        // Windows can minimize a window without telling the window library, which would then
        // take the mark of the minimized window away as it hides it. Asked again, it knows.
        if window.is_minimized()? {
            window.minimize()?;
        }
        window.hide()?;
        app.try_state::<AppState>().inspect(|state| {
            state.sync.window_hidden(true);
            // Not in front from now, also when no loss of the focus is told.
            state.backgrounded();
        });
        window.as_ref().hide()
    }

    pub(crate) async fn restart(app: &AppHandle) {
        let mut env = app.env();
        if !SignIn::started(&env.args_os) {
            app.request_restart();
            return;
        }
        // A restart would hand the argument on, and the new window would stay hidden.
        env.args_os.retain(|argument| argument != SignIn::ARGUMENT);
        if let Some(state) = app.try_state::<AppState>() {
            state.stop().await;
        }
        let handle = app.clone();
        let ran = app.run_on_main_thread(move || {
            tauri_plugin_single_instance::destroy(&handle);
            handle.cleanup_before_exit();
            tauri::process::restart(&env);
        });
        if let Err(e) = ran {
            curia::warn!("Folium did not restart", { "error": e.to_string() });
        }
    }

    // The window is shown, and the page tells the person about the other program.
    pub(crate) fn started_again(app: &AppHandle, arguments: &[String], folder: &str) {
        Self::show(app);
        if LinkDoor::is_link_start(arguments) {
            app.deep_link().handle_cli_arguments(arguments.iter());
        }
        FileDoor::came(app, FileDoor::files(arguments, folder.as_ref()));
        let other = arguments
            .first()
            .zip(std::env::current_exe().ok())
            .and_then(|(argument, running)| {
                OtherProgram::name(&running, argument, folder.as_ref())
            });
        if let Some(name) = other
            && let Err(e) = app.emit_to(Self::WINDOW, "another-folium", name)
        {
            curia::warn!("an event did not reach the page", { "error": e.to_string() });
        }
    }

    // The page saves first, and then ends the app. A page that does not say so in time cannot
    // save either, so the app ends without it.
    pub(crate) fn ask_to_quit(app: &AppHandle) {
        let background = app.state::<Background>();
        let number = background.quit.ask();
        let asked = background.page_takes_quit()
            && app.get_webview_window(Self::WINDOW).is_some()
            && app.emit_to(Self::WINDOW, "quit-requested", number).is_ok();
        if !asked {
            app.exit(0);
            return;
        }
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(QuitWatch::ANSWER).await;
            if app.state::<Background>().quit.unanswered(number) {
                curia::warn!("the page did not answer a quit");
                app.exit(0);
            }
        });
    }
}
