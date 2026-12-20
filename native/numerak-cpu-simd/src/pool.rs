//! Zero-dependency persistent P-core worker pool for multi-core SIMD dispatch (`std` only).
//!
//! Uses a strict per-generation epoch barrier (`workers_done == num_workers`) plus a
//! Dekker-`SeqCst` hybrid spin/condvar wake protocol so:
//!  - Back-to-back tight synchronous RNS phases wake in sub-microsecond latency with zero syscalls.
//!  - Idle workers park cleanly with zero CPU burn and zero lost wakeups.
//!  - No worker can ever overlap generations or access a previous closure stack frame.
//!  - Automatically detects Apple Silicon performance cores (`hw.perflevel0.physicalcpu`) on macOS.

use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::thread;

#[cfg(target_os = "macos")]
fn detect_perf_core_count() -> usize {
    extern "C" {
        fn sysctlbyname(
            name: *const u8,
            oldp: *mut u8,
            oldlenp: *mut usize,
            newp: *const u8,
            newlen: usize,
        ) -> i32;
    }
    let mut val: u32 = 0;
    let mut len: usize = core::mem::size_of::<u32>();
    let name = b"hw.perflevel0.physicalcpu\0";
    let rc = unsafe {
        sysctlbyname(
            name.as_ptr(),
            (&mut val as *mut u32).cast::<u8>(),
            &mut len,
            core::ptr::null(),
            0,
        )
    };
    if rc == 0 && val >= 1 {
        return val as usize;
    }
    thread::available_parallelism().map(|n| n.get()).unwrap_or(1)
}

#[cfg(not(target_os = "macos"))]
fn detect_perf_core_count() -> usize {
    thread::available_parallelism().map(|n| n.get()).unwrap_or(1)
}

type TaskFn = fn(*const (), usize);

struct PoolShared {
    generation: AtomicU64,
    cur_total: AtomicUsize,
    cur_fn: AtomicUsize,
    cur_ctx: AtomicUsize,
    next_idx: AtomicUsize,
    workers_done: AtomicUsize,
    sleeping_workers: AtomicUsize,
    shutdown: AtomicBool,
    sleep_mu: Mutex<()>,
    wake_workers: Condvar,
}

pub struct SimdThreadPool {
    num_threads: usize,
    num_workers: usize,
    shared: Arc<PoolShared>,
    dispatch_lock: Mutex<()>,
}

