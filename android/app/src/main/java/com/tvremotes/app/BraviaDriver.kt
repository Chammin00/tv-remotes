package com.tvremotes.app

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

class BraviaDriver {
    private val client = OkHttpClient.Builder()
        .connectTimeout(4, TimeUnit.SECONDS)
        .readTimeout(5, TimeUnit.SECONDS)
        .build()

    private val appCache = ConcurrentHashMap<String, List<Pair<String, String>>>()

    private val irccCodes = mapOf(
        "power" to "AAAAAQAAAAEAAAAVAw==",
        "up" to "AAAAAQAAAAEAAAB0Aw==",
        "down" to "AAAAAQAAAAEAAAB1Aw==",
        "left" to "AAAAAQAAAAEAAAA0Aw==",
        "right" to "AAAAAQAAAAEAAAAzAw==",
        "ok" to "AAAAAQAAAAEAAABlAw==",
        "back" to "AAAAAgAAAJcAAAAjAw==",
        "home" to "AAAAAQAAAAEAAABgAw==",
        "menu" to "AAAAAgAAAJcAAAA2Aw==",
        "vol_up" to "AAAAAQAAAAEAAAASAw==",
        "vol_down" to "AAAAAQAAAAEAAAATAw==",
        "mute" to "AAAAAQAAAAEAAAAUAw==",
        "play_pause" to "AAAAAgAAAJcAAAAaAw==",
        "play" to "AAAAAgAAAJcAAAAaAw==",
        "pause" to "AAAAAgAAAJcAAAAZAw==",
        "rewind" to "AAAAAgAAAJcAAAAbAw==",
        "fast_forward" to "AAAAAgAAAJcAAAAcAw==",
        "ch_up" to "AAAAAQAAAAEAAAAQAw==",
        "ch_down" to "AAAAAQAAAAEAAAARAw==",
        "input" to "AAAAAQAAAAEAAAAlAw==",
        "HDMI_1" to "AAAAAgAAABoAAABaAw==",
        "HDMI_2" to "AAAAAgAAABoAAABbAw==",
        "HDMI_3" to "AAAAAgAAABoAAABcAw==",
        "HDMI_4" to "AAAAAgAAABoAAABdAw==",
        "num_0" to "AAAAAQAAAAEAAAAJAw==",
        "num_1" to "AAAAAQAAAAEAAAAAAw==",
        "num_2" to "AAAAAQAAAAEAAAABAw==",
        "num_3" to "AAAAAQAAAAEAAAACAw==",
        "num_4" to "AAAAAQAAAAEAAAADAw==",
        "num_5" to "AAAAAQAAAAEAAAAEAw==",
        "num_6" to "AAAAAQAAAAEAAAAFAw==",
        "num_7" to "AAAAAQAAAAEAAAAGAw==",
        "num_8" to "AAAAAQAAAAEAAAAHAw==",
        "num_9" to "AAAAAQAAAAEAAAAIAw=="
    )

    private fun post(
        device: TvDevice,
        path: String,
        body: String,
        contentType: String = "application/json; charset=UTF-8",
        soapAction: String? = null
    ): String {
        if (device.ip.isBlank()) throw IllegalStateException("Enter the Sony Bravia IP address in Settings first.")
        val port = if (device.port > 0) device.port else 80
        val psk = device.clientKey.trim().ifEmpty { "0000" }
        val builder = Request.Builder()
            .url("http://${device.ip}:$port$path")
            .header("X-Auth-PSK", psk)
            .post(body.toRequestBody(contentType.toMediaType()))
        if (soapAction != null) {
            builder.header("SOAPACTION", soapAction)
        }
        client.newCall(builder.build()).execute().use { resp ->
            val out = resp.body?.string().orEmpty()
            if (resp.code == 403 || resp.code == 401) {
                throw IllegalStateException(
                    "Sony Bravia rejected Pre-Shared Key (403). On TV: Settings > Network > Home network > IP control > Authentication = Normal and Pre-Shared Key, then match the PSK in Remote Settings."
                )
            }
            if (!resp.isSuccessful) {
                throw IllegalStateException("Sony Bravia HTTP ${resp.code}")
            }
            return out
        }
    }

