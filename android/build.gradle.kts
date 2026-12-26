plugins {
    id("com.android.application") version "8.7.2" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}

// Keep Gradle build outputs off Google Drive virtual filesystem
val localBuildRoot = File(System.getProperty("java.io.tmpdir"), "tv-remotes-android-build")
allprojects {
    layout.buildDirectory.set(File(localBuildRoot, name))
}
