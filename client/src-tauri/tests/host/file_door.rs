// The files that the system hands over, and the place where they wait for the page.
mod outside_door {
    use std::fs;
    use std::path::PathBuf;

    use common::structs::AppEvent;
    use folium_lib::events::EventBus;
    use folium_lib::host::{FileDoor, FileRequest, LinkDoor};
    use tauri::Url;
    use tempfile::TempDir;

    const PROGRAM: &str = "folium";

    // A folder of a person, from which the system starts Folium.
    struct Start {
        dir: TempDir,
    }

    impl Start {
        fn new(files: &[&str]) -> Self {
            let dir = tempfile::tempdir().unwrap();
            for name in files {
                let file = dir.path().join(name);
                fs::create_dir_all(file.parent().unwrap()).unwrap();
                fs::write(file, "# Beds\n").unwrap();
            }
            Self { dir }
        }

        fn full(&self, name: &str) -> PathBuf {
            self.dir.path().join(name)
        }

        fn text(&self, name: &str) -> String {
            self.full(name).to_string_lossy().into_owned()
        }

        fn files(&self, arguments: &[&str]) -> Vec<PathBuf> {
            let arguments: Vec<String> = arguments.iter().map(|text| text.to_string()).collect();
            FileDoor::files(&arguments, self.dir.path())
        }
    }

    #[test]
    fn takes_a_full_path_and_a_path_from_the_folder_of_the_start() {
        let start = Start::new(&["beds.md", "docs/water plan.markdown"]);
        let full = start.text("beds.md");

        let files = start.files(&[PROGRAM, &full, "docs/water plan.markdown"]);

        assert_eq!(
            files,
            [
                start.full("beds.md"),
                start.full("docs/water plan.markdown")
            ]
        );
    }

    #[test]
    fn takes_names_with_signs_accents_and_any_case_of_the_ending() {
        let names = [
            "row # 2.md",
            "100% clay.md",
            "a%20b.md",
            "Été.MD",
            "x.MarkDown",
        ];
        let start = Start::new(&names);

        let mut arguments = vec![PROGRAM];
        arguments.extend(names);
        let files = start.files(&arguments);

        let expected: Vec<PathBuf> = names.iter().map(|name| start.full(name)).collect();
        assert_eq!(files, expected);
    }

    #[test]
    fn a_path_that_goes_up_names_the_file_itself() {
        let start = Start::new(&["beds.md", "docs/plan.md"]);

        let arguments = [PROGRAM.to_string(), "../beds.md".to_string()];
        let files = FileDoor::files(&arguments, &start.full("docs"));

        assert_eq!(files.len(), 1);
        assert!(!files[0].components().any(|part| part.as_os_str() == ".."));
        assert_eq!(
            fs::canonicalize(&files[0]).unwrap(),
            fs::canonicalize(start.full("beds.md")).unwrap()
        );
    }

    #[test]
    fn gives_nothing_for_the_program_options_links_folders_and_other_files() {
        let start = Start::new(&["program.md", "--beds.md", "notes.txt", "folder.md/a.txt"]);
        let program = start.text("program.md");

        let files = start.files(&[
            &program,
            "--beds.md",
            "--started-at-sign-in",
            "folium://notebook/Garden/f/Beds.md",
            "folder.md",
            "notes.txt",
            "gone.md",
            "",
        ]);

        assert_eq!(files, Vec::<PathBuf>::new());
    }

    // Linux hands a file over as an address.
    #[test]
    fn a_file_address_is_read_as_its_path() {
        let names = ["row # 2.md", "100% clay.md", "a%20b.md", "Été.md"];
        let start = Start::new(&names);
        let addresses: Vec<String> = names
            .iter()
            .map(|name| Url::from_file_path(start.full(name)).unwrap().to_string())
            .collect();
        assert!(addresses[0].ends_with("row%20%23%202.md"));

        let mut arguments = vec![PROGRAM];
        arguments.extend(addresses.iter().map(String::as_str));
        let files = start.files(&arguments);

        let expected: Vec<PathBuf> = names.iter().map(|name| start.full(name)).collect();
        assert_eq!(files, expected);
    }

    #[test]
    fn an_address_of_another_computer_or_of_no_markdown_file_gives_nothing() {
        let start = Start::new(&["notes.txt", "beds.md"]);
        let text = Url::from_file_path(start.full("notes.txt")).unwrap();
        let gone = Url::from_file_path(start.full("gone.md")).unwrap();

        let files = start.files(&[
            PROGRAM,
            text.as_str(),
            gone.as_str(),
            "file://made-up-server/share/beds.md",
        ]);

        assert_eq!(files, Vec::<PathBuf>::new());
    }

    // The link package writes what it does not know into the log, so it gets no path of a file.
    #[test]
    fn only_a_start_with_one_link_goes_to_the_link_package() {
        let link = "folium://notebook/Garden/f/Beds.md";
        let goes = |arguments: &[&str]| {
            let arguments: Vec<String> = arguments.iter().map(|text| text.to_string()).collect();
            LinkDoor::is_link_start(&arguments)
        };

        assert!(goes(&[PROGRAM, link]));
        assert!(goes(&[PROGRAM, "FOLIUM://notebook/Garden/f/Beds.md"]));
        for arguments in [
            &[PROGRAM][..],
            &[PROGRAM, "C:\\soil-logger\\README.md"],
            &[PROGRAM, "/home/sam/README.md"],
            &[PROGRAM, "README.md"],
            &[PROGRAM, "file:///home/sam/README.md"],
            &[PROGRAM, link, "README.md"],
            &[link],
        ] {
            assert!(!goes(arguments), "{arguments:?}");
        }
    }

    #[test]
    fn a_file_waits_until_it_is_taken() {
        assert!(!FileRequest::waits());

        FileRequest::put(vec![PathBuf::from("beds.md")]);
        assert!(FileRequest::waits());

        FileRequest::take();
        assert!(!FileRequest::waits());
    }

    #[test]
    fn a_file_that_is_named_twice_counts_once() {
        let start = Start::new(&["beds.md"]);
        let full = start.text("beds.md");

        let files = start.files(&[PROGRAM, "beds.md", &full]);

        assert_eq!(files, [start.full("beds.md")]);
    }

    // Windows starts the program once for each file, so no start can take the place of another.
    #[test]
    fn every_file_waits_until_the_page_takes_it_once() {
        let beds = PathBuf::from("beds.md");
        let water = PathBuf::from("water.md");

        FileRequest::put(vec![beds.clone()]);
        FileRequest::put(vec![water.clone(), beds.clone()]);

        assert_eq!(FileRequest::take(), [beds, water]);
        assert!(FileRequest::take().is_empty());
    }

    #[test]
    fn a_file_that_comes_while_the_page_listens_tells_it() {
        let events = EventBus::new();
        let mut heard = events.subscribe();
        FileRequest::listen(events);

        FileRequest::put(Vec::new());
        assert!(heard.try_recv().is_err());
        FileRequest::put(vec![PathBuf::from("beds.md")]);

        assert_eq!(heard.try_recv().ok(), Some(AppEvent::OpenFile));
    }
}