    fun connect(device: TvDevice): JSONObject {
        val raw = post(
            device,
            "/sony/system",
            """{"method":"getSystemInformation","id":1,"params":[],"version":"1.0"}"""
        )
        val model = runCatching {
            JSONObject(raw).optJSONArray("result")?.optJSONObject(0)?.optString("model", "")
        }.getOrNull().orEmpty().ifBlank { device.name }
        return JSONObject()
            .put("connected", true)
            .put("pairing", false)
            .put("message", "Connected to Sony Bravia $model (${device.ip}).")
    }

    fun wake(device: TvDevice): JSONObject {
        post(
            device,
            "/sony/system",
            """{"method":"setPowerStatus","id":1,"params":[{"status":true}],"version":"1.0"}"""
        )
        return JSONObject().put("ok", true).put("message", "Powered on ${device.name}")
    }

    fun sendKey(device: TvDevice, action: String): JSONObject {
        val code = irccCodes[action] ?: throw IllegalArgumentException("Unsupported Sony Bravia action: $action")
        val soap = """<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:X_SendIRCC xmlns:u="urn:schemas-sony-com:service:IRCC:1"><IRCCCode>$code</IRCCCode></u:X_SendIRCC></s:Body></s:Envelope>"""
        post(
            device,
            "/sony/IRCC",
            soap,
            contentType = "text/xml; charset=UTF-8",
            soapAction = "\"urn:schemas-sony-com:service:IRCC:1#X_SendIRCC\""
        )
        return JSONObject().put("ok", true).put("message", "Bravia: ${action.replace('_', ' ').uppercase()}")
    }

    fun sendText(device: TvDevice, text: String, submit: Boolean): JSONObject {
        val payload = JSONObject()
            .put("method", "setTextForm")
            .put("id", 1)
            .put("params", JSONArray().put(text))
            .put("version", "1.0")
        post(device, "/sony/appControl", payload.toString())
        if (submit) sendKey(device, "ok")
        return JSONObject().put("ok", true).put("message", if (submit) "Sent text and Enter to Bravia" else "Sent text to Bravia")
    }

    private fun fetchApps(device: TvDevice, forceRefresh: Boolean): List<Pair<String, String>> {
        if (!forceRefresh) appCache[device.ip]?.let { return it }
        val raw = post(
            device,
            "/sony/appControl",
            """{"method":"getApplicationList","id":1,"params":[],"version":"1.0"}"""
        )
        val arr = JSONObject(raw).optJSONArray("result")?.optJSONArray(0) ?: JSONArray()
        val list = mutableListOf<Pair<String, String>>()
        for (i in 0 until arr.length()) {
            val item = arr.optJSONObject(i) ?: continue
            val uri = item.optString("uri")
            if (uri.isNotBlank()) list.add(uri to item.optString("title", uri))
        }
        appCache[device.ip] = list
        return list
    }

    fun listApps(device: TvDevice): JSONArray {
        val arr = JSONArray()
        fetchApps(device, true).forEach { (uri, title) ->
            arr.put(JSONObject().put("id", uri).put("title", title))
        }
        return arr
    }

    fun launchApp(device: TvDevice, appDef: AppDef, overrideTarget: String?): JSONObject {
        val cleanOverride = overrideTarget?.trim().orEmpty()
        if (Regex("^HDMI_[1-4]$", RegexOption.IGNORE_CASE).matches(cleanOverride)) {
            return sendKey(device, cleanOverride.uppercase())
        }
        var uri = cleanOverride
        if (uri.isEmpty()) {
            val installed = fetchApps(device, false)
            val exactTitle = appDef.name.lowercase()
            val pkgs = appDef.adbPackages.map { it.lowercase() }
            val kws = appDef.keywords.map { it.lowercase() }
            uri = installed.firstOrNull { (_, title) -> title.trim().lowercase() == exactTitle }?.first
                ?: installed.firstOrNull { (u, _) -> pkgs.any { p -> u.lowercase().contains(p) } }?.first
                ?: installed.firstOrNull { (u, title) ->
                    val hay = "$title $u".lowercase()
                    kws.any { kw -> hay.contains(kw) }
                }?.first.orEmpty()
        }
        if (uri.isEmpty()) {
            throw IllegalStateException("${appDef.name} not found on this Sony Bravia. Set a custom URI or HDMI in Settings.")
        }
        val payload = JSONObject()
            .put("method", "setActiveApp")
            .put("id", 1)
            .put("params", JSONArray().put(JSONObject().put("uri", uri)))
            .put("version", "1.0")
        post(device, "/sony/appControl", payload.toString())
        return JSONObject().put("ok", true).put("target", uri).put("message", "Launched ${appDef.name} on Sony Bravia")
    }
}
