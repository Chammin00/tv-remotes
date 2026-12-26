package com.tvremotes.app

import android.content.Context
import android.net.wifi.WifiManager
import org.json.JSONArray
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

object LanDiscovery {
    private fun getLocalSubnetPrefix(): String? {
        val interfaces = NetworkInterface.getNetworkInterfaces() ?: return null
        while (interfaces.hasMoreElements()) {
            val nif = interfaces.nextElement()
            if (!nif.isUp || nif.isLoopback) continue
            val addrs = nif.inetAddresses
            while (addrs.hasMoreElements()) {
                val addr = addrs.nextElement()
                if (addr is Inet4Address && !addr.isLoopbackAddress) {
                    val host = addr.hostAddress ?: continue
                    if (host.startsWith("192.168.") || host.startsWith("10.") || host.startsWith("172.")) {
                        val parts = host.split(".")
                        if (parts.size == 4) return "${parts[0]}.${parts[1]}.${parts[2]}"
                    }
                }
            }
        }
        return null
    }

    private fun probePort(ip: String, port: Int, timeoutMs: Int = 260): Boolean {
        return try {
            Socket().use { s ->
                s.connect(InetSocketAddress(ip, port), timeoutMs)
                true
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun scanSubnetPorts(found: ConcurrentHashMap<String, JSONObject>) {
        val prefix = getLocalSubnetPrefix() ?: return
        val pool = Executors.newFixedThreadPool(48)
        for (i in 1..254) {
            val ip = "$prefix.$i"
            pool.execute {
                val p3001 = probePort(ip, 3001)
                val p3000 = if (!p3001) probePort(ip, 3000) else false
                if (p3001 || p3000) {
                    found.putIfAbsent(
                        "webos:$ip",
                        JSONObject().apply {
                            put("name", "LG webOS TV ($ip)")
                            put("ip", ip)
                            put("port", if (p3001) 3001 else 3000)
                            put("type", "webos")
                            put("source", "port-scan")
                        }
                    )
                }
                if (probePort(ip, 5555)) {
                    found.putIfAbsent(
                        "adb:$ip",
                        JSONObject().apply {
                            put("name", "Fire TV / Android TV ($ip)")
                            put("ip", ip)
                            put("port", 5555)
                            put("type", "adb")
                            put("source", "port-scan")
                        }
                    )
                }
                if (probePort(ip, 8060)) {
                    found.putIfAbsent(
                        "roku:$ip",
                        JSONObject().apply {
                            put("name", "Roku TV ($ip)")
                            put("ip", ip)
                            put("port", 8060)
                            put("type", "roku")
                            put("source", "port-scan")
                        }
                    )
                }
                if (probePort(ip, 8002)) {
                    found.putIfAbsent(
                        "samsung:$ip",
                        JSONObject().apply {
                            put("name", "Samsung TV ($ip)")
                            put("ip", ip)
                            put("port", 8002)
                            put("type", "samsung")
                            put("source", "port-scan")
                        }
                    )
                }
            }
        }
        pool.shutdown()
        runCatching { pool.awaitTermination(5, TimeUnit.SECONDS) }
    }

    private fun scanSsdp(context: Context, found: ConcurrentHashMap<String, JSONObject>, timeoutMs: Int = 2200) {
        val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        val lock = wifi?.createMulticastLock("tv_remotes_ssdp")?.apply {
            setReferenceCounted(true)
            acquire()
        }

        try {
            val socket = DatagramSocket()
            socket.soTimeout = 350
            val group = InetAddress.getByName("239.255.255.250")

            val lgPayload = (
                "M-SEARCH * HTTP/1.1\r\n" +
                    "HOST: 239.255.255.250:1900\r\n" +
                    "MAN: \"ssdp:discover\"\r\n" +
                    "MX: 2\r\n" +
                    "ST: urn:lge-com:service:webos-second-screen:1\r\n\r\n"
                ).toByteArray(Charsets.UTF_8)

            val allPayload = (
                "M-SEARCH * HTTP/1.1\r\n" +
                    "HOST: 239.255.255.250:1900\r\n" +
                    "MAN: \"ssdp:discover\"\r\n" +
                    "MX: 2\r\n" +
                    "ST: ssdp:all\r\n\r\n"
                ).toByteArray(Charsets.UTF_8)

            socket.send(DatagramPacket(lgPayload, lgPayload.size, group, 1900))
            socket.send(DatagramPacket(allPayload, allPayload.size, group, 1900))

            val end = System.currentTimeMillis() + timeoutMs
            val buf = ByteArray(2048)

            while (System.currentTimeMillis() < end) {
                try {
                    val packet = DatagramPacket(buf, buf.size)
                    socket.receive(packet)
                    val ip = packet.address?.hostAddress ?: continue
                    val text = String(packet.data, 0, packet.length, Charsets.UTF_8)

                    val isLg = Regex("webos|lge-com|LG Electronics", RegexOption.IGNORE_CASE).containsMatchIn(text)
                    val isAndroid = Regex("Android|FireTV|AFT|DIAL|Google Cast", RegexOption.IGNORE_CASE).containsMatchIn(text)

                    if (isLg) {
                        found.putIfAbsent(
                            "webos:$ip",
                            JSONObject().apply {
                                put("name", "LG webOS TV ($ip)")
                                put("ip", ip)
                                put("port", 3001)
                                put("type", "webos")
                                put("source", "ssdp")
                            }
                        )
                    } else if (isAndroid) {
                        found.putIfAbsent(
                            "adb:$ip",
                            JSONObject().apply {
                                put("name", "Fire TV / Android TV ($ip)")
                                put("ip", ip)
                                put("port", 5555)
                                put("type", "adb")
                                put("source", "ssdp")
                            }
                        )
                    }
                } catch (_: SocketTimeoutException) {
                    // Continue until timeout expires
                }
            }
            socket.close()
        } catch (_: Exception) {
            // Return whatever was discovered
        } finally {
            runCatching { if (lock?.isHeld == true) lock.release() }
        }
    }

    fun discover(context: Context): JSONArray {
        val found = ConcurrentHashMap<String, JSONObject>()
        val t1 = Thread { scanSsdp(context, found) }
        val t2 = Thread { scanSubnetPorts(found) }
        t1.start()
        t2.start()
        runCatching { t1.join(3500) }
        runCatching { t2.join(5500) }

        return JSONArray().apply {
            found.values.forEach { put(it) }
        }
    }
}
