package dev.chronodesk.companion

import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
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
    private lateinit var codeField: EditText
    private var pendingUpdate: Updater.Update? = null
    private var updateNote = ""
    /** Result of the last Pair / Save tap; stays on screen until the next one. */
    private var pairNote = ""
    private val ui = Handler(Looper.getMainLooper())
    private val tick = object : Runnable {
        override fun run() {
            refresh()
            ui.postDelayed(this, 5_000)
        }
    }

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
            hint = Prefs.DEFAULT_SERVER.ifEmpty { "https://falcon.local" }
            setText(prefs.server.ifEmpty { Prefs.DEFAULT_SERVER.ifEmpty { "https://" } })
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setTextColor(Color.WHITE)
        }
        val name = EditText(this).apply {
            hint = "Note 20"
            setText(prefs.deviceName.ifEmpty { Build.MODEL })
            setTextColor(Color.WHITE)
        }
        codeField = EditText(this).apply {
            hint = "1234 5678"
            inputType = InputType.TYPE_CLASS_NUMBER
            setTextColor(Color.WHITE)
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
                override fun afterTextChanged(s: Editable?) = refresh()
            })
        }
        status = label("", 15f).apply { gravity = Gravity.START }
        pairButton = Button(this).apply {
            setOnClickListener {
                val url = Api.normalize(server.text.toString())
                val c = codeField.text.toString().filter { it.isDigit() }
                val n = name.text.toString().trim().ifEmpty { Build.MODEL }
                server.setText(url)
                pairNote = if (c.isNotEmpty()) "Pairing with $url…" else "Checking $url…"
                refresh()
                thread {
                    val msg = try {
                        when {
                            // A code: new pairing (a phone with the same name takes over its old entry).
                            c.isNotEmpty() -> {
                                val token = Api.pair(url, c, n)
                                prefs.server = url
                                prefs.token = token
                                prefs.deviceName = n
                                runOnUiThread { codeField.setText("") }
                                "✓ Paired with $url."
                            }
                            // No code: same server at another address (e.g. home → Tailscale); the pairing is kept.
                            prefs.paired -> {
                                if (!Api.knows(url, prefs.token)) throw ApiException(401, "$url does not know this phone. Enter a pairing code to pair again.")
                                prefs.server = url
                                "✓ Now using $url (pairing kept)."
                            }
                            else -> "Enter the pairing code first."
                        }
                    } catch (e: Exception) {
                        "✗ Failed: ${Api.describe(e, url)}"
                    }
                    if (msg.startsWith("✓")) {
                        prefs.lastReportAt = 0
                        prefs.lastReportError = ""
                        MediaBridge.settingsChanged(this@MainActivity)
                    }
                    runOnUiThread { pairNote = msg; refresh() }
                }
            }
        }
        updateButton = Button(this).apply {
            text = "Check for update"
            setOnClickListener { checkUpdate() }
        }
        val download = Button(this).apply {
            text = "Download update in browser"
            setOnClickListener { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(Updater.APK_URL))) }
        }
        val access = Button(this).apply {
            text = "Grant notification access"
            setOnClickListener { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
        }
        root.addView(label("Chrono Desk Companion", 24f))
        root.addView(label("Shows what this phone is playing on Chrono Desk and lets the display control playback. Only media sessions are read — no notifications, messages or other data.", 14f))
        root.addView(label("Server (change it and tap Save to keep the pairing; a code is only needed to pair)", 14f))
        root.addView(server)
        root.addView(label("Name of this phone"))
        root.addView(name)
        root.addView(label("Pairing code (Settings › Devices & access on an admin display, or sudo scripts/pair.sh --role control)", 14f))
        root.addView(codeField)
        root.addView(pairButton)
        root.addView(access)
        root.addView(updateButton)
        root.addView(download)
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
        // Android may have stopped the service (after an update, or battery management): ask it to come back.
        if (prefs.paired && accessGranted() && System.currentTimeMillis() - prefs.lastReportAt > 90_000) MediaBridge.settingsChanged(this)
        ui.post(tick)
        if (pendingUpdate == null) checkUpdate() // never installs by itself; only the button does
    }

    override fun onPause() {
        ui.removeCallbacks(tick)
        super.onPause()
    }

    private fun accessGranted() = Settings.Secure.getString(contentResolver, "enabled_notification_listeners")
        ?.contains(ComponentName(this, MediaBridge::class.java).flattenToString()) == true

    /** Looks for a newer build; the same button then installs it. */
    private fun checkUpdate() {
        val pending = pendingUpdate
        updateNote = if (pending != null) "Installing ${pending.versionName}…" else "Checking for update…"
        refresh()
        thread {
            val note = try {
                if (pending != null) {
                    prefs.updateResult = ""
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
        val enabled = accessGranted()
        val ago = (System.currentTimeMillis() - prefs.lastReportAt) / 1000
        val reporting = when {
            !prefs.paired || !enabled -> null
            prefs.lastReportAt == 0L -> "• Not reporting yet"
            prefs.lastReportError.isNotEmpty() -> "✗ Last report failed ($ago s ago): ${prefs.lastReportError}"
            ago > 90 -> "• No report for ${ago / 60} min: open media or toggle notification access"
            else -> "✓ Reporting to Chrono Desk (last $ago s ago)"
        }
        val lines = listOfNotNull(
            pairNote.ifEmpty { null },
            if (prefs.paired) "✓ Paired with ${prefs.server}" else "• Not paired",
            if (enabled) "✓ Notification access granted" else "• Notification access needed",
            reporting,
            "Version ${Updater.installedVersion(this)}" + if (updateNote.isEmpty()) "" else " · $updateNote",
            prefs.updateResult.ifEmpty { null },
            "Tip: set battery usage for this app to Unrestricted so Samsung does not stop it.",
        )
        status.text = lines.joinToString("\n")
        pairButton.text = when {
            codeField.text.any { it.isDigit() } -> if (prefs.paired) "Re-pair" else "Pair"
            prefs.paired -> "Save address"
            else -> "Pair"
        }
        updateButton.text = pendingUpdate?.let { "Install update ${it.versionName}" } ?: "Check for update"
    }
}
