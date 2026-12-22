plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Release builds are signed with the key in KEYSTORE_PATH when the build
// provides one (see .github/workflows/android.yml); otherwise with the debug
// key, which is fine for testing but means each build installs as a new app.
val keystorePath: String? = System.getenv("KEYSTORE_PATH")

android {
    namespace = "app.kobopath"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.kobopath"
        minSdk = 26
        targetSdk = 35
        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionName = "1.0.$versionCode"
        buildConfigField("String", "WEB_URL", "\"https://kobopath.vercel.app\"")
        buildConfigField("String", "API_HOST", "\"finance-tracker-api-kappa.vercel.app\"")
        buildConfigField("String", "RELEASE_URL", "\"https://github.com/pendragonman/kobopath/releases/download/android-latest\"")
    }

    signingConfigs {
        create("release") {
            if (keystorePath != null) {
                storeFile = file(keystorePath)
                storeType = "pkcs12"
                storePassword = System.getenv("KEYSTORE_PASSWORD")
                keyAlias = System.getenv("KEY_ALIAS") ?: "kobopath"
                keyPassword = System.getenv("KEY_PASSWORD") ?: System.getenv("KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName(if (keystorePath != null) "release" else "debug")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    testImplementation("junit:junit:4.13.2")
}
