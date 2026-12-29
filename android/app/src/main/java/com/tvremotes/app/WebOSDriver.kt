package com.tvremotes.app

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

class WebOSDriver {
    private val httpClient: OkHttpClient = buildTrustAllClient()
    private val sessions = ConcurrentHashMap<String, WebOSSession>()

    private fun buildTrustAllClient(): OkHttpClient {
        val trustManager = object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {}
            override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {}
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        }
        val sslContext = SSLContext.getInstance("TLS")
        sslContext.init(null, arrayOf<TrustManager>(trustManager), SecureRandom())
        return OkHttpClient.Builder()
            .sslSocketFactory(sslContext.socketFactory, trustManager)
            .hostnameVerifier { _, _ -> true }
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .pingInterval(25, TimeUnit.SECONDS)
            .build()
    }

    private fun getSession(device: TvDevice, onClientKey: (String) -> Unit): WebOSSession {
        val existing = sessions[device.id]
        if (existing != null && existing.ip == device.ip && existing.port == device.port) {
            existing.updateMeta(device, onClientKey)
            return existing
        }
        existing?.close()
        val created = WebOSSession(httpClient, device, onClientKey)
        sessions[device.id] = created
        return created
    }

    fun connect(device: TvDevice, onClientKey: (String) -> Unit): JSONObject {
        return getSession(device, onClientKey).connect()
    }

    fun sendKey(device: TvDevice, action: String, onClientKey: (String) -> Unit): JSONObject {
        return getSession(device, onClientKey).sendKey(action)
    }

    fun sendText(device: TvDevice, text: String, submit: Boolean, onClientKey: (String) -> Unit): JSONObject {
        return getSession(device, onClientKey).sendText(text, submit)
    }

    fun sendPointer(device: TvDevice, kind: String, dx: Double, dy: Double, onClientKey: (String) -> Unit): JSONObject {
        return getSession(device, onClientKey).sendPointer(kind, dx, dy)
    }

    fun listApps(device: TvDevice, onClientKey: (String) -> Unit, forceRefresh: Boolean = true): JSONArray {
        return getSession(device, onClientKey).listApps(forceRefresh)
    }

    fun launchApp(
        device: TvDevice,
        appDef: AppDef,
        overrideTarget: String?,
        onClientKey: (String) -> Unit
    ): JSONObject {
        return getSession(device, onClientKey).launchApp(appDef, overrideTarget)
    }

    fun closeAll() {
        sessions.values.forEach { it.close() }
        sessions.clear()
    }
}