impl SimdThreadPool {
    pub fn new(num_threads: usize) -> Self {
        let count = num_threads.max(1);
        let num_workers = count - 1;
        let shared = Arc::new(PoolShared {
            generation: AtomicU64::new(0),
            cur_total: AtomicUsize::new(0),
            cur_fn: AtomicUsize::new(0),
            cur_ctx: AtomicUsize::new(0),
            next_idx: AtomicUsize::new(0),
            workers_done: AtomicUsize::new(0),
            sleeping_workers: AtomicUsize::new(0),
            shutdown: AtomicBool::new(false),
            sleep_mu: Mutex::new(()),
            wake_workers: Condvar::new(),
        });

        // Spawn (count - 1) persistent worker threads; caller thread executes work alongside them
        let mut spawned_workers = 0usize;
        for _ in 0..num_workers {
            let sh = Arc::clone(&shared);
            let res = thread::Builder::new().name("numerak-simd-worker".into()).spawn(move || {
                let mut seen_gen = 0u64;
                loop {
                    let mut cur_gen = sh.generation.load(Ordering::Acquire);
                    if cur_gen == seen_gen {
                        // Brief spin (~150 us) to absorb tight back-to-back BFV phases without OS sleep
                        for _ in 0..4096 {
                            core::hint::spin_loop();
                            cur_gen = sh.generation.load(Ordering::Acquire);
                            if cur_gen != seen_gen || sh.shutdown.load(Ordering::Acquire) {
                                break;
                            }
                        }
                    }
                    if cur_gen == seen_gen {
                        // Strict SeqCst Dekker handoff into condvar wait (zero lost wakeups)
                        let mut guard = sh.sleep_mu.lock().unwrap();
                        sh.sleeping_workers.fetch_add(1, Ordering::SeqCst);
                        loop {
                            cur_gen = sh.generation.load(Ordering::SeqCst);
                            if cur_gen != seen_gen || sh.shutdown.load(Ordering::SeqCst) {
                                break;
                            }
                            guard = sh.wake_workers.wait(guard).unwrap();
                        }
                        sh.sleeping_workers.fetch_sub(1, Ordering::SeqCst);
                        drop(guard);
                    }
                    if sh.shutdown.load(Ordering::Acquire) {
                        return;
                    }
                    seen_gen = cur_gen;

                    let total = sh.cur_total.load(Ordering::Relaxed);
                    let fn_addr = sh.cur_fn.load(Ordering::Relaxed);
                    let ctx_ptr = sh.cur_ctx.load(Ordering::Relaxed);
                    let f: TaskFn = unsafe { core::mem::transmute(fn_addr) };

                    loop {
                        let idx = sh.next_idx.fetch_add(1, Ordering::Relaxed);
                        if idx >= total {
                            break;
                        }
                        f(ctx_ptr as *const (), idx);
                    }

                    // Strict epoch exit: guarantees all writes in `f` happen-before caller resumes
                    sh.workers_done.fetch_add(1, Ordering::Release);
                }
            });
            if res.is_ok() {
                spawned_workers += 1;
            }
        }

        Self {
            num_threads: spawned_workers + 1,
            num_workers: spawned_workers,
            shared,
            dispatch_lock: Mutex::new(()),
        }
    }

    #[inline]
    pub fn thread_count(&self) -> usize {
        self.num_threads
    }

    /// Executes `f(0..total)` concurrently across all P-core threads (caller + workers)
    /// with a strict per-generation worker-join barrier.
    pub fn parallel_for<F>(&self, total: usize, f: F)
    where
        F: Fn(usize) + Sync,
    {
        if total == 0 {
            return;
        }
        if total == 1 || self.num_workers == 0 {
            for i in 0..total {
                f(i);
            }
            return;
        }

        fn trampoline<F: Fn(usize) + Sync>(ctx: *const (), idx: usize) {
            let func = unsafe { &*(ctx as *const F) };
            func(idx);
        }

        let _serial = self.dispatch_lock.lock().unwrap();
        let next_gen = self.shared.generation.load(Ordering::Relaxed).wrapping_add(1);

        self.shared.cur_total.store(total, Ordering::Relaxed);
        self.shared.cur_fn.store(trampoline::<F> as *const () as usize, Ordering::Relaxed);
        self.shared.cur_ctx.store((&f as *const F) as usize, Ordering::Relaxed);
        self.shared.next_idx.store(0, Ordering::Relaxed);
        self.shared.workers_done.store(0, Ordering::Relaxed);

        // Publish epoch with SeqCst so every worker either sees next_gen or is visible in sleeping_workers
        self.shared.generation.store(next_gen, Ordering::SeqCst);

        if self.shared.sleeping_workers.load(Ordering::SeqCst) > 0 {
            let _guard = self.shared.sleep_mu.lock().unwrap();
            self.shared.wake_workers.notify_all();
        }

        // Caller participates directly in dynamic work-stealing
        loop {
            let idx = self.shared.next_idx.fetch_add(1, Ordering::Relaxed);
            if idx >= total {
                break;
            }
            f(idx);
        }

        // Wait for ALL workers to complete and detach from this epoch before returning
        while self.shared.workers_done.load(Ordering::Acquire) < self.num_workers {
            core::hint::spin_loop();
        }
    }
}

static GLOBAL_POOL: OnceLock<SimdThreadPool> = OnceLock::new();

pub fn global_pool() -> &'static SimdThreadPool {
    GLOBAL_POOL.get_or_init(|| SimdThreadPool::new(detect_perf_core_count()))
}
