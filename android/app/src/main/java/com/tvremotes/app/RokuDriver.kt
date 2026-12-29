package com.tvremotes.app

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

class RokuDriver {
    private val client = OkHttpClient.Builder()
        .connectTimeout(4, TimeUnit.SECONDS)
        .readTimeout(5, TimeUnit.SECONDS)
        .build()

    private val keyMap = mapOf(
        "power" to "Power",
        "up" to "Up",
        "down" to "Down",
        "left" to "Left",
        "right" to "Right",
        "ok" to "Select",
        "back" to "Back",
        "home" to "Home",
        "menu" to "Info",
        "vol_up" to "VolumeUp",
        "vol_down" to "VolumeDown",
        "mute" to "VolumeMute",
        "play_pause" to "Play",
        "play" to "Play",
        "pause" to "Play",
        "rewind" to "Rev",
        "fast_forward" to "Fwd",
        "ch_up" to "ChannelUp",
        "ch_down" to "ChannelDown",
        "input" to "InputTuner",
        "HDMI_1" to "InputHDMI1",
        "HDMI_2" to "InputHDMI2",
        "HDMI_3" to "InputHDMI3",
        "HDMI_4" to "InputHDMI4",
        "num_0" to "Lit_0",
        "num_1" to "Lit_1",
        "num_2" to "Lit_2",
        "num_3" to "Lit_3",
        "num_4" to "Lit_4",
        "num_5" to "Lit_5",
        "num_6" to "Lit_6",
        "num_7" to "Lit_7",
        "num_8" to "Lit_8",
        "num_9" to "Lit_9"
    )

    private val defaultIds = mapOf(
        "netflix" to "12",
        "youtube" to "837",
        "plex" to "13535",
        "prime" to "13",
        "crunchyroll" to "2595",
        "directv" to "140474",
        "twitch" to "50539",
        "xbox" to "InputHDMI1",
        "luna" to "660973"
    )

    private fun baseUrl(device: TvDevice): String {
        if (device.ip.isBlank()) throw IllegalStateException("Enter the Roku IP address in Settings first.")
        val port = if (device.port > 0) device.port else 8060
        return "http://${device.ip}:$port"
    }

    private fun post(device: TvDevice, path: String) {
        val req = Request.Builder()
            .url("${baseUrl(device)}$path")
            .post(ByteArray(0).toRequestBody())
            .build()
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw IllegalStateException("Roku HTTP ${resp.code}")
        }
    }

    private fun get(device: TvDevice, path: String): String {
        val req = Request.Builder().url("${baseUrl(device)}$path").get().build()
        client.newCall(req).execute().use { resp ->
            return resp.body?.string().orEmpty()
        }
    }

    fun connect(device: TvDevice): JSONObject {
        val body = get(device, "/query/device-info")
        val match = Regex("<user-device-name>([^<]+)</user-device-name>", RegexOption.IGNORE_CASE).find(body)
            ?: Regex("<model-name>([^<]+)</model-name>", RegexOption.IGNORE_CASE).find(body)
        val label = match?.groupValues?.getOrNull(1) ?: device.name
        return JSONObject()
            .put("connected", true)
            .put("pairing", false)
            .put("message", "Connected to Roku \"$label\" (${device.ip}).")
    }

    fun sendKey(device: TvDevice, action: String): JSONObject {
        val key = keyMap[action] ?: throw IllegalArgumentException("Unsupported Roku action: $action")
        post(device, "/keypress/$key")
        return JSONObject().put("ok", true).put("message", "Roku: $key")
    }

    fun sendText(device: TvDevice, text: String, submit: Boolean): JSONObject {
        for (ch in text) {
            val enc = URLEncoder.encode(ch.toString(), "UTF-8").replace("+", "%20")
            post(device, "/keypress/Lit_$enc")
        }
        if (submit) post(device, "/keypress/Enter")
        return JSONObject().put("ok", true).put("message", if (submit) "Sent text and Enter to Roku" else "Sent text to Roku")
    }

    fun listApps(device: TvDevice): JSONArray {
        val body = get(device, "/query/apps")
        val arr = JSONArray()
        Regex("<app\\s+id=\"([^\"]+)\"[^>]*>([^<]+)</app>", RegexOption.IGNORE_CASE)
            .findAll(body)
            .forEach { m ->
                arr.put(JSONObject().put("id", m.groupValues[1]).put("title", m.groupValues[2].trim()))
            }
        return arr
    }

    fun launchApp(device: TvDevice, appDef: AppDef, overrideTarget: String?): JSONObject {
        val cleanOverride = overrideTarget?.trim().orEmpty()
        if (Regex("^HDMI_[1-4]$", RegexOption.IGNORE_CASE).matches(cleanOverride)) {
            return sendKey(device, cleanOverride.uppercase())
        }

        var channelId = cleanOverride
        if (channelId.isEmpty()) {
            val installed = runCatching { listApps(device) }.getOrDefault(JSONArray())
            val kws = appDef.keywords.map { it.lowercase() }
            for (i in 0 until installed.length()) {
                val obj = installed.optJSONObject(i) ?: continue
                val title = obj.optString("title", "").lowercase()
                if (kws.any { kw -> title.contains(kw) }) {
                    channelId = obj.optString("id", "")
                    break
                }
            }
            if (channelId.isEmpty()) {
                channelId = defaultIds[appDef.id].orEmpty()
            }
        }

        if (Regex("^InputHDMI[1-4]$", RegexOption.IGNORE_CASE).matches(channelId)) {
            post(device, "/keypress/$channelId")
            return JSONObject().put("ok", true).put("target", channelId).put("message", "Switched Roku to $channelId")
        }

        if (channelId.isEmpty()) {
            throw IllegalStateException("${appDef.name} not found on this Roku. Set a Channel ID in Settings.")
        }

        post(device, "/launch/$channelId")
        return JSONObject()
            .put("ok", true)
            .put("target", channelId)
            .put("message", "Launched ${appDef.name} on Roku ($channelId)")
    }
}