private class WebOSSession(
    private val client: OkHttpClient,
    device: TvDevice,
    private var onClientKey: (String) -> Unit
) {
    val ip: String = device.ip
    val port: Int = device.port
    private var name: String = device.name
    private var clientKey: String = device.clientKey

    @Volatile
    private var ws: WebSocket? = null
    @Volatile
    private var pointerWs: WebSocket? = null
    @Volatile
    private var registered = false
    private var muted = false
    private var playing = true
    private var launchPointsCache: List<Pair<String, String>>? = null

    private val reqCounter = AtomicInteger(1)
    private val pending = ConcurrentHashMap<String, CompletableFuture<JSONObject>>()

    private val pointerButtons = mapOf(
        "up" to "UP",
        "down" to "DOWN",
        "left" to "LEFT",
        "right" to "RIGHT",
        "ok" to "ENTER",
        "back" to "BACK",
        "home" to "HOME",
        "menu" to "MENU",
        "exit" to "EXIT",
        "play" to "PLAY",
        "pause" to "PAUSE",
        "rewind" to "REWIND",
        "fast_forward" to "FASTFORWARD",
        "vol_up" to "VOLUMEUP",
        "vol_down" to "VOLUMEDOWN",
        "mute" to "MUTE",
        "num_0" to "0",
        "num_1" to "1",
        "num_2" to "2",
        "num_3" to "3",
        "num_4" to "4",
        "num_5" to "5",
        "num_6" to "6",
        "num_7" to "7",
        "num_8" to "8",
        "num_9" to "9"
    )

    fun updateMeta(device: TvDevice, cb: (String) -> Unit) {
        name = device.name
        if (device.clientKey.isNotBlank()) clientKey = device.clientKey
        onClientKey = cb
    }

    @Synchronized
    fun connect(): JSONObject {
        if (ws != null && registered) {
            return JSONObject().apply {
                put("connected", true)
                put("pairing", false)
                put("message", "Connected to $name ($ip).")
            }
        }
        if (ip.isBlank()) {
            throw IllegalStateException("Enter the LG webOS TV IP address in Settings first.")
        }

        val urls = if (port == 3000) {
            listOf("ws://$ip:3000", "wss://$ip:3001")
        } else {
            listOf("wss://$ip:$port", "ws://$ip:3000")
        }

        var lastError: Throwable? = null
        for (url in urls) {
            try {
                return connectUrl(url)
            } catch (t: Throwable) {
                lastError = t
            }
        }
        throw IllegalStateException(lastError?.message ?: "Could not connect to LG webOS TV at $ip")
    }

    private fun connectUrl(url: String): JSONObject {
        close()
        val future = CompletableFuture<JSONObject>()
        val regId = "reg-${reqCounter.getAndIncrement()}"

        val listener = object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val payload = JSONObject().apply {
                    put("forcePairing", false)
                    put("pairingType", "PROMPT")
                    put("manifest", buildManifest())
                    if (clientKey.isNotBlank()) put("client-key", clientKey)
                }
                val registerMsg = JSONObject().apply {
                    put("id", regId)
                    put("type", "register")
                    put("payload", payload)
                }
                webSocket.send(registerMsg.toString())
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                val msg = runCatching { JSONObject(text) }.getOrNull() ?: return
                val id = msg.optString("id")
                val type = msg.optString("type")

                if (id == regId) {
                    if (type == "registered") {
                        registered = true
                        val newKey = msg.optJSONObject("payload")?.optString("client-key", "").orEmpty()
                        if (newKey.isNotBlank() && newKey != clientKey) {
                            clientKey = newKey
                            onClientKey(newKey)
                        }
                        future.complete(JSONObject().apply {
                            put("connected", true)
                            put("pairing", false)
                            put("message", "Connected to $name ($ip).")
                        })
                    } else if (type == "error") {
                        future.completeExceptionally(
                            IllegalStateException(msg.optString("error", "LG TV rejected pairing"))
                        )
                    }
                    return
                }

                val waiter = pending.remove(id) ?: return
                if (type == "error") {
                    waiter.completeExceptionally(
                        IllegalStateException(msg.optString("error", "LG webOS command error"))
                    )
                } else {
                    waiter.complete(msg.optJSONObject("payload") ?: JSONObject())
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                registered = false
                failPending(t)
                if (!future.isDone) future.completeExceptionally(t)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                registered = false
                failPending(IllegalStateException("LG TV connection closed"))
                if (!future.isDone) {
                    future.completeExceptionally(IllegalStateException("LG TV closed connection before pairing"))
                }
            }
        }

        ws = client.newWebSocket(Request.Builder().url(url).build(), listener)

        return try {
            future.get(4000, TimeUnit.MILLISECONDS)
        } catch (_: java.util.concurrent.TimeoutException) {
            if (ws != null && !registered) {
                JSONObject().apply {
                    put("connected", false)
                    put("pairing", true)
                    put("message", "Pairing prompt sent to your LG TV. Select \"Accept\" on the TV screen.")
                }
            } else {
                throw IllegalStateException("Timed out connecting to LG TV at $url")
            }
        }
    }

    private fun request(uri: String, payload: JSONObject? = null): JSONObject {
        val conn = connect()
        if (conn.optBoolean("pairing")) {
            throw IllegalStateException(conn.optString("message"))
        }
        val socket = ws ?: throw IllegalStateException("LG TV socket not open")
        val id = "cmd-${reqCounter.getAndIncrement()}"
        val waiter = CompletableFuture<JSONObject>()
        pending[id] = waiter

        val msg = JSONObject().apply {
            put("id", id)
            put("type", "request")
            put("uri", uri)
            if (payload != null) put("payload", payload)
        }
        socket.send(msg.toString())

        return try {
            waiter.get(6000, TimeUnit.MILLISECONDS)
        } catch (e: Exception) {
            pending.remove(id)
            throw IllegalStateException(e.cause?.message ?: e.message ?: "LG TV timed out on $uri")
        }
    }

    private fun ensurePointerSocket(): WebSocket {
        pointerWs?.let { return it }
        val res = request("ssap://com.webos.service.networkinput/getPointerInputSocket")
        val socketPath = res.optString("socketPath")
        if (socketPath.isBlank()) {
            throw IllegalStateException("LG TV did not return a pointer input socket.")
        }
        val openFuture = CompletableFuture<WebSocket>()
        val pws = client.newWebSocket(
            Request.Builder().url(socketPath).build(),
            object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    pointerWs = webSocket
                    openFuture.complete(webSocket)
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    if (pointerWs === webSocket) pointerWs = null
                    if (!openFuture.isDone) openFuture.completeExceptionally(t)
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    if (pointerWs === webSocket) pointerWs = null
                }
            }
        )
        return try {
            openFuture.get(5000, TimeUnit.MILLISECONDS)
        } catch (e: Exception) {
            pws.cancel()
            throw IllegalStateException("Could not open LG pointer socket: ${e.message}")
        }
    }

    private fun sendPointerButton(name: String) {
        val msg = "type:button\nname:$name\n\n"
        val pws = ensurePointerSocket()
        if (!pws.send(msg)) {
            pointerWs = null
            ensurePointerSocket().send(msg)
        }
    }

    fun sendPointer(kind: String, dx: Double, dy: Double): JSONObject {
        val msg = when (kind) {
            "click" -> "type:click\n\n"
            "scroll" -> "type:scroll\ndx:${dx.toInt()}\ndy:${dy.toInt()}\n\n"
            else -> "type:move\ndx:${dx.toInt()}\ndy:${dy.toInt()}\ndown:0\n\n"
        }
        val pws = ensurePointerSocket()
        if (!pws.send(msg)) {
            pointerWs = null
            ensurePointerSocket().send(msg)
        }
        return okJson(if (kind == "click") "Pointer click" else "Pointer $kind")
    }

    fun sendKey(action: String): JSONObject {
        when (action) {
            "power" -> {
                request("ssap://system/turnOff")
                close()
                return okJson("Sent Power Off to LG TV")
            }
            "vol_up" -> {
                request("ssap://audio/volumeUp")
                return okJson("Volume Up")
            }
            "vol_down" -> {
                request("ssap://audio/volumeDown")
                return okJson("Volume Down")
            }
            "ch_up" -> {
                sendPointerButton("CHANNELUP")
                return okJson("Channel Up")
            }
            "ch_down" -> {
                sendPointerButton("CHANNELDOWN")
                return okJson("Channel Down")
            }
            "mute" -> {
                muted = !muted
                request("ssap://audio/setMute", JSONObject().put("mute", muted))
                return okJson(if (muted) "Muted" else "Unmuted")
            }
            "play_pause" -> {
                val uri = if (playing) "ssap://media.controls/pause" else "ssap://media.controls/play"
                playing = !playing
                request(uri)
                return okJson(if (playing) "Play" else "Pause")
            }
            "play" -> {
                playing = true
                request("ssap://media.controls/play")
                return okJson("Play")
            }
            "pause" -> {
                playing = false
                request("ssap://media.controls/pause")
                return okJson("Pause")
            }
            "rewind" -> {
                request("ssap://media.controls/rewind")
                return okJson("Rewind")
            }
            "fast_forward" -> {
                request("ssap://media.controls/fastForward")
                return okJson("Fast Forward")
            }
            "input" -> {
                sendPointerButton("INPUT")
                return okJson("Opened Input Picker")
            }
            "multiview" -> {
                var target = "com.webos.app.multiview"
                val installed = runCatching { fetchLaunchPoints(false) }.getOrDefault(emptyList())
                val match = installed.firstOrNull { (id, title) ->
                    Regex("multiview|multi.?view|twinview", RegexOption.IGNORE_CASE).containsMatchIn("$title $id")
                }
                if (match != null) target = match.first
                request("ssap://system.launcher/launch", JSONObject().put("id", target))
                return okJson("Opened Multi View ($target)")
            }
        }

        if (Regex("^HDMI_[1-4]$", RegexOption.IGNORE_CASE).matches(action)) {
            val inputId = action.uppercase()
            request("ssap://tv/switchInput", JSONObject().put("inputId", inputId))
            return okJson("Switched to $inputId")
        }

        val btn = pointerButtons[action]
            ?: throw IllegalArgumentException("Unsupported LG webOS action: $action")
        sendPointerButton(btn)
        return okJson("Sent $btn")
    }

    fun sendText(text: String, submit: Boolean): JSONObject {
        if (text.isNotEmpty()) {
            request(
                "ssap://com.webos.service.ime/insertText",
                JSONObject().put("text", text).put("replace", 0)
            )
        }
        if (submit) {
            request("ssap://com.webos.service.ime/sendEnterKey")
        }
        return okJson(if (submit) "Sent text and Enter" else "Sent text")
    }

    private fun fetchLaunchPoints(forceRefresh: Boolean): List<Pair<String, String>> {
        if (!forceRefresh) {
            launchPointsCache?.let { return it }
        }
        val res = request("ssap://com.webos.applicationManager/listLaunchPoints")
        val arr = res.optJSONArray("launchPoints") ?: JSONArray()
        val list = mutableListOf<Pair<String, String>>()
        for (i in 0 until arr.length()) {
            val lp = arr.optJSONObject(i) ?: continue
            val id = lp.optString("id")
            if (id.isNotBlank()) {
                list.add(id to lp.optString("title", id))
            }
        }
        launchPointsCache = list
        return list
    }

    fun listApps(forceRefresh: Boolean): JSONArray {
        val arr = JSONArray()
        fetchLaunchPoints(forceRefresh).forEach { (id, title) ->
            arr.put(JSONObject().put("id", id).put("title", title))
        }
        return arr
    }

    fun launchApp(appDef: AppDef, overrideTarget: String?): JSONObject {
        val cleanOverride = overrideTarget?.trim().orEmpty()
        if (Regex("^HDMI_[1-4]$", RegexOption.IGNORE_CASE).matches(cleanOverride)) {
            val inputId = cleanOverride.uppercase()
            request("ssap://tv/switchInput", JSONObject().put("inputId", inputId))
            return JSONObject().apply {
                put("ok", true)
                put("target", inputId)
                put("message", "Switched to $inputId for ${appDef.name}")
            }
        }

        var targetId = cleanOverride
        if (targetId.isEmpty()) {
            val installed = runCatching { fetchLaunchPoints(false) }.getOrDefault(emptyList())
            if (installed.isNotEmpty()) {
                val idSet = installed.map { it.first }.toSet()
                targetId = appDef.webosIds.firstOrNull { idSet.contains(it) }.orEmpty()
                if (targetId.isEmpty()) {
                    val kws = appDef.keywords.map { it.lowercase() }
                    targetId = installed.firstOrNull { (id, title) ->
                        val hay = "$title $id".lowercase()
                        kws.any { kw -> hay.contains(kw) }
                    }?.first.orEmpty()
                }
            }
            if (targetId.isEmpty()) {
                targetId = appDef.webosIds.first()
            }
        }

        request("ssap://system.launcher/launch", JSONObject().put("id", targetId))
        return JSONObject().apply {
            put("ok", true)
            put("target", targetId)
            put("message", "Launched ${appDef.name} ($targetId)")
        }
    }

    private fun okJson(msg: String) = JSONObject().put("ok", true).put("message", msg)

    private fun failPending(t: Throwable) {
        pending.values.forEach { it.completeExceptionally(t) }
        pending.clear()
    }

    fun close() {
        pointerWs?.close(1000, "closed")
        pointerWs = null
        ws?.close(1000, "closed")
        ws = null
        registered = false
    }

    private fun buildManifest(): JSONObject {
        val signedPerms = JSONArray(
            listOf(
                "TEST_SECURE", "CONTROL_INPUT_TEXT", "CONTROL_MOUSE_AND_KEYBOARD",
                "READ_INSTALLED_APPS", "READ_LGE_SDX", "READ_NOTIFICATIONS",
                "SEARCH", "WRITE_SETTINGS", "WRITE_NOTIFICATION_ALERT",
                "CONTROL_POWER", "READ_CURRENT_CHANNEL", "READ_RUNNING_APPS",
                "READ_UPDATE_INFO", "UPDATE_FROM_REMOTE_APP",
                "READ_LGE_TV_INPUT_EVENTS", "READ_TV_CURRENT_TIME"
            )
        )
        val perms = JSONArray(
            listOf(
                "LAUNCH", "LAUNCH_WEBAPP", "APP_TO_APP", "CLOSE", "TEST_OPEN",
                "TEST_PROTECTED", "CONTROL_AUDIO", "CONTROL_DISPLAY",
                "CONTROL_INPUT_JOYSTICK", "CONTROL_INPUT_MEDIA_RECORDING",
                "CONTROL_INPUT_MEDIA_PLAYBACK", "CONTROL_INPUT_TV", "CONTROL_POWER",
                "READ_APP_STATUS", "READ_CURRENT_CHANNEL", "READ_INPUT_DEVICE_LIST",
                "READ_NETWORK_STATE", "READ_RUNNING_APPS", "READ_TV_CHANNEL_LIST",
                "WRITE_NOTIFICATION_TOAST", "READ_POWER_STATE", "READ_COUNTRY_INFO",
                "CONTROL_INPUT_TEXT", "CONTROL_MOUSE_AND_KEYBOARD", "READ_INSTALLED_APPS"
            )
        )
        return JSONObject().apply {
            put("manifestVersion", 1)
            put("appVersion", "1.1")
            put("signed", JSONObject().apply {
                put("created", "20140509")
                put("appId", "com.lge.test")
                put("vendorId", "com.lge")
                put("localizedAppNames", JSONObject().put("", "TV Remotes").put("en-US", "TV Remotes"))
                put("localizedVendorNames", JSONObject().put("", "TV Remotes"))
                put("permissions", signedPerms)
                put("serial", "2f930e2d2cfe083771f68e4fe7bb07")
            })
            put("permissions", perms)
            put("signatures", JSONArray().put(
                JSONObject()
                    .put("signatureVersion", 1)
                    .put(
                        "signature",
                        "eyJhbGdvcml0aG0iOiJSU0EtU0hBMjU2Iiwia2V5SWQiOiJ0ZXN0LXNpZ25pbmctY2VydCIsInNpZ25hdHVyZVZlcnNpb24iOjF9"
                    )
            ))
        }
    }
}
