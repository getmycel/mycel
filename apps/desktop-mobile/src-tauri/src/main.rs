//! Desktop entry point of the Mycel app.
// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::ExitCode;

fn main() -> ExitCode {
    // `--thumbnail <input> <output> [size]`: file managers ask for a .mycel's
    // preview this way (`linux/mycel.thumbnailer`); no window opens.
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Some(result) = mycel_app_lib::thumbnail::command(&args) {
        return match result {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => {
                eprintln!("mycel-app: {error}");
                ExitCode::FAILURE
            }
        };
    }
    mycel_app_lib::run();
    ExitCode::SUCCESS
}
