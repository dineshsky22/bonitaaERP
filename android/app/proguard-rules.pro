# The web page calls these methods through window.BonitaaApp.
-keepclassmembers class com.bonitaa.erp.AppBridge {
    @android.webkit.JavascriptInterface <methods>;
}
