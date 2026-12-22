package dev.chronodesk.companion

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Self-update from the GitHub release that CI publishes on every build of main (public repo, no credentials). */
object Updater {
    private const val BASE = "https://github.com/Baremetal-Core/chrono-desk/releases/download/companion-latest"
    /** The same APK for installing through the browser (Android's own installer shows any error). */
    const val APK_URL = "$BASE/chrono-desk-companion.apk"

    class Update(val versionCode: Long, val versionName: String, val sha256: String)

    @Suppress("DEPRECATION")
    fun installedVersion(context: Context): Long {
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        return if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
    }

    private fun get(url: String): HttpURLConnection =
        (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 8000
            readTimeout = 30000
            instanceFollowRedirects = true
        }

    /** The published build if it is newer than the installed one, else null. */
    fun check(context: Context): Update? {
        val c = get("$BASE/version.json")
        try {
            if (c.responseCode != 200) throw ApiException(c.responseCode, "update check failed (HTTP ${c.responseCode})")
            val j = JSONObject(c.inputStream.bufferedReader().use { it.readText() })
            val u = Update(j.getLong("versionCode"), j.getString("versionName"), j.getString("sha256"))
            return if (u.versionCode > installedVersion(context)) u else null
        } finally {
            c.disconnect()
        }
    }

    /** Downloads the APK, verifies its checksum and hands it to the system installer (Android asks to confirm). */
    fun install(context: Context, u: Update) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            // Android 12+: a later update of an app this one installed can go through without another prompt.
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            val sha = MessageDigest.getInstance("SHA-256")
            val c = get("$BASE/chrono-desk-companion.apk")
            try {
                if (c.responseCode != 200) throw ApiException(c.responseCode, "download failed (HTTP ${c.responseCode})")
                c.inputStream.use { input ->
                    session.openWrite("companion.apk", 0, -1).use { out ->
                        val buf = ByteArray(64 * 1024)
                        while (true) {
                            val n = input.read(buf)
                            if (n < 0) break
                            sha.update(buf, 0, n)
                            out.write(buf, 0, n)
                        }
                        session.fsync(out)
                    }
                }
            } finally {
                c.disconnect()
            }
            val got = sha.digest().joinToString("") { "%02x".format(it) }
            if (!got.equals(u.sha256, ignoreCase = true)) {
                session.abandon()
                throw ApiException(0, "download is corrupt (checksum mismatch)")
            }
            val intent = Intent(context, UpdateReceiver::class.java).setPackage(context.packageName)
            val pending = PendingIntent.getBroadcast(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
            session.commit(pending.intentSender)
        }
    }
}
