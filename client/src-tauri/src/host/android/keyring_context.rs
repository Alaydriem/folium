use android_native_keyring_store::Store;
use jni::JavaVM;
use jni::objects::GlobalRef;

// Lends the Android context to the keyring store while the store is made.
pub(crate) struct KeyringContext;

impl KeyringContext {
    // The store keeps its own reference to the context. The shared one must be empty again when
    // Tauri starts, because Tauri sets it and stops the app when one is there.
    pub(crate) fn install(vm: &JavaVM, context: &GlobalRef) -> Result<(), anyhow::Error> {
        // SAFETY: both pointers are valid during this call, and only the main
        // thread sets or releases this context.
        let store = unsafe {
            ndk_context::initialize_android_context(
                vm.get_java_vm_pointer().cast(),
                context.as_obj().as_raw().cast(),
            );
            let store = Store::new();
            ndk_context::release_android_context();
            store
        };
        // Some of these errors hold bytes, so only the text goes on.
        keyring_core::set_default_store(store.map_err(|e| anyhow::anyhow!("keyring: {e}"))?);
        Ok(())
    }
}
