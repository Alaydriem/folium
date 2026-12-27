use std::path::PathBuf;
use std::sync::{LazyLock, OnceLock};

use jni::objects::{GlobalRef, JObject, JString, JValue};
use jni::{JNIEnv, JavaVM};
use tauri_plugin_curia::curia;

use super::KeyringContext;
use crate::app_paths::AppPaths;
use crate::core_setup::CoreSetup;
use crate::host::{JobRuns, OpenRequest};
use crate::services::sync::RunAnswer;

static BRIDGE: OnceLock<AndroidBridge> = OnceLock::new();
// Why something of the bridge is missing. The log starts later, so it is told then.
static FAULT: OnceLock<String> = OnceLock::new();
static JOBS: LazyLock<JobRuns> = LazyLock::new(JobRuns::new);

// What `SyncBridge.prepare` gave to this process.
pub(crate) struct AndroidBridge {
    vm: JavaVM,
    // The Kotlin object. A thread that Rust made cannot find its class by name.
    kotlin: GlobalRef,
    setup: CoreSetup,
}

impl AndroidBridge {
    pub(crate) fn get() -> Option<&'static Self> {
        BRIDGE.get()
    }

    pub(crate) fn compare(window: &CoreSetup) {
        if let Some(fault) = FAULT.get() {
            curia::error!("the Android bridge is not complete", { "error": fault.clone() });
        }
        let Some(bridge) = Self::get() else {
            curia::error!("the Android bridge is not there");
            return;
        };
        bridge.setup.compare(window);
    }

    // Calls a method of the Kotlin object that takes these texts, then perhaps a time, and gives
    // nothing back. It works from any thread.
    pub(crate) fn call(
        name: &str,
        texts: &[&str],
        at_ms: Option<u64>,
    ) -> Result<(), anyhow::Error> {
        let bridge =
            Self::get().ok_or_else(|| anyhow::anyhow!("the Android bridge is not there"))?;
        let mut env = bridge.vm.attach_current_thread()?;
        let called = env.with_local_frame(8, |env| {
            let mut signature = "Ljava/lang/String;".repeat(texts.len());
            let mut strings = Vec::new();
            for text in texts {
                strings.push(env.new_string(text)?);
            }
            let mut values: Vec<JValue> = strings.iter().map(|text| JValue::Object(text)).collect();
            if let Some(at_ms) = at_ms {
                signature.push('J');
                values.push(JValue::Long(i64::try_from(at_ms).unwrap_or(i64::MAX)));
            }
            env.call_method(&bridge.kotlin, name, format!("({signature})V"), &values)
                .map(|_| ())
        });
        Self::clear_exception(&mut env);
        Ok(called?)
    }

    // True when the system must try again.
    fn run_job(&self, id: &str) -> Result<bool, anyhow::Error> {
        let core = self.setup.core()?;
        curia::info!("a job of the system began");
        let stop = JOBS.begin(id);
        let answer = tauri::async_runtime::block_on(core.sync.run_waiting(stop.clone()));
        let again = matches!(answer, RunAnswer::Again);
        curia::info!("a job of the system ended", {
            "again": again,
            "stopped": stop.is_stopped(),
        });
        Ok(again)
    }

    fn prepare(
        env: &mut JNIEnv,
        kotlin: &JObject,
        context: &JObject,
        folders: [&JString; 3],
    ) -> Result<Self, anyhow::Error> {
        let vm = env.get_java_vm()?;
        let context = env.new_global_ref(context)?;
        let kotlin = env.new_global_ref(kotlin)?;

        let package = env
            .call_method(&context, "getPackageName", "()Ljava/lang/String;", &[])?
            .l()?;
        // The package is the identifier of the app.
        let service = CoreSetup::keyring_service(&Self::text(env, &package.into())?);
        let [data_dir, cache_dir, log_dir] = folders;
        let paths = AppPaths::new(
            PathBuf::from(Self::text(env, data_dir)?),
            PathBuf::from(Self::text(env, cache_dir)?),
        );
        let log_dir = PathBuf::from(Self::text(env, log_dir)?);

        // Notes work without it, and a sync says that it has no token.
        if let Err(e) = KeyringContext::install(&vm, &context) {
            let _ = FAULT.set(e.to_string());
        }
        Ok(Self {
            vm,
            kotlin,
            setup: CoreSetup::new(paths, log_dir, service),
        })
    }

    fn text(env: &mut JNIEnv, value: &JString) -> Result<String, anyhow::Error> {
        Ok(env.get_string(value)?.into())
    }

    #[cfg(debug_assertions)]
    fn token_read(&self) -> Result<bool, anyhow::Error> {
        let core = self.setup.core()?;
        let repos = tauri::async_runtime::block_on(core.repos.list())?;
        for repo in repos {
            if core.tokens.get(&repo.id)?.is_some() {
                return Ok(true);
            }
        }
        Ok(false)
    }

    // An open Java exception would stop the app as soon as Java goes on. Its text goes to the log
    // of Android.
    fn clear_exception(env: &mut JNIEnv) {
        if env.exception_check().unwrap_or(false) {
            let _ = env.exception_describe();
            let _ = env.exception_clear();
        }
    }

    #[unsafe(no_mangle)]
    #[allow(non_snake_case)]
    pub extern "system" fn Java_com_alaydriem_folium_sync_SyncBridge_nativePrepare<'local>(
        mut env: JNIEnv<'local>,
        kotlin: JObject<'local>,
        context: JObject<'local>,
        data_dir: JString<'local>,
        cache_dir: JString<'local>,
        log_dir: JString<'local>,
    ) -> JString<'local> {
        let folders = [&data_dir, &cache_dir, &log_dir];
        match Self::prepare(&mut env, &kotlin, &context, folders) {
            Ok(bridge) => drop(BRIDGE.set(bridge)),
            Err(e) => drop(FAULT.set(e.to_string())),
        }
        Self::clear_exception(&mut env);
        FAULT
            .get()
            .and_then(|fault| env.new_string(fault).ok())
            .unwrap_or_default()
    }

    #[unsafe(no_mangle)]
    #[allow(non_snake_case)]
    pub extern "system" fn Java_com_alaydriem_folium_sync_SyncBridge_nativeRun<'local>(
        mut env: JNIEnv<'local>,
        _kotlin: JObject<'local>,
        id: JString<'local>,
    ) -> jni::sys::jboolean {
        let id = Self::text(&mut env, &id).unwrap_or_default();
        Self::clear_exception(&mut env);
        // With no core there is no answer, so the system tries again.
        let again = Self::get().is_none_or(|bridge| {
            bridge.run_job(&id).unwrap_or_else(|e| {
                curia::error!("a job of the system could not start", { "error": e.to_string() });
                true
            })
        });
        JOBS.end(&id);
        again.into()
    }

    #[unsafe(no_mangle)]
    #[allow(non_snake_case)]
    pub extern "system" fn Java_com_alaydriem_folium_sync_SyncBridge_nativeOpened<'local>(
        mut env: JNIEnv<'local>,
        _kotlin: JObject<'local>,
        repo_id: JString<'local>,
    ) {
        if let Ok(repo_id) = Self::text(&mut env, &repo_id) {
            OpenRequest::put(repo_id);
        }
        Self::clear_exception(&mut env);
    }

    #[unsafe(no_mangle)]
    #[allow(non_snake_case)]
    pub extern "system" fn Java_com_alaydriem_folium_sync_SyncBridge_nativeStop<'local>(
        mut env: JNIEnv<'local>,
        _kotlin: JObject<'local>,
        id: JString<'local>,
    ) {
        if let Ok(id) = Self::text(&mut env, &id) {
            JOBS.stop(&id);
        }
        Self::clear_exception(&mut env);
    }

    #[cfg(debug_assertions)]
    #[unsafe(no_mangle)]
    #[allow(non_snake_case)]
    pub extern "system" fn Java_com_alaydriem_folium_sync_TokenCheckReceiver_nativeTokenRead<
        'local,
    >(
        mut env: JNIEnv<'local>,
        _receiver: JObject<'local>,
    ) -> jni::sys::jboolean {
        let read = Self::get().is_some_and(|bridge| bridge.token_read().unwrap_or(false));
        Self::clear_exception(&mut env);
        read.into()
    }
}
