//! Keeps the app to one running copy. Two copies would both talk to the mouse
//! and both switch configs, and closing to the tray makes a second start easy.

use std::ptr::null;
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, WAIT_ABANDONED, WAIT_OBJECT_0};
use windows_sys::Win32::System::Threading::{
    CreateEventW, CreateMutexW, SetEvent, WaitForSingleObject, INFINITE,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY};

/// How long a second copy waits for the first one to end. Restarting after an
/// update starts the new copy shortly before the old one exits.
const HANDOVER_MS: u32 = 1500;

/// Development builds may run next to the installed app.
const NAME: &str = if cfg!(debug_assertions) {
    "Local\\com.ipi.flyprodriver.debug"
} else {
    "Local\\com.ipi.flyprodriver"
};

/// Held by the running copy; dropping it lets another copy take over.
pub struct Instance {
    mutex: HANDLE,
    show: HANDLE,
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(Some(0)).collect()
}

/// Returns `None` if another copy is running; that copy is asked to show its window.
/// Call it from the main thread: Windows ties the lock to the calling thread.
pub fn acquire() -> Option<Instance> {
    acquire_named(NAME, HANDOVER_MS)
}

fn acquire_named(name: &str, handover_ms: u32) -> Option<Instance> {
    let mutex_name = wide(&format!("{name}.lock"));
    let event_name = wide(&format!("{name}.show"));
    unsafe {
        let mutex = CreateMutexW(null(), 0, mutex_name.as_ptr());
        let show = CreateEventW(null(), 0, 0, event_name.as_ptr());
        let instance = Instance { mutex, show };
        // Without a lock to check, starting twice beats not starting at all.
        if mutex == 0 || show == 0 || owns(WaitForSingleObject(mutex, 0)) {
            return Some(instance);
        }
        // Windows only lets the running copy come to the front if we allow it.
        AllowSetForegroundWindow(ASFW_ANY);
        SetEvent(show);
        owns(WaitForSingleObject(mutex, handover_ms)).then_some(instance)
    }
}

/// An abandoned lock belonged to a copy that ended without releasing it.
fn owns(wait_result: u32) -> bool {
    wait_result == WAIT_OBJECT_0 || wait_result == WAIT_ABANDONED
}

impl Instance {
    /// Calls `on_show` whenever another copy was started.
    pub fn listen(&self, on_show: impl Fn() + Send + 'static) {
        let show = self.show;
        if show == 0 {
            return;
        }
        std::thread::spawn(move || {
            while unsafe { WaitForSingleObject(show, INFINITE) } == WAIT_OBJECT_0 {
                on_show();
            }
        });
    }
}

impl Drop for Instance {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.mutex);
            CloseHandle(self.show);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::channel;
    use std::time::Duration;

    #[test]
    fn second_copy_wakes_the_first_and_gives_up() {
        let name = format!("Local\\ipi-test-show-{}", std::process::id());
        let first = acquire_named(&name, 0).expect("first copy runs");
        let (tx, rx) = channel();
        first.listen(move || tx.send(()).unwrap());
        // The lock belongs to a thread, so the second copy needs its own.
        let second = std::thread::spawn(move || acquire_named(&name, 50).is_some());
        assert!(!second.join().unwrap());
        rx.recv_timeout(Duration::from_secs(5)).expect("first copy is told to show");
        // Keep the handles open: the listener thread still waits on them.
        std::mem::forget(first);
    }

    #[test]
    fn next_copy_takes_over_when_the_first_ends() {
        let name = format!("Local\\ipi-test-handover-{}", std::process::id());
        let (ready_tx, ready_rx) = channel();
        let first_name = name.clone();
        let first = std::thread::spawn(move || {
            let held = acquire_named(&first_name, 0).expect("first copy runs");
            ready_tx.send(()).unwrap();
            std::thread::sleep(Duration::from_millis(100));
            std::mem::forget(held); // like a process that simply exits
        });
        ready_rx.recv().unwrap();
        assert!(acquire_named(&name, 5000).is_some());
        first.join().unwrap();
    }
}
