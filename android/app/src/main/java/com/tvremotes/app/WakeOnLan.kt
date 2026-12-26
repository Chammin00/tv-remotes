package com.tvremotes.app

import org.json.JSONObject
import java.io.File
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress

object WakeOnLan {
    fun normalizeMac(mac: String?): String {
        val hex = (mac ?: "").replace(Regex("[^0-9a-fA-F]"), "").uppercase()
        if (hex.length != 12) return ""
        return hex.chunked(2).joinToString(":")
    }

    fun lookupMacForIp(ip: String): String {
        if (ip.isBlank()) return ""
        return try {
            val file = File("/proc/net/arp")
            if (!file.exists()) return ""
            file.readLines().forEach { line ->
                val parts = line.trim().split(Regex("\\s+"))
                if (parts.size >= 4 && parts[0] == ip) {
                    val mac = normalizeMac(parts[3])
                    if (mac.isNotEmpty() && mac != "00:00:00:00:00:00") return mac
                }
            }
            ""
        } catch (_: Exception) {
            ""
        }
    }

    fun send(mac: String?): JSONObject {
        val clean = normalizeMac(mac)
        if (clean.isEmpty()) {
            throw IllegalStateException(
                "No MAC address saved for this TV. Open Settings to enter the TV MAC address."
            )
        }
        val macBytes = clean.split(":").map { it.toInt(16).toByte() }.toByteArray()
        val packetBytes = ByteArray(6 + 16 * 6)
        for (i in 0 until 6) packetBytes[i] = 0xFF.toByte()
        for (i in 0 until 16) {
            System.arraycopy(macBytes, 0, packetBytes, 6 + i * 6, 6)
        }

        DatagramSocket().use { socket ->
            socket.broadcast = true
            val addr = InetAddress.getByName("255.255.255.255")
            socket.send(DatagramPacket(packetBytes, packetBytes.size, addr, 9))
        }

        return JSONObject()
            .put("ok", true)
            .put("mac", clean)
            .put("message", "Sent Wake-on-LAN to $clean")
    }
}
