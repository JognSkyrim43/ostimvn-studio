//! What the Studio can tell about where it runs: from MO2 (inside its virtual file system), the game's Data folder,
//! the MO2 instance that started it, and whether the WebView2 runtime is installed. Windows only; elsewhere the
//! answers are "no" and the app works from the settings alone.

use std::path::{Path, PathBuf};

/// A folder that looks like Skyrim's Data: it has Skyrim.esm, or an SKSE folder and a meshes or scripts folder.
pub fn is_data_dir(d: &Path) -> bool {
    let has = |n: &str| std::fs::read_dir(d).into_iter().flatten().flatten().any(|e| e.file_name().to_string_lossy().eq_ignore_ascii_case(n));
    has("Skyrim.esm") || (has("SKSE") && (has("meshes") || has("scripts")))
}

/// The Data folder above (or at) one of `starts`: run from MO2, the exe sits in Data/Tools/<folder>/ of the VFS
/// and MO2 sets the working folder there too.
pub fn find_data_dir(starts: &[PathBuf]) -> Option<PathBuf> {
    for s in starts {
        for a in s.ancestors() {
            if a.file_name().is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case("Data")) && is_data_dir(a) {
                return Some(a.to_path_buf());
            }
        }
    }
    None
}

#[derive(Debug, Default, Clone)]
pub struct Env {
    /// Started by MO2 (its VFS DLL is loaded, or the parent process is ModOrganizer.exe).
    pub under_mo2: bool,
    /// The game Data folder as this process sees it.
    pub data: Option<PathBuf>,
    /// The MO2 instance that started the app (its ModOrganizer.ini folder), when it can be told.
    pub mo2_instance: Option<PathBuf>,
    /// Data folders of installed games (registry), for a mod manager that deploys into the game folder.
    pub game_data: Vec<PathBuf>,
}

pub fn detect() -> Env {
    let exe = std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf));
    let cwd = std::env::current_dir().ok();
    let starts: Vec<PathBuf> = exe.into_iter().chain(cwd).collect();
    let data = find_data_dir(&starts);
    let parent = win::parent_exe();
    let parent_is_mo2 = parent.as_ref().and_then(|p| p.file_name()).is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case("ModOrganizer.exe"));
    let under_mo2 = win::usvfs_loaded() || parent_is_mo2;
    let mo2_instance = if parent_is_mo2 { parent.as_ref().and_then(|p| win::instance_of(p)) } else { None };
    Env { under_mo2, data, mo2_instance, game_data: win::game_data_dirs() }
}

pub use win::{open_url, show_message, usvfs_loaded, webview2_version};

/// The exe as a file outside MO2's VFS: run from MO2 through the Data folder (`Data/Tools/...`), the file is in one of
/// the instance's mod folders (or its overwrite folder), which exist outside the VFS too.
pub fn real_exe(exe: &Path, mods: Option<&Path>, overwrite: Option<&Path>) -> PathBuf {
    let Some(data) = exe.parent().and_then(|d| find_data_dir(&[d.to_path_buf()])) else { return exe.to_path_buf() };
    let Ok(rel) = exe.strip_prefix(&data) else { return exe.to_path_buf() };
    let mod_dirs = mods.map(|m| std::fs::read_dir(m).into_iter().flatten().flatten().map(|e| e.path()).collect::<Vec<_>>()).unwrap_or_default();
    overwrite.map(Path::to_path_buf).into_iter().chain(mod_dirs).map(|d| d.join(rel)).find(|p| p.is_file()).unwrap_or_else(|| exe.to_path_buf())
}

/// Starts `exe` from Windows' shell (Explorer starts it, not this process), so MO2's VFS is not hooked into it.
pub fn start_from_shell(exe: &Path) -> bool {
    let explorer = std::env::var_os("WINDIR").map(|w| PathBuf::from(w).join("explorer.exe")).unwrap_or_else(|| PathBuf::from("explorer.exe"));
    std::process::Command::new(explorer).arg(exe).spawn().is_ok()
}

#[cfg(windows)]
mod win {
    use std::ffi::OsString;
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use std::path::{Path, PathBuf};
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::Threading::{GetCurrentProcessId, OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION};
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;

