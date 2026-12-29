package com.tvremotes.app

import android.util.Base64
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.net.URLEncoder
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

class SamsungDriver {
    private val client: OkHttpClient = buildTrustAllClient()
    private val sessions = ConcurrentHashMap<String, SamsungSession>()

    private fun buildTrustAllClient(): OkHttpClient {
        val tm = object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {}
            override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {}
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        }
        val ssl = SSLContext.getInstance("TLS")
        ssl.init(null, arrayOf<TrustManager>(tm), SecureRandom())
        return OkHttpClient.Builder()
            .sslSocketFactory(ssl.socketFactory, tm)
            .hostnameVerifier { _, _ -> true }
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .pingInterval(25, TimeUnit.SECONDS)
            .build()
    }

    private fun getSession(device: TvDevice, onToken: (String) -> Unit): SamsungSession {
        val cur = sessions[device.id]
        if (cur != null && cur.ip == device.ip && cur.port == device.port) {
            cur.updateMeta(device, onToken)
            return cur
        }
        cur?.close()
        val created = SamsungSession(client, device, onToken)
        sessions[device.id] = created
        return created
    }

    fun connect(device: TvDevice, onToken: (String) -> Unit): JSONObject =
        getSession(device, onToken).connect()

    fun sendKey(device: TvDevice, action: String, onToken: (String) -> Unit): JSONObject =
        getSession(device, onToken).sendKey(action)

    fun sendText(device: TvDevice, text: String, submit: Boolean, onToken: (String) -> Unit): JSONObject =
        getSession(device, onToken).sendText(text, submit)

    fun launchApp(device: TvDevice, appDef: AppDef, overrideTarget: String?, onToken: (String) -> Unit): JSONObject =
        getSession(device, onToken).launchApp(appDef, overrideTarget)

    fun closeAll() {
        sessions.values.forEach { it.close() }
        sessions.clear()
    }
}

