plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "dev.chronodesk.companion"
    compileSdk = 35

    defaultConfig {
        applicationId = "dev.chronodesk.companion"
        minSdk = 26
        targetSdk = 35
        // CI numbers builds so the in-app updater can tell a newer one from the installed one.
        val build = System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull() ?: 1
        versionCode = build
        versionName = "0.1.$build"
        // Address pre-filled on a new install, and tried when the saved one stops answering (CI variable
        // COMPANION_DEFAULT_SERVER, e.g. the server's Tailscale address); empty = none.
        val server = (System.getenv("COMPANION_DEFAULT_SERVER") ?: "").trim().trimEnd('/').replace("\\", "").replace("\"", "")
        buildConfigField("String", "DEFAULT_SERVER", "\"$server\"")
    }
    buildFeatures {
        buildConfig = true
    }

    // One permanent key (CI secret) so builds update each other in place; local builds fall back to the debug key.
    val keystore = System.getenv("ANDROID_KEYSTORE_FILE")?.takeIf { file(it).exists() }
    signingConfigs {
        if (keystore != null) {
            create("chrono") {
                storeFile = file(keystore)
                storeType = "pkcs12"
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = "chronodesk"
                keyPassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        debug {
            if (keystore != null) signingConfig = signingConfigs.getByName("chrono")
        }
        release {
            isMinifyEnabled = false
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    lint {
        abortOnError = true
        warningsAsErrors = false
    }
}
