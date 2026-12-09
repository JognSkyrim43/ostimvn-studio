// OStim VN Studio, the desktop app: a portable exe that serves the Studio's web UI and API on 127.0.0.1 and shows
// it in a window. GPL-3.0-or-later (it links tools/osv-anim, GPL-3.0-or-later). The window lives in main.rs; this
// library is the server, testable without a window.

pub mod assets;
pub mod gamedata;
pub mod gameindex;
pub mod layout;
pub mod mcp;
pub mod mo2;
pub mod mock;
pub mod platform;
pub mod server;
pub mod settings;
pub mod snapshot;
pub mod studio;
pub mod util;
