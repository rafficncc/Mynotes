plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.raffic.miboxremote"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.raffic.miboxremote"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    packaging { resources.excludes += "META-INF/*" }
}

dependencies {
    implementation("dev.mobile:dadb:1.2.10") // ADB client over TCP, no adb binary needed
    testImplementation("junit:junit:4.13.2")
}
