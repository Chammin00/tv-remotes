-keepclassmembers class com.tvremotes.app.MainActivity$AndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface, *Annotation*

# Keep OkHttp / Okio / dadb reflection & crypto classes
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
-dontwarn org.junit.**
-dontwarn org.graalvm.**
-dontwarn dadb.**
-keep class dadb.** { *; }
