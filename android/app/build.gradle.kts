import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// ERP address the app opens on first start; it can be changed from the login page.
// Build for another server with: gradlew assembleRelease -PerpServer=https://erp.example.com
val erpServer = (project.findProperty("erpServer") as String?) ?: "http://187.126.124.8:4600"

android {
    namespace = "com.bonitaa.erp"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.bonitaa.erp"
        minSdk = 26
        targetSdk = 35
        // Raise both for every APK you share, or phones will not update over the old app.
        versionCode = 1
        versionName = "1.0.0"
        buildConfigField("String", "DEFAULT_SERVER", "\"$erpServer\"")
        // Plain http:// is allowed only while the address is http (the server IP, or a laptop on the same Wi-Fi).
        manifestPlaceholders["cleartext"] = if (erpServer.startsWith("https://")) "false" else "true"
    }

    // Release signing: android/keystore.properties (storeFile, storePassword, keyAlias, keyPassword), never committed.
    // Every future update must be signed with the same key.
    val ksFile = rootProject.file("keystore.properties")
    if (ksFile.exists()) {
        val ks = Properties().apply { ksFile.inputStream().use { load(it) } }
        signingConfigs.create("release") {
            storeFile = rootProject.file(ks.getProperty("storeFile"))
            storePassword = ks.getProperty("storePassword")
            keyAlias = ks.getProperty("keyAlias")
            keyPassword = ks.getProperty("keyPassword")
        }
    }

    buildTypes {
        release {
            if (ksFile.exists()) signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
        debug {
            // Debug builds may always use plain http:// to reach an ERP running on a laptop.
            manifestPlaceholders["cleartext"] = "true"
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { buildConfig = true }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
}
