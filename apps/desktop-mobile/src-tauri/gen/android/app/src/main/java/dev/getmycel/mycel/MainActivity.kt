package dev.getmycel.mycel

import android.os.Bundle
import android.view.ActionMode
import android.view.Menu
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  private var webView: WebView? = null

  /** Set by the web app (`MycelAndroid.editorFocus`) while the document editor has focus. */
  @Volatile private var editorFocused = false

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    this.webView = webView
    // Called before the first page loads, so the interface is there from the start.
    webView.addJavascriptInterface(EditorBridge(), "MycelAndroid")
  }

  /** What the web app tells the activity. It only ever passes a flag. */
  private inner class EditorBridge {
    @JavascriptInterface
    fun editorFocus(focused: Boolean) {
      editorFocused = focused
    }
  }

  /**
   * The WebView's text selection bar (Cut, Copy, Paste, Select all) gets
   * "Format…" and "Block…" while the selection is in the document: they open
   * the editor's own menu at the selection (`window.mycelEditorMenu`).
   */
  override fun onActionModeStarted(mode: ActionMode) {
    super.onActionModeStarted(mode)
    if (mode.type != ActionMode.TYPE_FLOATING || !editorFocused) return
    val menu = mode.menu
    if (menu.findItem(ITEM_FORMAT) != null) return
    menu.add(Menu.NONE, ITEM_FORMAT, ORDER, "Format…").setOnMenuItemClickListener { openEditorMenu(mode, "format") }
    menu.add(Menu.NONE, ITEM_BLOCK, ORDER + 1, "Block…").setOnMenuItemClickListener { openEditorMenu(mode, "main") }
  }

  private fun openEditorMenu(mode: ActionMode, list: String): Boolean {
    val view = webView ?: return false
    // The menu remembers the selection before the bar closes (closing it may clear the selection).
    view.evaluateJavascript("window.mycelEditorMenu?.('$list')") { mode.finish() }
    return true
  }

  private companion object {
    const val ITEM_FORMAT = 0x6d790001
    const val ITEM_BLOCK = 0x6d790002
    /** After the system's items. */
    const val ORDER = 200
  }
}
