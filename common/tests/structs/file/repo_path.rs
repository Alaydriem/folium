use common::errors::PathError;
use common::structs::RepoPath;

#[test]
fn repo_path_refuses_escapes() {
    let cases = [
        ("", PathError::EmptyPart),
        ("..", PathError::Parent),
        ("../a.md", PathError::Parent),
        ("a/../../b.md", PathError::Parent),
        ("a/..", PathError::Parent),
        ("/etc/passwd", PathError::Absolute),
        ("//server/share", PathError::Absolute),
        ("C:/notes/a.md", PathError::DriveLetter),
        ("c:a.md", PathError::DriveLetter),
        ("a\0.md", PathError::Nul),
        ("a\\b.md", PathError::Backslash),
        ("..\\a.md", PathError::Backslash),
        ("\\\\server\\share", PathError::Backslash),
        ("a//b.md", PathError::EmptyPart),
        ("a/", PathError::EmptyPart),
    ];

    for (raw, expected) in cases {
        assert_eq!(RepoPath::new(raw), Err(expected), "{raw:?}");
    }
}

const WINDOWS_ONLY: [(&str, PathError); 11] = [
    ("CON", PathError::DeviceName),
    ("a/con.md", PathError::DeviceName),
    ("Nul/a.md", PathError::DeviceName),
    ("lpt1.txt", PathError::DeviceName),
    ("aux .md", PathError::DeviceName),
    ("a.", PathError::TrailingDotOrSpace),
    ("a /b.md", PathError::TrailingDotOrSpace),
    (".. /a.md", PathError::TrailingDotOrSpace),
    ("note.md:stream", PathError::Colon),
    ("a/b:c.md", PathError::Colon),
    ("Plans: spring.md", PathError::Colon),
];

#[test]
fn windows_refuses_names_that_it_reads_as_something_else() {
    for (raw, expected) in WINDOWS_ONLY {
        assert_eq!(RepoPath::new_on(raw, true), Err(expected), "{raw:?}");
    }
}

#[test]
fn another_platform_opens_those_names_but_will_not_make_them() {
    for (raw, expected) in WINDOWS_ONLY {
        let path = RepoPath::new_on(raw, false).expect(raw);

        assert_eq!(path.check_portable(), Err(expected), "{raw:?}");
    }
}

#[test]
fn an_ordinary_name_is_portable() {
    let path = RepoPath::new("Books/Sárien.md").expect("a plain path");

    assert_eq!(path.check_portable(), Ok(()));
}

#[test]
fn this_host_applies_its_own_rules() {
    assert_eq!(RepoPath::new("CON").is_err(), cfg!(windows));
}

#[test]
fn the_git_folder_is_refused_on_every_platform() {
    for raw in [
        ".git",
        ".git/config",
        "a/.git/hooks/pre-commit",
        ".GIT/config",
        ".Git",
        ".git./config",
        ".git /config",
        ".git. . /config",
        "git~1/config",
        "GIT~1",
        "git~1./config",
    ] {
        for windows in [true, false] {
            assert_eq!(
                RepoPath::new_on(raw, windows),
                Err(PathError::GitFolder),
                "{raw:?}"
            );
        }
    }
}

#[test]
fn names_that_only_start_like_the_git_folder_pass() {
    for raw in [
        ".gitignore",
        ".github/a.yml",
        "git/a.md",
        "a.git/b.md",
        "git~2",
    ] {
        assert!(RepoPath::new(raw).is_ok(), "{raw:?}");
    }
}

#[test]
fn a_single_dot_is_refused_on_every_platform() {
    for windows in [true, false] {
        assert_eq!(
            RepoPath::new_on("a/./b.md", windows),
            Err(PathError::TrailingDotOrSpace)
        );
    }
}

#[test]
fn repo_path_keeps_accents_and_ordinary_names() {
    for raw in [
        "Sárien.md",
        "Sa\u{301}rien.md",
        "Garden/North Side Beds/Plants/Thyme.md",
        ".attachments/map · one@2 (old).png",
        "Ünïcode/日本語.md",
        "Console.md",
        "com10.md",
        "a..b.md",
    ] {
        assert_eq!(RepoPath::new(raw).map(String::from), Ok(raw.to_string()));
    }
}

#[test]
fn a_joined_name_cannot_leave_its_folder() {
    let folder = RepoPath::new("a/b").expect("a plain folder");

    assert_eq!(folder.join(".."), Err(PathError::Parent));
    assert_eq!(folder.join("c/d.md"), Err(PathError::Separator));
    assert_eq!(folder.join("d.md").map(String::from), Ok("a/b/d.md".into()));
}

#[test]
fn a_new_name_holds_nothing_that_windows_refuses() {
    let character = PathError::BadCharacter;
    let device = PathError::DeviceName;
    let cases = [
        ("why?.md", character),
        ("a*.md", character),
        ("<a>.md", character),
        ("a|b.md", character),
        ("say \"hi\".md", character),
        ("a\tb.md", character),
        ("COM\u{b9}.md", device),
        ("lpt\u{b3}", device),
        ("CONIN$", device),
        ("conout$.txt", device),
    ];

    for (raw, expected) in cases {
        // A file with such a name that is there already still opens.
        let path = RepoPath::new_on(raw, false).expect(raw);
        assert_eq!(path.check_portable(), Err(expected), "{raw:?}");
    }
}
