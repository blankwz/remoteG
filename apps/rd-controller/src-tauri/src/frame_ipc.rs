//! Optional bounded video delivery experiment using Tauri's ordered Channel interceptor.
//! Release and the default debug configuration retain the framework's transport.
use tauri::ipc::{Channel, InvokeResponseBody};

#[derive(Clone)]
pub struct VideoChannel {
    channel: Channel<InvokeResponseBody>,
    #[cfg(debug_assertions)]
    _registration: Option<std::sync::Arc<experimental::Registration>>,
}
impl VideoChannel {
    pub fn new(channel: Channel<InvokeResponseBody>, _webview: &tauri::Webview) -> Self {
        #[cfg(debug_assertions)]
        let registration = {
            use tauri::Manager;
            _webview
                .try_state::<experimental::Registry>()
                .map(|registry| {
                    std::sync::Arc::new(registry.register(_webview.label(), channel.id()))
                })
        };
        Self {
            channel,
            #[cfg(debug_assertions)]
            _registration: registration,
        }
    }
    pub fn send(&self, body: InvokeResponseBody) -> tauri::Result<()> {
        self.channel.send(body)
    }
}

pub fn configure(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    #[cfg(debug_assertions)]
    {
        experimental::configure(builder)
    }
    #[cfg(not(debug_assertions))]
    {
        builder
    }
}

#[cfg(debug_assertions)]
mod experimental {
    use std::{
        collections::HashMap,
        sync::{Arc, Mutex},
    };
    use tauri::ipc::InvokeResponseBody;

    type Entries = HashMap<(String, u32), usize>;
    #[derive(Clone, Default)]
    pub(super) struct Registry(Arc<Mutex<Entries>>);
    pub(super) struct Registration {
        registry: Registry,
        key: (String, u32),
    }
    impl Registry {
        pub(super) fn register(&self, label: &str, id: u32) -> Registration {
            let key = (label.to_owned(), id);
            *self
                .0
                .lock()
                .expect("frame IPC registrations")
                .entry(key.clone())
                .or_default() += 1;
            Registration {
                registry: self.clone(),
                key,
            }
        }
        fn contains(&self, label: &str, id: u32) -> bool {
            self.0
                .lock()
                .is_ok_and(|entries| entries.contains_key(&(label.to_owned(), id)))
        }
    }
    impl Drop for Registration {
        fn drop(&mut self) {
            if let Ok(mut entries) = self.registry.0.lock()
                && let Some(count) = entries.get_mut(&self.key)
            {
                *count -= 1;
                if *count == 0 {
                    entries.remove(&self.key);
                }
            }
        }
    }
    fn parse_limit(raw: Option<&str>) -> Result<usize, &'static str> {
        let Some(raw) = raw else {
            return Ok(0);
        };
        let value: usize = raw.parse().map_err(|_| "expected 0 or 1024..32768 bytes")?;
        if value == 0 || (1024..=32768).contains(&value) {
            Ok(value)
        } else {
            Err("expected 0 or 1024..32768 bytes")
        }
    }
    fn try_inline(
        body: &InvokeResponseBody,
        registered: bool,
        callback: u32,
        index: usize,
        limit: usize,
        eval: impl FnOnce(String) -> bool,
    ) -> bool {
        let InvokeResponseBody::Raw(bytes) = body else {
            return false;
        };
        // Only explicitly registered video routes, never arbitrary terminal/file bytes.
        // Smaller messages already use the framework's direct path.
        if !registered
            || limit == 0
            || bytes.len() < 1024
            || bytes.len() > limit
            || bytes.first() != Some(&1)
        {
            return false;
        }
        let Ok(array) = serde_json::to_string(bytes) else {
            return false;
        };
        eval(format!(
            "window.__TAURI_INTERNALS__.runCallback({callback}, {{ message: new Uint8Array({array}).buffer, index: {index} }})"
        ))
    }
    pub(super) fn configure(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
        let raw = std::env::var("RD_EXPERIMENT_FRAME_INLINE_BYTES").ok();
        let limit = parse_limit(raw.as_deref()).unwrap_or_else(|reason| {
            tracing::warn!(
                reason,
                "invalid experimental frame IPC limit; using framework default"
            );
            0
        });
        let mode = if limit == 0 {
            "default-channel"
        } else {
            "experimental-inline"
        };
        println!("RD_FRAME_IPC_CONFIG={{\"mode\":\"{mode}\",\"inlineLimitBytes\":{limit}}}");
        if limit == 0 {
            return builder;
        }
        let registry = Registry::default();
        builder.manage(registry.clone()).channel_interceptor(
            move |webview, callback, index, body| {
                try_inline(
                    body,
                    registry.contains(webview.label(), callback.0),
                    callback.0,
                    index,
                    limit,
                    |script| webview.eval(script).is_ok(),
                )
            },
        )
    }
    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn configuration_is_opt_in_and_bounded() {
            for raw in [None, Some("0")] {
                assert_eq!(parse_limit(raw), Ok(0));
            }
            for value in [1024, 16384, 32768] {
                assert_eq!(parse_limit(Some(&value.to_string())), Ok(value));
            }
            for raw in ["", "1", "1023", "32769", "-1", "NaN"] {
                assert!(parse_limit(Some(raw)).is_err());
            }
        }
        #[test]
        fn channel_leases_are_scoped_counted_and_removed_after_last_owner() {
            let registry = Registry::default();
            let a = Arc::new(registry.register("main", 7));
            let clone = a.clone();
            let b = registry.register("main", 7);
            assert!(registry.contains("main", 7));
            assert!(!registry.contains("other", 7));
            drop(a);
            drop(b);
            assert!(registry.contains("main", 7));
            drop(clone);
            assert!(!registry.contains("main", 7));
        }
        #[test]
        fn only_registered_bounded_video_is_intercepted_and_failed_eval_falls_back() {
            let mut bytes = vec![0; 2048];
            bytes[0] = 1;
            let body = InvokeResponseBody::Raw(bytes.clone());
            assert!(try_inline(&body, true, 12, 9, 2048, |script| {
                assert!(script.starts_with("window.__TAURI_INTERNALS__.runCallback(12, "));
                assert!(script.ends_with(".buffer, index: 9 })"));
                let array = script
                    .split("new Uint8Array(")
                    .nth(1)
                    .unwrap()
                    .split(").buffer")
                    .next()
                    .unwrap();
                assert_eq!(serde_json::from_str::<Vec<u8>>(array).unwrap(), bytes);
                true
            }));
            assert!(!try_inline(&body, true, 12, 9, 2048, |_| false));
            for (registered, limit) in [(false, 2048), (true, 0), (true, 1024)] {
                assert!(!try_inline(&body, registered, 12, 9, limit, |_| panic!(
                    "must use default path"
                )));
            }
            for value in [0, 2, 3, 255] {
                let mut data = bytes.clone();
                data[0] = value;
                assert!(!try_inline(
                    &InvokeResponseBody::Raw(data),
                    true,
                    12,
                    9,
                    2048,
                    |_| panic!("not video")
                ));
            }
            assert!(!try_inline(
                &InvokeResponseBody::Json("{}".into()),
                true,
                12,
                9,
                2048,
                |_| panic!("not raw")
            ));
        }
    }
}
