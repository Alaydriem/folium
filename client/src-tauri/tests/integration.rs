// Tests that need a real git remote. One `mod` line for each mirrored file below.
mod services {
    mod backup {
        mod backup_service;
    }
    mod relay {
        mod fake_server;
        mod relay_channel;
        pub(crate) mod relay_device;
        mod relay_service;
        pub(crate) mod tap;
    }
    mod reports {
        mod usage;
    }
    mod sync {
        mod add_sync;
        mod author;
        mod clone_login;
        mod clone_progress;
        mod engine;
        pub(crate) mod engine_app;
        pub(crate) mod git;
        mod kill;
        mod leave;
        mod left_lock;
        mod local_versions;
        mod look;
        mod many;
        mod mover;
        mod note_dates;
        mod notice;
        mod pause;
        mod push_hold;
        mod refusing;
        mod remote_address;
        mod repo_provisioner;
        mod stop;
        mod stuck;
        mod sync_setup;
        mod trouble;
        mod unsent;
        mod version_keeper;
        mod version_times;
        mod waiting_run;
        pub(crate) mod world;
    }
}