    fn wide(s: &str) -> Vec<u16> {
        std::ffi::OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    pub fn usvfs_loaded() -> bool {
        ["usvfs_x64.dll", "usvfs_x86.dll"].iter().any(|n| unsafe { !GetModuleHandleW(wide(n).as_ptr()).is_null() })
    }

    /// The full path of the parent process's exe.
    pub fn parent_exe() -> Option<PathBuf> {
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap == INVALID_HANDLE_VALUE {
                return None;
            }
            let me = GetCurrentProcessId();
            let mut e: PROCESSENTRY32W = std::mem::zeroed();
            e.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut parent = None;
            if Process32FirstW(snap, &mut e) != 0 {
                loop {
                    if e.th32ProcessID == me {
                        parent = Some(e.th32ParentProcessID);
                        break;
                    }
                    if Process32NextW(snap, &mut e) == 0 {
                        break;
                    }
                }
            }
            CloseHandle(snap);
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, parent?);
            if h.is_null() {
                return None;
            }
            let mut buf = [0u16; 1024];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut len) != 0;
            CloseHandle(h);
            ok.then(|| PathBuf::from(OsString::from_wide(&buf[..len as usize])))
        }
    }

    /// The instance a running ModOrganizer.exe uses: portable (ModOrganizer.ini next to it), else the global
    /// instance MO2 last opened (its registry setting).
    pub fn instance_of(mo2_exe: &Path) -> Option<PathBuf> {
        let dir = mo2_exe.parent()?;
        if dir.join("ModOrganizer.ini").is_file() {
            return Some(dir.to_path_buf());
        }
        let key = RegKey::predef(HKEY_CURRENT_USER).open_subkey("Software\\Mod Organizer Team\\Mod Organizer").ok()?;
        let name: String = key.get_value("CurrentInstance").ok()?;
        let d = dirs::data_local_dir()?.join("ModOrganizer").join(name);
        d.join("ModOrganizer.ini").is_file().then_some(d)
    }

    pub fn game_data_dirs() -> Vec<PathBuf> {
        let mut out = Vec::new();
        let lm = RegKey::predef(HKEY_LOCAL_MACHINE);
        for game in ["Skyrim Special Edition", "Skyrim VR"] {
            for base in ["SOFTWARE\\WOW6432Node\\Bethesda Softworks\\", "SOFTWARE\\Bethesda Softworks\\"] {
                if let Ok(k) = lm.open_subkey(format!("{base}{game}")) {
                    if let Ok(p) = k.get_value::<String, _>("installed path") {
                        let d = PathBuf::from(p).join("Data");
                        if d.is_dir() && !out.contains(&d) {
                            out.push(d);
                        }
                    }
                }
            }
        }
        out
    }

    /// The WebView2 runtime's version from EdgeUpdate's client key (machine-wide, then per account); a missing key
    /// or 0.0.0.0 means the runtime is not installed.
    pub fn webview2_version() -> Option<String> {
        const CLIENT: &str = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
        let keys = [
            (HKEY_LOCAL_MACHINE, format!("SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{CLIENT}")),
            (HKEY_LOCAL_MACHINE, format!("SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\{CLIENT}")),
            (HKEY_CURRENT_USER, format!("Software\\Microsoft\\EdgeUpdate\\Clients\\{CLIENT}")),
        ];
        keys.iter().find_map(|(root, path)| {
            let v: String = RegKey::predef(*root).open_subkey(path).ok()?.get_value("pv").ok()?;
            (!v.is_empty() && v != "0.0.0.0").then_some(v)
        })
    }

    pub fn show_message(title: &str, text: &str, ok_cancel: bool) -> bool {
        use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, IDOK, MB_ICONWARNING, MB_OK, MB_OKCANCEL};
        let flags = MB_ICONWARNING | if ok_cancel { MB_OKCANCEL } else { MB_OK };
        unsafe { MessageBoxW(std::ptr::null_mut(), wide(text).as_ptr(), wide(title).as_ptr(), flags) == IDOK }
    }

    pub fn open_url(url: &str) {
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        unsafe {
            ShellExecuteW(std::ptr::null_mut(), wide("open").as_ptr(), wide(url).as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL);
        }
    }
}

#[cfg(not(windows))]
mod win {
    use std::path::{Path, PathBuf};
    pub fn usvfs_loaded() -> bool {
        false
    }
    pub fn parent_exe() -> Option<PathBuf> {
        None
    }
    pub fn instance_of(_: &Path) -> Option<PathBuf> {
        None
    }
    pub fn game_data_dirs() -> Vec<PathBuf> {
        Vec::new()
    }
    pub fn webview2_version() -> Option<String> {
        Some("not windows".into())
    }
    pub fn show_message(title: &str, text: &str, _ok_cancel: bool) -> bool {
        eprintln!("{title}: {text}");
        false
    }
    pub fn open_url(_: &str) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn data_dir_above_the_exe() {
        let t = tempfile::tempdir().unwrap();
        let data = t.path().join("Skyrim Special Edition").join("Data");
        let tools = data.join("Tools").join("OStim VN Studio");
        std::fs::create_dir_all(&tools).unwrap();
        assert_eq!(find_data_dir(&[tools.clone()]), None);
        std::fs::write(data.join("Skyrim.esm"), b"").unwrap();
        assert_eq!(find_data_dir(&[t.path().to_path_buf(), tools]), Some(data));
    }

    #[test]
    fn real_exe_in_a_mod_folder() {
        let t = tempfile::tempdir().unwrap();
        let data = t.path().join("Game").join("Data");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::write(data.join("Skyrim.esm"), b"").unwrap();
        let virt = data.join("Tools").join("OStim VN Studio").join("OStimVNStudio.exe");
        let mods = t.path().join("mods");
        let real = mods.join("OStim VN Studio").join("Tools").join("OStim VN Studio").join("OStimVNStudio.exe");
        std::fs::create_dir_all(real.parent().unwrap()).unwrap();
        std::fs::create_dir_all(mods.join("Other")).unwrap();
        std::fs::write(&real, b"").unwrap();
        assert_eq!(real_exe(&virt, Some(&mods), None), real);
        let elsewhere = t.path().join("tools").join("OStimVNStudio.exe");
        assert_eq!(real_exe(&elsewhere, Some(&mods), None), elsewhere);
    }
}
