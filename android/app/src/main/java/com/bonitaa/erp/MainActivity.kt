package com.bonitaa.erp

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

/** The ERP address the app opens. */
object Prefs {
    private fun sp(ctx: Context) = ctx.getSharedPreferences("bonitaa_erp", Context.MODE_PRIVATE)
    fun server(ctx: Context): String? = sp(ctx).getString("server", null)?.takeIf { it.isNotBlank() }
    fun setServer(ctx: Context, url: String) = sp(ctx).edit().putString("server", url).apply()
}

/**
 * The app shows the ERP's own web pages, like the website on a phone. It adds what a plain browser tab
 * would ask for: location for GPS check-in, the camera for barcode scans, and file uploads.
 */
class MainActivity : Activity() {
    private var web: WebView? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    // Requests from the page that wait for the user to answer Android's permission dialog.
    private var pendingGeo: Pair<String, GeolocationPermissions.Callback>? = null
    private var pendingCamera: PermissionRequest? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        keepClearOfSystemBars()
        val server = Prefs.server(this) ?: BuildConfig.DEFAULT_SERVER.ifBlank { null }
        if (server == null) showSetup(null) else showWeb(server)
    }

    /** Android 15 draws apps behind the status bar, navigation bar and keyboard; pad the content so nothing is hidden. */
    private fun keepClearOfSystemBars() {
        val content = findViewById<ViewGroup>(android.R.id.content)
        content.setBackgroundColor(Color.WHITE)
        WindowCompat.getInsetsController(window, content).apply {
            isAppearanceLightStatusBars = android.os.Build.VERSION.SDK_INT >= 35 // older versions keep the dark bar from the theme
            isAppearanceLightNavigationBars = true
        }
        ViewCompat.setOnApplyWindowInsetsListener(content) { v, insets ->
            val b = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
            )
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }
    }

    /* ------------------------------ setup screen ------------------------------ */

    fun showSetup(error: String?) {
        web?.let {
            it.destroy()
            web = null
        }
        val pad = (24 * resources.displayMetrics.density).toInt()
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(pad, pad, pad, pad)
            setBackgroundColor(Color.WHITE)
        }
        box.addView(TextView(this).apply {
            text = getString(R.string.app_name)
            textSize = 26f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.BLACK)
        })
        box.addView(TextView(this).apply {
            text = "Enter the ERP address. For an ERP on a laptop, use the laptop's Wi-Fi address, e.g. http://192.168.1.3:4600"
            textSize = 15f
            setPadding(0, pad / 2, 0, pad / 2)
        })
        val input = EditText(this).apply {
            hint = "https://erp.example.com"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setSingleLine()
            setText(Prefs.server(this@MainActivity) ?: BuildConfig.DEFAULT_SERVER)
        }
        box.addView(input, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        if (error != null) {
            box.addView(TextView(this).apply {
                text = error
                setTextColor(Color.parseColor("#B0233A"))
                setPadding(0, pad / 3, 0, 0)
            })
        }
        box.addView(Button(this).apply {
            text = "Continue"
            setOnClickListener {
                val url = normalize(input.text.toString())
                if (url == null) {
                    Toast.makeText(this@MainActivity, "Enter the ERP address", Toast.LENGTH_SHORT).show()
                } else {
                    Prefs.setServer(this@MainActivity, url)
                    showWeb(url)
                }
            }
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = pad / 2 })
        setContentView(box)
    }

    private fun normalize(raw: String): String? {
        var s = raw.trim().trimEnd('/')
        if (s.isEmpty()) return null
        if (!s.startsWith("http://") && !s.startsWith("https://")) s = "https://$s"
        return if (Uri.parse(s).host.isNullOrBlank()) null else s
    }

    /* ------------------------------ the ERP pages ------------------------------ */

    @SuppressLint("SetJavaScriptEnabled")
    private fun showWeb(url: String) {
        val server = Uri.parse(url)
        val view = WebView(this)
        web = view
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.settings.setGeolocationEnabled(true)
        view.settings.mediaPlaybackRequiresUserGesture = false // live CCTV starts playing by itself
        view.settings.userAgentString = view.settings.userAgentString + " BonitaaErpApp/" + BuildConfig.VERSION_NAME
        view.addJavascriptInterface(AppBridge(this), "BonitaaApp")
        view.setDownloadListener { link, _, _, _, _ -> openOutside(Uri.parse(link)) }
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                val ours = (uri.scheme == "http" || uri.scheme == "https") && uri.host == server.host && uri.port == server.port
                if (!ours) openOutside(uri)
                return !ours
            }

            override fun onReceivedError(v: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) showSetup("Could not open $url (${error.description}). Check the address and the internet.")
            }
        }
        view.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return try {
                    startActivityForResult(params.createIntent(), REQ_FILE)
                    true
                } catch (_: ActivityNotFoundException) {
                    fileCallback = null
                    false
                }
            }

            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                if (hasLocation()) {
                    callback.invoke(origin, true, false)
                } else {
                    pendingGeo = origin to callback
                    requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), REQ_LOCATION)
                }
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                // Only the camera, and only for the ERP's own pages.
                val camera = PermissionRequest.RESOURCE_VIDEO_CAPTURE
                if (Uri.parse(request.origin.toString()).host != server.host || camera !in request.resources) {
                    request.deny()
                } else if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(arrayOf(camera))
                } else {
                    pendingCamera = request
                    requestPermissions(arrayOf(Manifest.permission.CAMERA), REQ_CAMERA)
                }
            }
        }
        setContentView(view)
        view.loadUrl(url)
    }

    private fun hasLocation() =
        checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        when (requestCode) {
            REQ_LOCATION -> pendingGeo?.let { (origin, cb) ->
                cb.invoke(origin, hasLocation(), false)
                if (!hasLocation()) Toast.makeText(this, "Allow location to check in", Toast.LENGTH_LONG).show()
                pendingGeo = null
            }
            REQ_CAMERA -> pendingCamera?.let { req ->
                if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) req.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else req.deny()
                pendingCamera = null
            }
        }
    }

    private fun openOutside(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "No app can open this link", Toast.LENGTH_SHORT).show()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_FILE) {
            fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
            fileCallback = null
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        val v = web
        if (v != null && v.canGoBack()) v.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        web?.destroy()
        web = null
        super.onDestroy()
    }

    companion object {
        private const val REQ_FILE = 2
        private const val REQ_LOCATION = 3
        private const val REQ_CAMERA = 4
    }
}

/** Methods the ERP web page can call as window.BonitaaApp.*. Only the ERP's own pages load in the app. */
class AppBridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun version(): String = BuildConfig.VERSION_NAME

    @JavascriptInterface
    fun changeServer() = activity.runOnUiThread { activity.showSetup(null) }
}
