package com.tvremotes.app

import android.content.Context
import dadb.AdbKeyPair
import dadb.Dadb
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ConcurrentHashMap

class AdbDriver(context: Context) {
    private val keyDir = File(context.filesDir, "adb_keys").apply { mkdirs() }
    private val privateKeyFile = File(keyDir, "adbkey")
    private val publicKeyFile = File(keyDir, "adbkey.pub")

    private val clients = ConcurrentHashMap<String, Dadb>()
    private val packageCache = ConcurrentHashMap<String, List<String>>()

    private val keyMap = mapOf(
        "power" to "KEYCODE_POWER",
        "up" to "KEYCODE_DPAD_UP",
        "down" to "KEYCODE_DPAD_DOWN",
        "left" to "KEYCODE_DPAD_LEFT",
        "right" to "KEYCODE_DPAD_RIGHT",
        "ok" to "KEYCODE_DPAD_CENTER",
        "back" to "KEYCODE_BACK",
        "home" to "KEYCODE_HOME",
        "menu" to "KEYCODE_MENU",
        "vol_up" to "KEYCODE_VOLUME_UP",
        "vol_down" to "KEYCODE_VOLUME_DOWN",
        "mute" to "KEYCODE_VOLUME_MUTE",
        "ch_up" to "KEYCODE_CHANNEL_UP",
        "ch_down" to "KEYCODE_CHANNEL_DOWN",
        "play_pause" to "KEYCODE_MEDIA_PLAY_PAUSE",
        "play" to "KEYCODE_MEDIA_PLAY",
        "pause" to "KEYCODE_MEDIA_PAUSE",
        "rewind" to "KEYCODE_MEDIA_REWIND",
        "fast_forward" to "KEYCODE_MEDIA_FAST_FORWARD",
        "input" to "KEYCODE_TV_INPUT",
        "HDMI_1" to "KEYCODE_TV_INPUT_HDMI_1",
        "HDMI_2" to "KEYCODE_TV_INPUT_HDMI_2",
        "HDMI_3" to "KEYCODE_TV_INPUT_HDMI_3",
        "HDMI_4" to "KEYCODE_TV_INPUT_HDMI_4",
        "num_0" to "KEYCODE_0",
        "num_1" to "KEYCODE_1",
        "num_2" to "KEYCODE_2",
        "num_3" to "KEYCODE_3",
        "num_4" to "KEYCODE_4",
        "num_5" to "KEYCODE_5",
        "num_6" to "KEYCODE_6",
        "num_7" to "KEYCODE_7",
        "num_8" to "KEYCODE_8",
        "num_9" to "KEYCODE_9"
    )

    @Synchronized
    private fun getKeyPair(): AdbKeyPair {
        if (!privateKeyFile.exists() || !publicKeyFile.exists()) {
            AdbKeyPair.generate(privateKeyFile, publicKeyFile)
        }
        return AdbKeyPair.read(privateKeyFile, publicKeyFile)
    }

    private fun serial(device: TvDevice): String = "${device.ip}:${device.port}"

    private fun getClient(device: TvDevice, forceReconnect: Boolean = false): Dadb {
        if (device.ip.isBlank()) {
            throw IllegalStateException("Enter the Fire TV / Android TV IP address in Settings first.")
        }
        val key = serial(device)
        if (forceReconnect) {
            clients.remove(key)?.let { runCatching { it.close() } }
        }
        return clients.computeIfAbsent(key) {
            Dadb.create(device.ip, device.port, getKeyPair())
        }
    }

    private fun runShell(device: TvDevice, command: String): String {
        return try {
            getClient(device).shell(command).output.trim()
        } catch (_: Exception) {
            // Retry once with a fresh socket in case TV dropped idle TCP connection
            getClient(device, forceReconnect = true).shell(command).output.trim()
        }
    }

