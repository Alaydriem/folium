use std::cell::RefCell;
use std::path::Path;
use std::time::{Duration, Instant};

use folium_lib::services::sync::StuckRepo;
use folium_lib::tray::{
    Background, LoginEntry, LoginItem, LoginStart, OtherProgram, QuitWatch, SaidLine, SessionSave,
    SignIn, StuckLine, TrayAction, TrayMenu,
};

// A login entry that writes nothing to the system.
#[derive(Default)]
struct FakeLogin {
    on: bool,
    asked: RefCell<Vec<bool>>,
    refuses: bool,
    unreadable: bool,
}

impl FakeLogin {
    fn on() -> Self {
        Self {
            on: true,
            ..Self::default()
        }
    }
}

impl LoginItem for FakeLogin {
    fn is_on(&self) -> Result<bool, anyhow::Error> {
        match self.unreadable {
            true => Err(anyhow::anyhow!("the system did not say")),
            false => Ok(self.on),
        }
    }

    fn set(&self, on: bool) -> Result<(), anyhow::Error> {
        self.asked.borrow_mut().push(on);
        match self.refuses {
            true => Err(anyhow::anyhow!("the system refused")),
            false => Ok(()),
        }
    }
}

// The entry holds the path of a program, which a new version changes.
#[test]
fn an_entry_that_is_on_is_written_again_at_the_start_and_one_that_is_off_is_left() {
    let on = FakeLogin::on();
    LoginStart::new(&on).refresh().unwrap();
    assert_eq!(*on.asked.borrow(), [true]);

    let off = FakeLogin::default();
    LoginStart::new(&off).refresh().unwrap();
    assert!(off.asked.borrow().is_empty());
}

#[test]
fn the_switch_writes_only_what_differs_from_the_entry_of_the_system() {
    let off = FakeLogin::default();
    LoginStart::new(&off).follow(false).unwrap();
    assert!(off.asked.borrow().is_empty());
    LoginStart::new(&off).follow(true).unwrap();
    assert_eq!(*off.asked.borrow(), [true]);

    let on = FakeLogin::on();
    LoginStart::new(&on).follow(true).unwrap();
    LoginStart::new(&on).follow(false).unwrap();
    assert_eq!(*on.asked.borrow(), [false]);
}

#[test]
fn a_login_entry_that_cannot_be_written_is_an_error() {
    let login = FakeLogin {
        refuses: true,
        ..FakeLogin::default()
    };

    assert!(LoginStart::new(&login).follow(true).is_err());
}

// The switch is part of the settings, and each change of another one sends it along.
#[test]
fn an_entry_that_cannot_be_read_does_not_stop_a_save_that_leaves_it_off() {
    let login = FakeLogin {
        unreadable: true,
        ..FakeLogin::default()
    };

    LoginStart::new(&login).follow(false).unwrap();
    assert!(login.asked.borrow().is_empty());
    LoginStart::new(&login).follow(true).unwrap();
    assert_eq!(*login.asked.borrow(), [true]);
}

// A test build and a development build share the name of the installed entry.
#[test]
fn only_the_installed_app_has_a_login_entry() {
    assert!(LoginEntry::owns_entry("com.alaydriem.folium", false));
    assert!(!LoginEntry::owns_entry("com.alaydriem.folium", true));
    assert!(!LoginEntry::owns_entry("com.alaydriem.folium.e2e", false));
    assert!(!LoginEntry::owns_entry("com.alaydriem.folium.drive", false));
    assert!(!LoginEntry::Absent.is_on().unwrap());
    assert!(LoginEntry::Absent.set(true).is_err());
}

#[test]
fn the_menu_opens_syncs_and_quits() {
    let labels: Vec<&str> = TrayMenu::ENTRIES.iter().map(|entry| entry.label).collect();
    assert_eq!(labels, ["Open Folium", "Sync now", "Quit"]);
    let actions: Vec<Option<TrayAction>> = TrayMenu::ENTRIES
        .iter()
        .map(|entry| TrayMenu::action(entry.id))
        .collect();
    assert_eq!(
        actions,
        [
            Some(TrayAction::Open),
            Some(TrayAction::SyncNow),
            Some(TrayAction::Quit)
        ]
    );
    assert_eq!(TrayMenu::action("other"), None);
}

// A hidden window with no icon could not be opened again.
#[test]
fn a_window_stays_only_with_the_setting_and_an_icon() {
    let background = Background::new();
    assert!(!background.stays(true));

    background.icon_made();
    assert!(background.stays(true));
    assert!(!background.stays(false));
}

#[test]
fn quit_waits_for_the_page_only_when_the_page_takes_it() {
    let background = Background::new();
    assert!(!background.page_takes_quit());

    background.page_listens();
    assert!(background.page_takes_quit());
}

#[test]
fn a_start_by_sign_in_is_hidden_only_with_the_setting_and_an_icon() {
    assert!(SignIn::started(["folium.exe", "--signed-in"]));
    assert!(!SignIn::started(["folium.exe"]));

    let background = Background::new();
    assert!(!SignIn::stays_hidden(true, &background, true));
    background.icon_made();
    assert!(SignIn::stays_hidden(true, &background, true));
    assert!(!SignIn::stays_hidden(true, &background, false));
    assert!(!SignIn::stays_hidden(false, &background, true));
}

