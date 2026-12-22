package dev.chronodesk.companion

import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Base64
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Reports the phone's active media sessions to Chrono Desk and runs the playback commands the server relays.
 *
 * The notification-listener permission is what Android requires for [MediaSessionManager.getActiveSessions];
 * notifications themselves are never read ([onNotificationPosted] does nothing).
 */
class MediaBridge : NotificationListenerService() {
    private lateinit var prefs: Prefs
    private lateinit var sessions: MediaSessionManager
    private val worker = HandlerThread("chrono-media").apply { start() }
    private val handler = Handler(worker.looper)
    private val controllers = mutableMapOf<String, MediaController>()
    private val callbacks = mutableMapOf<String, MediaController.Callback>()
    /** Last artwork key sent per package, so covers are only uploaded when the track changes. */
    private val sentArt = mutableMapOf<String, String>()
    @Volatile private var running = false
    @Volatile private var stream: HttpURLConnection? = null
    @Volatile private var commandThread: Thread? = null
    @Volatile private var lastFallbackTry = 0L

    private val sessionsChanged = MediaSessionManager.OnActiveSessionsChangedListener { list -> handler.post { track(list ?: emptyList()) } }
    private val heartbeat = object : Runnable {
        override fun run() {
            report()
            handler.postDelayed(this, 30_000) // the server forgets a phone after 3 minutes of silence
        }
    }

    override fun onListenerConnected() {
        prefs = Prefs(this)
        sessions = getSystemService(Context.MEDIA_SESSION_SERVICE) as MediaSessionManager
        val me = ComponentName(this, MediaBridge::class.java)
        sessions.addOnActiveSessionsChangedListener(sessionsChanged, me, handler)
        handler.post { track(sessions.getActiveSessions(me)) }
        handler.post(heartbeat)
        running = true
        commandThread = thread(name = "chrono-commands", isDaemon = true) { commandLoop() }
        instance = this
    }

    /** The server address or credential changed: report and reconnect the command stream right away. */
    private fun restart() {
        handler.post { report() }
        stream?.disconnect()
        commandThread?.interrupt()
    }

    override fun onListenerDisconnected() {
        if (instance === this) instance = null
        running = false
        stream?.disconnect()
        handler.removeCallbacksAndMessages(null)
        runCatching { sessions.removeOnActiveSessionsChangedListener(sessionsChanged) }
        callbacks.forEach { (pkg, cb) -> controllers[pkg]?.unregisterCallback(cb) }
        controllers.clear()
        callbacks.clear()
    }

    override fun onDestroy() {
        worker.quitSafely()
        super.onDestroy()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) = Unit

    private fun track(list: List<MediaController>) {
        val now = list.associateBy { it.packageName }
        (controllers.keys - now.keys).forEach { pkg -> callbacks.remove(pkg)?.let { controllers[pkg]?.unregisterCallback(it) }; controllers.remove(pkg); sentArt.remove(pkg) }
        now.forEach { (pkg, c) ->
            if (controllers[pkg]?.sessionToken == c.sessionToken) return@forEach
            callbacks.remove(pkg)?.let { controllers[pkg]?.unregisterCallback(it) }
            val cb = object : MediaController.Callback() {
                override fun onPlaybackStateChanged(state: PlaybackState?) = scheduleReport()
                override fun onMetadataChanged(metadata: MediaMetadata?) = scheduleReport()
            }
            c.registerCallback(cb, handler)
            controllers[pkg] = c
            callbacks[pkg] = cb
        }
        scheduleReport()
    }

    private val reportNow = Runnable { report() }
    private fun scheduleReport() {
        handler.removeCallbacks(reportNow)
        handler.postDelayed(reportNow, 400) // coalesce bursts of callbacks
    }