    fun connect(device: TvDevice): JSONObject {
        val out = runShell(device, "echo ok")
        return JSONObject().apply {
            put("connected", true)
            put("pairing", false)
            put("message", "Connected to ${serial(device)} via ADB ($out).")
        }
    }

    fun sendKey(device: TvDevice, action: String): JSONObject {
        val keycode = keyMap[action]
            ?: throw IllegalArgumentException("Unsupported ADB key action: $action")
        runShell(device, "input keyevent $keycode")
        return JSONObject().apply {
            put("ok", true)
            put("message", "Sent $keycode")
        }
    }

    fun sendText(device: TvDevice, text: String, submit: Boolean): JSONObject {
        val escaped = text
            .replace(Regex("""([\\"'`$&|;<>()!])"""), """\\$1""")
            .replace(" ", "%s")
        if (escaped.isNotEmpty()) {
            runShell(device, "input text $escaped")
        }
        if (submit) {
            runShell(device, "input keyevent KEYCODE_ENTER")
        }
        return JSONObject().apply {
            put("ok", true)
            put("message", if (submit) "Sent text and Enter" else "Sent text")
        }
    }

    fun listPackages(device: TvDevice, forceRefresh: Boolean = false): List<String> {
        val key = serial(device)
        if (!forceRefresh) {
            packageCache[key]?.let { return it }
        }
        val out = runShell(device, "pm list packages")
        val pkgs = out.lineSequence()
            .map { it.removePrefix("package:").trim() }
            .filter { it.isNotEmpty() }
            .toList()
        packageCache[key] = pkgs
        return pkgs
    }

    fun listAppsJson(device: TvDevice): JSONArray {
        val arr = JSONArray()
        listPackages(device, forceRefresh = true).forEach { pkg ->
            arr.put(JSONObject().apply {
                put("id", pkg)
                put("title", pkg)
            })
        }
        return arr
    }

    fun launchApp(device: TvDevice, appDef: AppDef, overrideTarget: String?): JSONObject {
        val cleanOverride = overrideTarget?.trim().orEmpty()
        if (Regex("^HDMI_[1-4]$", RegexOption.IGNORE_CASE).matches(cleanOverride)) {
            return sendKey(device, cleanOverride.uppercase())
        }

        var targetPackage = cleanOverride
        if (targetPackage.isEmpty()) {
            val installed = runCatching { listPackages(device) }.getOrDefault(emptyList())
            if (installed.isNotEmpty()) {
                targetPackage = appDef.adbPackages.firstOrNull { installed.contains(it) }.orEmpty()
                if (targetPackage.isEmpty()) {
                    val kws = appDef.keywords.map { it.lowercase() }
                    targetPackage = installed.firstOrNull { pkg ->
                        val lp = pkg.lowercase()
                        kws.any { kw -> lp.contains(kw) }
                    }.orEmpty()
                }
            }
            if (targetPackage.isEmpty()) {
                targetPackage = appDef.adbPackages.first()
            }
        }

        val leanbackOut = runCatching {
            runShell(device, "monkey -p $targetPackage -c android.intent.category.LEANBACK_LAUNCHER 1")
        }.getOrDefault("")

        if (leanbackOut.isNotEmpty() && !leanbackOut.contains("No activities found", ignoreCase = true)) {
            return JSONObject().apply {
                put("ok", true)
                put("target", targetPackage)
                put("message", "Launched ${appDef.name} ($targetPackage)")
            }
        }

        val stdOut = runShell(device, "monkey -p $targetPackage -c android.intent.category.LAUNCHER 1")
        if (stdOut.contains("No activities found", ignoreCase = true)) {
            throw IllegalStateException(
                "${appDef.name} ($targetPackage) not found on this TV. Open Settings to set a custom package or HDMI input."
            )
        }
        return JSONObject().apply {
            put("ok", true)
            put("target", targetPackage)
            put("message", "Launched ${appDef.name} ($targetPackage)")
        }
    }

    fun closeAll() {
        clients.values.forEach { runCatching { it.close() } }
        clients.clear()
    }
}
