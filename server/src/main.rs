use std::io::Write;
use std::time::SystemTime;

use common::curia;
use folium_server::{App, Commands, Config, ConsoleLog, Shutdown};
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> Result<(), anyhow::Error> {
    let config = Config::new()?;
    let app = App::open(&config.data, config.behind_proxy)?;
    let words: Vec<String> = std::env::args().skip(1).collect();
    if !words.is_empty() {
        let answer = Commands::new(&app).run(&words, SystemTime::now())?;
        writeln!(std::io::stdout(), "{answer}")?;
        return Ok(());
    }

    ConsoleLog::install()?;
    let listener = TcpListener::bind(config.listen).await?;
    curia::info!("the server started", {
        people: app.accounts().people()?.len(),
        behind_proxy: config.behind_proxy,
    });
    // Open streams never end by themselves, so a stop does not wait for them.
    tokio::select! {
        result = app.serve(listener) => result?,
        result = Shutdown::asked() => result?,
    }
    Ok(())
}
