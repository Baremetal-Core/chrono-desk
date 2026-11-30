package dev.chronodesk.companion

import android.content.Context
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL

/** Server URL and the companion credential (app-private storage; the server stores only its hash). */
class Prefs(context: Context) {
    private val p = context.getSharedPreferences("chrono-desk", Context.MODE_PRIVATE)
    var server: String
        get() = p.getString("server", "") ?: ""
        set(v) = p.edit().putString("server", v.trimEnd('/')).apply()
    var token: String
        get() = p.getString("token", "") ?: ""
        set(v) = p.edit().putString("token", v).apply()
    var deviceName: String
        get() = p.getString("name", "") ?: ""
        set(v) = p.edit().putString("name", v).apply()
    val paired get() = server.isNotEmpty() && token.isNotEmpty()
}

class ApiException(val code: Int, message: String) : Exception(message)

/** Minimal JSON-over-HTTPS client for the Chrono Desk API (no third-party libraries). */
object Api {
    private fun open(url: String, method: String, token: String?): HttpURLConnection {
        val c = URL(url).openConnection() as HttpURLConnection
        c.requestMethod = method
        c.connectTimeout = 8000
        c.readTimeout = 15000
        c.setRequestProperty("X-Chrono-Desk", "1")
        c.setRequestProperty("Accept", "application/json")
        if (token != null) c.setRequestProperty("Authorization", "Bearer $token")
        return c
    }

    fun postJson(url: String, body: JSONObject, token: String?): JSONObject {
        val c = open(url, "POST", token)
        try {
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body.toString().toByteArray()) }
            val code = c.responseCode
            val text = (if (code < 400) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            val json = runCatching { JSONObject(text) }.getOrDefault(JSONObject())
            if (code >= 400) throw ApiException(code, json.optString("error", "HTTP $code"))
            return json
        } finally {
            c.disconnect()
        }
    }

    /** Exchanges a pairing code for a credential (role comes from the code; "control" is enough). */
    fun pair(server: String, code: String, name: String): String {
        val res = postJson("$server/api/auth/pair", JSONObject().put("code", code).put("name", name).put("client", "companion"), null)
        return res.getString("token")
    }

    /**
     * Reads the server's command stream (Server-Sent Events) until it closes. Each `command` event's data is
     * passed to [onCommand]. Blocking; run it on a background thread and reconnect when it returns.
     */
    fun commandStream(server: String, token: String, onCommand: (JSONObject) -> Unit) {
        val c = open("$server/api/media/companion/commands", "GET", token)
        c.readTimeout = 60_000 // the server pings every 25 s
        c.setRequestProperty("Accept", "text/event-stream")
        try {
            if (c.responseCode != 200) throw ApiException(c.responseCode, "HTTP ${c.responseCode}")
            BufferedReader(InputStreamReader(c.inputStream)).use { r ->
                var event = ""
                val data = StringBuilder()
                while (true) {
                    val line = r.readLine() ?: break
                    when {
                        line.isEmpty() -> {
                            if (event == "command" && data.isNotEmpty()) runCatching { onCommand(JSONObject(data.toString())) }
                            event = ""
                            data.setLength(0)
                        }
                        line.startsWith("event:") -> event = line.substring(6).trim()
                        line.startsWith("data:") -> data.append(line.substring(5).trim())
                    }
                }
            }
        } finally {
            c.disconnect()
        }
    }
}
