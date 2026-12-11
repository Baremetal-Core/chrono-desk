package dev.chronodesk.companion

import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.view.Gravity
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import kotlin.concurrent.thread

/** Setup: server address, pairing code, and a shortcut to the notification-access screen. */
class MainActivity : Activity() {
    private lateinit var prefs: Prefs
    private lateinit var status: TextView
    private lateinit var pairButton: Button
    private lateinit var updateButton: Button
    private var pendingUpdate: Updater.Update? = null
    private var updateNote = ""

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        val pad = (24 * resources.displayMetrics.density).toInt()
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad, pad, pad)
            setBackgroundColor(Color.rgb(12, 16, 23))
        }
        fun label(text: String, size: Float = 16f) = TextView(this).apply {
            this.text = text
            textSize = size
            setTextColor(Color.rgb(232, 237, 244))
            setPadding(0, pad / 2, 0, pad / 4)
        }
        val server = EditText(this).apply {
            hint = "https://falcon.local"
            setText(prefs.server.ifEmpty { "https://" })
            inputType = InputType.TYPE_TEXT_VARIATION_URI
            setTextColor(Color.WHITE)
        }
        val name = EditText(this).apply {
            hint = "Note 20"
            setText(prefs.deviceName.ifEmpty { Build.MODEL })
            setTextColor(Color.WHITE)
        }
        val code = EditText(this).apply {
            hint = "1234 5678"
            inputType = InputType.TYPE_CLASS_NUMBER
            setTextColor(Color.WHITE)
        }
        status = label("", 15f).apply { gravity = Gravity.START }
        pairButton = Button(this).apply {
            text = if (prefs.paired) "Re-pair" else "Pair"
            setOnClickListener {
                val url = server.text.toString().trim().trimEnd('/')
                val c = code.text.toString().filter { it.isDigit() }
                val n = name.text.toString().trim().ifEmpty { Build.MODEL }
                status.text = "Pairing…"
                thread {
                    val msg = try {
                        val token = Api.pair(url, c, n)
                        prefs.server = url
                        prefs.token = token
                        prefs.deviceName = n
                        "Paired."
                    } catch (e: Exception) {
                        "Pairing failed: ${e.message}"
                    }
                    runOnUiThread { status.text = msg; refresh() }
                }
            }
        }
        updateButton = Button(this).apply {
            text = "Check for update"
            setOnClickListener { checkUpdate() }
        }
        val access = Button(this).apply {
            text = "Grant notification access"
            setOnClickListener { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
        }
        root.addView(label("Chrono Desk Companion", 24f))
        root.addView(label("Shows what this phone is playing on Chrono Desk and lets the display control playback. Only media sessions are read — no notifications, messages or other data.", 14f))
        root.addView(label("Server"))
        root.addView(server)
        root.addView(label("Name of this phone"))
        root.addView(name)
        root.addView(label("Pairing code (Settings › Devices & access on an admin display, or sudo scripts/pair.sh --role control)", 14f))
        root.addView(code)
        root.addView(pairButton)
        root.addView(access)
        root.addView(updateButton)
        root.addView(status)
        // Scrolls so the Pair button stays reachable in landscape, DeX and with the keyboard open.
        setContentView(ScrollView(this).apply {
            isFillViewport = true
            setBackgroundColor(Color.rgb(12, 16, 23))
            addView(root)
        })
    }

    override fun onResume() {
        super.onResume()
        refresh()
        if (pendingUpdate == null) checkUpdate() // never installs by itself; only the button does
    }

    /** Looks for a newer build; the same button then installs it. */
    private fun checkUpdate() {
        val pending = pendingUpdate
        updateNote = if (pending != null) "Installing ${pending.versionName}…" else "Checking for update…"
        refresh()
        thread {
            val note = try {
                if (pending != null) {
                    Updater.install(this, pending)
                    pendingUpdate = null
                    "Update downloaded — confirm the installation if Android asks."
                } else {
                    val u = Updater.check(this)
                    pendingUpdate = u
                    if (u != null) "Update ${u.versionName} available." else "App is up to date."
                }
            } catch (e: Exception) {
                "Update failed: ${e.message}"
            }
            runOnUiThread { updateNote = note; refresh() }
        }
    }

    private fun refresh() {
        val enabled = Settings.Secure.getString(contentResolver, "enabled_notification_listeners")
            ?.contains(ComponentName(this, MediaBridge::class.java).flattenToString()) == true
        val lines = listOf(
            if (prefs.paired) "✓ Paired with ${prefs.server}" else "• Not paired",
            if (enabled) "✓ Notification access granted" else "• Notification access needed",
            "Version ${Updater.installedVersion(this)}" + if (updateNote.isEmpty()) "" else " · $updateNote",
            "Tip: set battery usage for this app to Unrestricted so Samsung does not stop it.",
        )
        status.text = lines.joinToString("\n")
        pairButton.text = if (prefs.paired) "Re-pair" else "Pair"
        updateButton.text = pendingUpdate?.let { "Install update ${it.versionName}" } ?: "Check for update"
    }
}
