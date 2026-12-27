use super::sandbox::Sandbox;

const LF: &[u8] = b"one\ntwo\nthree\n";
const CRLF: &[u8] = b"one\r\ntwo\r\nthree\r\n";
const MIXED: &[u8] = b"one\r\ntwo\nthree\r\n";

struct LineEnds;

impl LineEnds {
    // Files already in the repo, synced with no edit, then edited by one word.
    fn existing_files(autocrlf: bool) {
        let sandbox = Sandbox::new(autocrlf);
        sandbox.seed(&[("lf.md", LF), ("crlf.md", CRLF), ("mixed.md", MIXED)]);
        let mut pc = sandbox.device("PC");
        let before: Vec<Vec<u8>> = ["lf.md", "crlf.md", "mixed.md"]
            .iter()
            .map(|f| pc.read(f))
            .collect();

        assert_eq!(pc.commit(), None);
        pc.sync();
        assert_eq!(pc.status(), "");
        for (file, bytes) in ["lf.md", "crlf.md", "mixed.md"].iter().zip(&before) {
            assert_eq!(&pc.read(file), bytes, "{file}");
        }

        for file in ["lf.md", "crlf.md", "mixed.md"] {
            let edited = pc.text(file).replacen("two", "2", 1);
            pc.write(file, edited);
        }
        pc.commit().expect("a commit");
        let numstat = pc.git(&["diff", "--numstat", "HEAD~1", "HEAD"]);
        assert_eq!(numstat, "1\t1\tcrlf.md\n1\t1\tlf.md\n1\t1\tmixed.md\n");
        assert_eq!(pc.status(), "");
    }

    // Files that Folium's user made on disk, committed by the backend itself.
    fn new_files(autocrlf: bool) {
        let sandbox = Sandbox::new(autocrlf);
        sandbox.seed(&[("start.md", b"start\n")]);
        let mut pc = sandbox.device("PC");
        pc.write("lf.md", LF);
        pc.write("crlf.md", CRLF);
        pc.write("mixed.md", MIXED);
        pc.sync();

        assert_eq!(pc.status(), "");
        assert_eq!(pc.read("lf.md"), LF);
        assert_eq!(pc.read("crlf.md"), CRLF);
        assert_eq!(pc.read("mixed.md"), MIXED);
        assert!(pc.scan().modified.is_empty());

        for file in ["lf.md", "crlf.md", "mixed.md"] {
            let edited = pc.text(file).replacen("two", "2", 1);
            pc.write(file, edited);
        }
        assert_eq!(
            pc.git(&["diff", "--numstat"]),
            "1\t1\tcrlf.md\n1\t1\tlf.md\n1\t1\tmixed.md\n"
        );
    }

    // A change that comes from another device lands with the line ends git would write.
    fn incoming(autocrlf: bool) {
        let sandbox = Sandbox::new(autocrlf);
        sandbox.seed(&[("note.md", LF), (".gitattributes", b"*.sh text eol=lf\n")]);
        let mut pc = sandbox.device("PC");
        let mut phone = sandbox.device("Phone");
        phone.write("note.md", phone.text("note.md").replacen("two", "2", 1));
        phone.write("run.sh", b"echo\n");
        phone.sync();
        pc.sync();

        let expected: &[u8] = if autocrlf {
            b"one\r\n2\r\nthree\r\n"
        } else {
            b"one\n2\nthree\n"
        };
        assert_eq!(pc.read("note.md"), expected);
        assert_eq!(pc.read("run.sh"), b"echo\n");
        assert_eq!(pc.status(), "");
    }
}

#[test]
fn existing_files_with_autocrlf_true() {
    LineEnds::existing_files(true);
}

#[test]
fn existing_files_with_autocrlf_false() {
    LineEnds::existing_files(false);
}

#[test]
fn new_files_with_autocrlf_true() {
    LineEnds::new_files(true);
}

#[test]
fn new_files_with_autocrlf_false() {
    LineEnds::new_files(false);
}

#[test]
fn incoming_change_with_autocrlf_true() {
    LineEnds::incoming(true);
}

#[test]
fn incoming_change_with_autocrlf_false() {
    LineEnds::incoming(false);
}
