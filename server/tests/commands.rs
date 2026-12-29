use std::time::SystemTime;

use folium_server::Commands;

use crate::bench::Bench;

#[tokio::test(start_paused = true)]
async fn the_host_invites_sees_and_removes_people() {
    let bench = Bench::new();
    let commands = Commands::new(&bench.app);
    let run = |words: &[&str]| {
        let words: Vec<String> = words.iter().map(|word| (*word).to_owned()).collect();
        commands.run(&words, SystemTime::now())
    };

    assert_eq!(run(&["people"]).unwrap(), "Nobody yet.");
    let invited = run(&["invite"]).unwrap();
    assert!(invited.starts_with("Person 1\n"));
    let code = invited.lines().nth(1).unwrap().rsplit(' ').next().unwrap();
    assert_eq!(bench.join_from(1, code).await.status(), 200);

    let people = run(&["people"]).unwrap();
    let line = people.lines().nth(1).unwrap();
    assert!(line.starts_with("1 ") && line.ends_with(" 1"), "{people}");

    assert_eq!(run(&["remove", "1"]).unwrap(), "Person 1 is removed.");
    assert_eq!(run(&["remove", "1"]).unwrap(), "There is no person 1.");
    assert!(run(&["remove", "one"]).is_err());
    assert!(run(&["send", "hello"]).is_err());
}
