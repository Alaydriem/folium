use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use git2::{Config, ConfigLevel};

// Long enough for a helper that reads a keychain, short enough that a sync cannot hang.
const WAIT: Duration = Duration::from_secs(30);

// Asks the credential helpers that git config names. It runs the helper program itself, never
// git, and tells it not to open a window or a prompt.
pub(crate) struct CredentialHelper;

impl CredentialHelper {
    pub fn lookup(config: &Config, url: &str) -> Option<(String, String)> {
        let (protocol, rest) = url.split_once("://")?;
        let host = rest.split('/').next()?.rsplit('@').next()?;
        let mut helpers = Vec::new();
        for key in [
            "credential.helper".to_string(),
            format!("credential.{protocol}://{host}.helper"),
        ] {
            let Ok(entries) = config.multivar(&key, None) else {
                continue;
            };
            let _ = entries.for_each(|entry| {
                // A repo's own config can come from anywhere, and a helper is a program.
                if !matches!(
                    entry.level(),
                    ConfigLevel::ProgramData
                        | ConfigLevel::System
                        | ConfigLevel::XDG
                        | ConfigLevel::Global
                ) {
                    return;
                }
                match entry.value() {
                    // An empty value clears the helpers named before it.
                    Some("") => helpers.clear(),
                    Some(value) => helpers.push(value.to_string()),
                    None => {}
                }
            });
        }
        let request = format!("protocol={protocol}\nhost={host}\n\n");
        helpers
            .iter()
            .find_map(|helper| Self::ask(helper, &request))
    }

    fn ask(helper: &str, request: &str) -> Option<(String, String)> {
        let (program, arguments) = Self::program(helper)?;
        let mut command = Command::new(program);
        command
            .args(arguments)
            .arg("get")
            .env("GCM_INTERACTIVE", "never")
            .env("GIT_TERMINAL_PROMPT", "0")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // CREATE_NO_WINDOW
            command.creation_flags(0x0800_0000);
        }
        let mut child = command.spawn().ok()?;
        // A helper that answers without reading its input closes the pipe early.
        if let Some(mut input) = child.stdin.take() {
            let _ = input.write_all(request.as_bytes());
        }
        let started = Instant::now();
        while child.try_wait().ok()?.is_none() {
            if started.elapsed() > WAIT {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let mut output = String::new();
        child.stdout.take()?.read_to_string(&mut output).ok()?;
        let value = |key: &str| {
            output
                .lines()
                .find_map(|line| line.strip_prefix(key))
                .map(str::to_string)
        };
        Some((value("username=")?, value("password=")?))
    }

    // A full path is used as it is. A short name means `git-credential-<name>`. A shell
    // snippet would need a shell, so it is not used.
    fn program(helper: &str) -> Option<(PathBuf, Vec<String>)> {
        if helper.starts_with('!') {
            return None;
        }
        if Path::new(helper).is_absolute() && Path::new(helper).is_file() {
            return Some((PathBuf::from(helper), Vec::new()));
        }
        let mut words = helper.split_whitespace();
        let first = words.next()?;
        let arguments = words.map(str::to_string).collect();
        if Path::new(first).is_absolute() {
            return Some((PathBuf::from(first), arguments));
        }
        // A relative path would be taken from the folder the app happens to run in.
        if first.contains(['/', '\\']) {
            return None;
        }
        let file = format!("git-credential-{first}{}", std::env::consts::EXE_SUFFIX);
        let found = Self::folders()
            .into_iter()
            .map(|folder| folder.join(&file))
            .find(|candidate| candidate.is_file())?;
        Some((found, arguments))
    }

    // The search path, and the folders of the git installation on it, where git keeps helpers.
    fn folders() -> Vec<PathBuf> {
        let path = std::env::var_os("PATH").unwrap_or_default();
        let mut folders: Vec<PathBuf> = std::env::split_paths(&path).collect();
        let git = format!("git{}", std::env::consts::EXE_SUFFIX);
        let installs: Vec<PathBuf> = folders
            .iter()
            .filter(|folder| folder.join(&git).is_file())
            .filter_map(|folder| folder.parent().map(Path::to_path_buf))
            .collect();
        for install in installs {
            for inner in [
                "mingw64/bin",
                "mingw64/libexec/git-core",
                "libexec/git-core",
            ] {
                folders.push(install.join(inner));
            }
        }
        folders
    }
}
