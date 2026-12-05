package com.rd.controller

import android.os.Bundle
import android.graphics.Color
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.activity.SystemBarStyle
import androidx.annotation.Keep
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject

@Keep
class SystemInsetsBridge {
  @Volatile var value = "{}"
  // Read-only geometry. JavaScript cannot change settings or call Android APIs.
  @JavascriptInterface fun snapshot(): String = value
}

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
    )
    super.onCreate(savedInstanceState)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    val bridge = SystemInsetsBridge()
    webView.addJavascriptInterface(bridge, "RdSystemInsets")
    ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      bridge.value = JSONObject().apply {
        put("top", bars.top); put("right", bars.right)
        put("bottom", bars.bottom); put("left", bars.left)
      }.toString()
      webView.evaluateJavascript("window.dispatchEvent(new Event('rd:system-insets'))", null)
      insets
    }
    webView.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
      override fun onViewAttachedToWindow(view: View) { ViewCompat.requestApplyInsets(view) }
      override fun onViewDetachedFromWindow(view: View) {}
    })
    ViewCompat.requestApplyInsets(webView)
  }
}
