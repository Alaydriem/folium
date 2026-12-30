use folium_lib::window::{ScreenArea, WindowPlace};

const MAIN: ScreenArea = ScreenArea {
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
};

// A second screen, left of the first and higher.
const LEFT: ScreenArea = ScreenArea {
    x: -2560,
    y: -360,
    width: 2560,
    height: 1440,
};

fn place(x: i32, y: i32, width: u32, height: u32) -> WindowPlace {
    WindowPlace {
        x,
        y,
        width,
        height,
        maximized: false,
    }
}

#[test]
fn a_place_on_a_second_screen_with_negative_coordinates_stays() {
    let kept = place(-2400, -300, 1200, 800);

    assert_eq!(kept.on(&[MAIN, LEFT]), Some(kept));
}

#[test]
fn a_title_bar_that_is_hardly_on_a_screen_gives_no_place() {
    // 99 pixels of the width, at the right edge and at the left edge.
    assert_eq!(place(1821, 100, 800, 600).on(&[MAIN]), None);
    assert_eq!(place(-701, 100, 800, 600).on(&[MAIN]), None);
    // 39 pixels of the height, at the bottom and above the top.
    assert_eq!(place(100, 1041, 800, 600).on(&[MAIN]), None);
    assert_eq!(place(100, -1, 800, 600).on(&[MAIN]), None);
    // The second screen is gone.
    assert_eq!(place(-2400, -300, 1200, 800).on(&[MAIN]), None);
    assert_eq!(place(100, 100, 800, 600).on(&[]), None);
}

#[test]
fn a_title_bar_that_is_just_on_a_screen_stays() {
    for kept in [place(1820, 100, 800, 600), place(100, 1040, 800, 600)] {
        assert_eq!(kept.on(&[MAIN]), Some(kept));
    }
}

#[test]
fn a_size_larger_than_its_screen_becomes_the_size_of_the_screen() {
    assert_eq!(
        place(10, 20, 3000, 2000).on(&[MAIN, LEFT]),
        Some(place(10, 20, 1920, 1080))
    );
    assert_eq!(
        place(-2500, -300, 3000, 900).on(&[MAIN, LEFT]),
        Some(place(-2500, -300, 2560, 900))
    );
}

#[test]
fn a_window_over_two_screens_is_measured_against_the_one_that_holds_most_of_it() {
    // 150 pixels on the left screen, which comes first, and the rest on the main one.
    assert_eq!(
        place(-150, 100, 2200, 1200).on(&[LEFT, MAIN]),
        Some(place(-150, 100, 1920, 1080))
    );
}

#[test]
fn a_maximized_window_keeps_the_size_from_before() {
    let before = place(100, 100, 800, 600);
    let filled = WindowPlace {
        maximized: true,
        ..place(0, 0, 1920, 1040)
    };

    let kept = before.followed_by(filled);

    assert_eq!(
        kept,
        WindowPlace {
            maximized: true,
            ..before
        }
    );
    let restored = place(200, 150, 900, 700);
    assert_eq!(kept.followed_by(restored), restored);
}

// The system can move a maximized window to another screen.
#[test]
fn a_window_maximized_on_another_screen_goes_back_to_that_screen() {
    let before = place(100, 100, 800, 600);
    let filled = WindowPlace {
        maximized: true,
        ..place(-2560, -360, 2560, 1400)
    };

    let kept = before.followed_by(filled);

    assert_eq!(
        kept,
        WindowPlace {
            maximized: true,
            ..place(-1680, 40, 800, 600)
        }
    );
    assert!(kept.on(&[MAIN, LEFT]).is_some());
}

#[test]
fn a_written_place_is_read_again() {
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("data").join("window.json");
    let kept = WindowPlace {
        maximized: true,
        ..place(-40, 30, 800, 600)
    };

    kept.write(&file).unwrap();

    assert_eq!(WindowPlace::read(&file), Some(kept));
}

#[test]
fn a_file_that_cannot_be_read_gives_no_place() {
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("window.json");

    assert_eq!(WindowPlace::read(&file), None);
    std::fs::write(&file, b"{\"x\": 1").unwrap();
    assert_eq!(WindowPlace::read(&file), None);
    assert_eq!(WindowPlace::read(folder.path()), None);
}
