# Add project specific ProGuard / R8 rules here.
# See http://developer.android.com/guide/developing/tools/proguard.html

-keepattributes *Annotation*
-keepattributes Signature
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Preserve WebView JavaScript bridge interfaces
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Preserve Capacitor core and reflection-registered plugins
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
}

# Preserve Sila Android app entrypoint, custom Capacitor plugins, FCM service, and WorkManager classes
-keep class com.sila.edu.** { *; }

# Preserve Firebase Auth, Firestore, Storage, Messaging, App Check & Play Integrity
-keep class com.google.firebase.** { *; }
-dontwarn com.google.firebase.**
-keep class com.google.android.play.core.integrity.** { *; }