#[test]
fn only_another_program_file_is_named() {
    let folder = tempfile::tempdir().unwrap();
    let running = folder.path().join("Folium-7.exe");
    let newer = folder.path().join("Folium-8.exe");
    std::fs::write(&running, b"old").unwrap();
    std::fs::write(&newer, b"new").unwrap();
    let elsewhere = Path::new("nowhere");
    let name = |argument: &str| OtherProgram::name(&running, argument, folder.path());

    assert_eq!(name(running.to_str().unwrap()), None);
    assert_eq!(name("Folium-7.exe"), None);
    assert_eq!(
        name(newer.to_str().unwrap()),
        Some("Folium-8.exe".to_string())
    );
    assert_eq!(name("Folium-8.exe"), Some("Folium-8.exe".to_string()));
    // A name that the search path found.
    assert_eq!(OtherProgram::name(&running, "folium-7", elsewhere), None);
}

#[test]
fn each_quit_waits_for_its_own_answer() {
    let watch = QuitWatch::new();
    let first = watch.ask();
    assert!(watch.unanswered(first));
    watch.taken(first);
    assert!(!watch.unanswered(first));

    let second = watch.ask();
    watch.taken(first);
    assert!(watch.unanswered(second));
}

#[test]
fn all_windows_share_one_wait_and_a_silent_page_costs_it_once() {
    let session = SessionSave::new();
    let start = Instant::now();

    let first = session.ask(start, false).unwrap();
    assert!(first.tell);
    let second = session.ask(start + Duration::from_secs(1), false).unwrap();
    assert!(!second.tell);
    assert_eq!(second.deadline, first.deadline);
    assert!(session.waiting(start + Duration::from_secs(1)));

    // The page never answered.
    let late = start + SessionSave::LIMIT;
    assert!(session.ask(late, false).is_none());
    assert!(session.ask(late, true).is_none());
}

#[test]
fn a_page_that_answered_saves_again_at_the_end_and_after_a_cancel() {
    let session = SessionSave::new();
    let start = Instant::now();

    let first = session.ask(start, false).unwrap();
    session.saved(first.round);
    assert!(session.done());
    assert!(session.ask(start, false).is_none());
    // Something was typed between the question and the end.
    let end = session.ask(start, true).unwrap();
    assert!(end.tell);
    // An answer to the earlier round is not one to this.
    session.saved(first.round);
    assert!(!session.done());

    session.saved(end.round);
    session.cancelled();
    assert!(session.ask(start, false).unwrap().tell);
}

#[test]
fn the_icon_names_a_repo_that_stands_still_and_counts_more_than_one() {
    let repo = |id: &str, name: &str| StuckRepo {
        id: id.to_string(),
        name: name.to_string(),
    };
    assert_eq!(StuckLine::of(&[]), None);

    let one = StuckLine::of(&[repo("1", "garden")]).unwrap();
    assert_eq!(one.text, "garden is not syncing");
    assert_eq!(one.repo_id, "1");

    let two = StuckLine::of(&[repo("2", "allotment"), repo("1", "garden")]).unwrap();
    assert_eq!(two.text, "2 notebooks are not syncing");
    assert_eq!(two.repo_id, "2");
}

#[test]
fn the_line_comes_first_in_the_menu_and_opens_its_repo() {
    let line = StuckLine {
        repo_id: "1".to_string(),
        text: "garden is not syncing".to_string(),
    };
    let labels = |line| -> Vec<String> {
        TrayMenu::items(line, false)
            .into_iter()
            .map(|(_, label, _)| label)
            .collect()
    };

    assert_eq!(labels(None), ["Open Folium", "Sync now", "Quit"]);
    assert_eq!(
        labels(Some(&line)),
        ["garden is not syncing", "Open Folium", "Sync now", "Quit"]
    );
    let first = TrayMenu::items(Some(&line), false)[0].0;
    assert_eq!(TrayMenu::action(first), Some(TrayAction::OpenStuck));
}

#[test]
fn sync_now_cannot_be_chosen_while_all_sync_is_off() {
    let lines: Vec<(String, bool)> = TrayMenu::items(None, true)
        .into_iter()
        .map(|(_, label, enabled)| (label, enabled))
        .collect();

    assert_eq!(
        lines,
        [
            ("Open Folium".to_string(), true),
            ("Sync of all notebooks is off".to_string(), false),
            ("Quit".to_string(), true),
        ]
    );
}

// A new menu takes the place of the old one also while a person has it open.
#[test]
fn the_icon_changes_only_when_its_line_changes() {
    let repo = |id: &str| StuckRepo {
        id: id.to_string(),
        name: format!("repo {id}"),
    };
    let mut said = SaidLine::new();
    let text = |line: Option<Option<StuckLine>>| line.map(|line| line.map(|line| line.text));

    assert_eq!(text(said.change(&[])), None);
    assert_eq!(
        text(said.change(&[repo("1")])),
        Some(Some("repo 1 is not syncing".to_string()))
    );
    assert_eq!(text(said.change(&[repo("1")])), None);
    assert_eq!(
        text(said.change(&[repo("1"), repo("2")])),
        Some(Some("2 notebooks are not syncing".to_string()))
    );
    assert_eq!(text(said.change(&[repo("3"), repo("4")])), None);
    assert_eq!(text(said.change(&[])), Some(None));
}