private class SamsungSession(
    private val client: OkHttpClient,
    device: TvDevice,
    private var onToken: (String) -> Unit
) {
    val ip: String = device.ip
    val port: Int = if (device.port > 0) device.port else 8002
    private var name: String = device.name
    private var token: String = device.clientKey

    @Volatile
    private var ws: WebSocket? = null
    @Volatile
    private var connected = false

    private val appNameB64 = Base64.encodeToString("TV Remotes".toByteArray(), Base64.NO_WRAP)

    private val keyMap = mapOf(
        "power" to "KEY_POWER",
        "up" to "KEY_UP",
        "down" to "KEY_DOWN",
        "left" to "KEY_LEFT",
        "right" to "KEY_RIGHT",
        "ok" to "KEY_ENTER",
        "back" to "KEY_RETURN",
        "home" to "KEY_HOME",
        "menu" to "KEY_MENU",
        "vol_up" to "KEY_VOLUP",
        "vol_down" to "KEY_VOLDOWN",
        "mute" to "KEY_MUTE",
        "play_pause" to "KEY_PLAY",
        "play" to "KEY_PLAY",
        "pause" to "KEY_PAUSE",
        "rewind" to "KEY_REWIND",
        "fast_forward" to "KEY_FF",
        "ch_up" to "KEY_CHUP",
        "ch_down" to "KEY_CHDOWN",
        "input" to "KEY_SOURCE",
        "HDMI_1" to "KEY_HDMI1",
        "HDMI_2" to "KEY_HDMI2",
        "HDMI_3" to "KEY_HDMI3",
        "HDMI_4" to "KEY_HDMI4",
        "num_0" to "KEY_0",
        "num_1" to "KEY_1",
        "num_2" to "KEY_2",
        "num_3" to "KEY_3",
        "num_4" to "KEY_4",
        "num_5" to "KEY_5",
        "num_6" to "KEY_6",
        "num_7" to "KEY_7",
        "num_8" to "KEY_8",
        "num_9" to "KEY_9"
    )

    private val appIds = mapOf(
        "netflix" to "11101200001",
        "youtube" to "111299001912",
        "plex" to "3201512006963",
        "prime" to "3201910019365",
        "xbox" to "3202203026841",
        "crunchyroll" to "3201909019175",
        "twitch" to "3202206027834",
        "directv" to "3201907018786",
        "luna" to "3202203026842"
    )

    fun updateMeta(device: TvDevice, cb: (String) -> Unit) {
        name = device.name
        if (device.clientKey.isNotBlank()) token = device.clientKey
        onToken = cb
    }

    @Synchronized
    fun connect(): JSONObject {
        if (ws != null && connected) {
            return JSONObject().put("connected", true).put("pairing", false).put("message", "Connected to $name")
        }
        if (ip.isBlank()) throw IllegalStateException("Enter the Samsung TV IP address in Settings first.")

        val tokParam = if (token.isNotBlank()) "&token=${URLEncoder.encode(token, "UTF-8")}" else ""
        val urls = listOf(
            "wss://$ip:$port/api/v2/channels/samsung.remote.control?name=$appNameB64$tokParam",
            "ws://$ip:8001/api/v2/channels/samsung.remote.control?name=$appNameB64"
        )
        var lastErr: Throwable? = null
        for (u in urls) {
            try {
                return connectUrl(u)
            } catch (t: Throwable) {
                lastErr = t
            }
        }
        throw IllegalStateException(lastErr?.message ?: "Could not connect to Samsung TV at $ip")
    }

    private fun connectUrl(url: String): JSONObject {
        close()
        val future = CompletableFuture<JSONObject>()
        ws = client.newWebSocket(
            Request.Builder().url(url).build(),
            object : WebSocketListener() {
                override fun onMessage(webSocket: WebSocket, text: String) {
                    val msg = runCatching { JSONObject(text) }.getOrNull() ?: return
                    if (msg.optString("event") == "ms.channel.connect") {
                        connected = true
                        val newTok = msg.optJSONObject("data")?.optString("token", "").orEmpty()
                        if (newTok.isNotBlank() && newTok != token) {
                            token = newTok
                            onToken(newTok)
                        }
                        future.complete(
                            JSONObject().put("connected", true).put("pairing", false).put("message", "Connected to $name")
                        )
                    }
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    connected = false
                    if (!future.isDone) future.completeExceptionally(t)
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    connected = false
                }
            }
        )
        return try {
            future.get(3800, TimeUnit.MILLISECONDS)
        } catch (_: java.util.concurrent.TimeoutException) {
            JSONObject()
                .put("connected", false)
                .put("pairing", true)
                .put("message", "Allow prompt sent to Samsung TV. Select \"Allow\" on the TV screen.")
        }
    }

    private fun sendJson(obj: JSONObject) {
        val c = connect()
        if (c.optBoolean("pairing")) throw IllegalStateException(c.optString("message"))
        val ok = ws?.send(obj.toString()) ?: false
        if (!ok) {
            close()
            connect()
            ws?.send(obj.toString())
        }
    }

    fun sendKey(action: String): JSONObject {
        val key = keyMap[action] ?: throw IllegalArgumentException("Unsupported Samsung action: $action")
        sendJson(
            JSONObject()
                .put("method", "ms.remote.control")
                .put(
                    "params",
                    JSONObject()
                        .put("Cmd", "Click")
                        .put("DataOfCmd", key)
                        .put("Option", "false")
                        .put("TypeOfRemote", "SendRemoteKey")
                )
        )
        return JSONObject().put("ok", true).put("message", "Samsung: $key")
    }

    fun sendText(text: String, submit: Boolean): JSONObject {
        val b64 = Base64.encodeToString(text.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
        sendJson(
            JSONObject()
                .put("method", "ms.remote.control")
                .put(
                    "params",
                    JSONObject()
                        .put("Cmd", b64)
                        .put("DataOfCmd", "base64")
                        .put("TypeOfRemote", "SendInputString")
                )
        )
        if (submit) sendKey("ok")
        return JSONObject().put("ok", true).put("message", if (submit) "Sent text and Enter" else "Sent text")
    }

    fun launchApp(appDef: AppDef, overrideTarget: String?): JSONObject {
        val cleanOverride = overrideTarget?.trim().orEmpty()
        if (Regex("^HDMI_[1-4]$", RegexOption.IGNORE_CASE).matches(cleanOverride)) {
            return sendKey(cleanOverride.uppercase())
        }
        val appId = cleanOverride.ifEmpty { appIds[appDef.id].orEmpty() }
        if (appId.isEmpty()) throw IllegalStateException("No Samsung App ID for ${appDef.name}. Set one in Settings.")
        sendJson(
            JSONObject()
                .put("method", "ms.channel.emit")
                .put(
                    "params",
                    JSONObject()
                        .put("event", "ed.apps.launch")
                        .put("to", "host")
                        .put("data", JSONObject().put("appId", appId).put("action_type", "DEEP_LINK"))
                )
        )
        return JSONObject().put("ok", true).put("target", appId).put("message", "Launched ${appDef.name} on Samsung ($appId)")
    }

    fun close() {
        ws?.close(1000, "closed")
        ws = null
        connected = false
    }
}