    private fun report() {
        if (!prefs.paired) return
        val arr = JSONArray()
        val jobs = mutableListOf<() -> Unit>()
        controllers.values.forEach { c -> session(c, jobs)?.let(arr::put) }
        val body = JSONObject().put("sessions", arr)
        val server = prefs.server
        val token = prefs.token
        thread(isDaemon = true) {
            try {
                jobs.forEach { it() } // artwork may need network or file access, so never on the main thread
                Api.postJson("$server/api/media/companion/state", body, token)
                prefs.lastReportError = ""
            } catch (e: ApiException) {
                Log.w(TAG, "report refused: ${e.code} ${e.message}")
                prefs.lastReportError = Api.describe(e, server)
                if (e.code == 401) prefs.dropToken(token) // revoked: ask to pair again
            } catch (e: Exception) {
                Log.w(TAG, "report failed: $e")
                prefs.lastReportError = Api.describe(e, server)
                tryDefaultServer(server, token)
            } finally {
                prefs.lastReportAt = System.currentTimeMillis()
            }
        }
    }

    /**
     * The saved address does not answer: if the built-in default (the Tailscale address) knows this phone's
     * credential, switch to it, so a phone paired on the home address keeps working away from home.
     */
    private fun tryDefaultServer(failed: String, token: String) {
        val fallback = Prefs.DEFAULT_SERVER
        val now = SystemClock.elapsedRealtime()
        if (fallback.isEmpty() || fallback == failed || now - lastFallbackTry < 5 * 60_000) return
        lastFallbackTry = now
        try {
            if (Api.knows(fallback, token) && prefs.server == failed && prefs.token == token) {
                Log.i(TAG, "switching to $fallback")
                prefs.server = fallback
                restart()
            }
        } catch (e: Exception) {
            Log.w(TAG, "default server failed too: $e")
        }
    }

