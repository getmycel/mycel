//! Mycel's plugins, built into the app by the mycel-plugins crate
//! (getmycel/mycel-plugins): the native counterpart of the web app's plugin
//! catalog (`withPluginCatalog`). `@mycel/<name>:<version>` resolves here
//! instead of on Typst Universe.

pub(crate) use mycel_plugins::{files, specs};