    private fun session(c: MediaController, jobs: MutableList<() -> Unit>): JSONObject? {
        val st = c.playbackState ?: return null
        val md = c.metadata
        val status = when (st.state) {
            PlaybackState.STATE_PLAYING, PlaybackState.STATE_BUFFERING, PlaybackState.STATE_FAST_FORWARDING, PlaybackState.STATE_REWINDING -> "playing"
            PlaybackState.STATE_PAUSED -> "paused"
            else -> "idle"
        }
        val title = md?.getString(MediaMetadata.METADATA_KEY_TITLE)
        val artist = md?.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: md?.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)
        val album = md?.getString(MediaMetadata.METADATA_KEY_ALBUM)
        val duration = md?.getLong(MediaMetadata.METADATA_KEY_DURATION)?.takeIf { it > 0 }
        val position = st.position.takeIf { it >= 0 }?.let { p ->
            if (status == "playing") p + ((SystemClock.elapsedRealtime() - st.lastPositionUpdateTime) * st.playbackSpeed).toLong() else p
        }
        val a = st.actions
        val has = { bit: Long -> a and bit != 0L }
        val info = c.playbackInfo
        val o = JSONObject()
            .put("package", c.packageName)
            .put("app", appLabel(c.packageName))
            .put("status", status)
            .put("title", title ?: JSONObject.NULL)
            .put("artist", artist ?: JSONObject.NULL)
            .put("album", album ?: JSONObject.NULL)
            .put("durationSec", duration?.let { it / 1000.0 } ?: JSONObject.NULL)
            .put("positionSec", position?.let { it / 1000.0 } ?: JSONObject.NULL)
            .put("volume", info?.takeIf { it.maxVolume > 0 }?.let { it.currentVolume.toDouble() / it.maxVolume } ?: JSONObject.NULL)
            .put(
                "capabilities",
                JSONObject()
                    .put("play", has(PlaybackState.ACTION_PLAY) || has(PlaybackState.ACTION_PLAY_PAUSE))
                    .put("pause", has(PlaybackState.ACTION_PAUSE) || has(PlaybackState.ACTION_PLAY_PAUSE))
                    .put("next", has(PlaybackState.ACTION_SKIP_TO_NEXT))
                    .put("previous", has(PlaybackState.ACTION_SKIP_TO_PREVIOUS))
                    .put("seek", has(PlaybackState.ACTION_SEEK_TO) && duration != null)
                    .put("volume", info != null && info.volumeControl != android.media.VolumeProvider.VOLUME_CONTROL_FIXED),
            )
        val key = "$title|$artist|$album"
        if (sentArt[c.packageName] != key) {
            val bmp = md?.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART) ?: md?.getBitmap(MediaMetadata.METADATA_KEY_ART)
            val uris = listOf(MediaMetadata.METADATA_KEY_ART_URI, MediaMetadata.METADATA_KEY_ALBUM_ART_URI, MediaMetadata.METADATA_KEY_DISPLAY_ICON_URI)
                .mapNotNull { md?.getString(it) }
            o.put("art", JSONObject.NULL)
            jobs += { o.put("art", bestArt(bmp, uris)?.let { encode(it) } ?: JSONObject.NULL) }
            sentArt[c.packageName] = key
        }
        return o
    }

    /** The embedded bitmap is often a small thumbnail; the art URI usually points at the full-size cover. */
    private fun bestArt(embedded: Bitmap?, uris: List<String>): Bitmap? {
        val fromUri = uris.firstNotNullOfOrNull { runCatching { decodeUri(it) }.onFailure { e -> Log.w(TAG, "art uri failed: $e") }.getOrNull() }
        return listOfNotNull(embedded, fromUri).maxByOrNull { maxOf(it.width, it.height) }
    }

    private fun open(uri: String): InputStream? {
        val u = Uri.parse(uri)
        return when (u.scheme) {
            "http", "https" -> URL(uri).openConnection().apply { connectTimeout = 5_000; readTimeout = 8_000 }.getInputStream()
            "content", "file", "android.resource" -> contentResolver.openInputStream(u)
            else -> null
        }
    }

    /** Decodes at the smallest sample size that still keeps at least ART_PX on the long side. */
    private fun decodeUri(uri: String): Bitmap? {
        val bytes = open(uri)?.use { it.readBytes() } ?: return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= ART_PX) sample *= 2
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
    }

    private fun encode(bmp: Bitmap): JSONObject {
        val scale = ART_PX.toFloat() / maxOf(bmp.width, bmp.height)
        val small = if (scale < 1f) Bitmap.createScaledBitmap(bmp, (bmp.width * scale).toInt(), (bmp.height * scale).toInt(), true) else bmp
        val out = ByteArrayOutputStream()
        small.compress(Bitmap.CompressFormat.JPEG, 85, out)
        return JSONObject().put("mime", "image/jpeg").put("base64", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP))
    }

    private fun appLabel(pkg: String): String =
        runCatching { packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString() }.getOrDefault(pkg)

    /** Keeps the command stream open, reconnecting with bounded backoff. */
    private fun commandLoop() {
        var delay = 2_000L
        while (running) {
            try {
                if (!prefs.paired) {
                    Thread.sleep(10_000)
                    continue
                }
                val token = prefs.token
                try {
                    Api.commandStream(prefs.server, token, { stream = it }) { cmd -> handler.post { run(cmd) } }
                    delay = 2_000L
                } catch (e: ApiException) {
                    Log.w(TAG, "command stream refused: ${e.code}")
                    if (e.code == 401) prefs.dropToken(token)
                } catch (e: Exception) {
                    Log.w(TAG, "command stream dropped: $e")
                } finally {
                    stream = null
                }
                Thread.sleep(delay)
                delay = minOf(delay * 2, 60_000L)
            } catch (e: InterruptedException) {
                delay = 2_000L // settings changed: reconnect now
            }
        }
    }

    private fun run(cmd: JSONObject) {
        val c = controllers[cmd.optString("package")] ?: return
        val t = c.transportControls
        when (cmd.optString("action")) {
            "play" -> t.play()
            "pause" -> t.pause()
            "toggle" -> if (c.playbackState?.state == PlaybackState.STATE_PLAYING) t.pause() else t.play()
            "next" -> t.skipToNext()
            "previous" -> t.skipToPrevious()
            "seek" -> t.seekTo((cmd.optDouble("value", 0.0) * 1000).toLong())
            "volume" -> c.playbackInfo?.let { c.setVolumeTo((cmd.optDouble("value", 0.0) * it.maxVolume).toInt(), 0) }
        }
        scheduleReport()
    }

    companion object {
        private const val TAG = "ChronoDesk"
        private const val ART_PX = 800
        @Volatile private var instance: MediaBridge? = null

        /**
         * Call after pairing or changing the address. A running service reconnects at once; one that Android
         * stopped (after an update, or by battery management) is asked to come back.
         */
        fun settingsChanged(context: Context) {
            val running = instance
            if (running != null) running.restart()
            else runCatching { NotificationListenerService.requestRebind(ComponentName(context, MediaBridge::class.java)) }
        }
    }
}
