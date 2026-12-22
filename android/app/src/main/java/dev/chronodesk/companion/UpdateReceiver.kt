package dev.chronodesk.companion

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.util.Log

/**
 * Receives the installer's result; shows Android's confirmation screen when it needs the user. The outcome is
 * kept so the app can show it (a failed install used to be visible only in the system log).
 */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val detail = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE).orEmpty()
        val prefs = Prefs(context)
        when (status) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                if (confirm == null) {
                    prefs.updateResult = "Update failed: Android did not provide its confirmation screen."
                    return
                }
                prefs.updateResult = "Waiting for your confirmation…"
                runCatching { context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    .onFailure { prefs.updateResult = "Update failed: could not open the confirmation screen ($it)." }
            }
            PackageInstaller.STATUS_SUCCESS -> {
                Log.i("ChronoDesk", "update installed")
                prefs.updateResult = "Update installed."
            }
            else -> {
                Log.w("ChronoDesk", "update failed: $status $detail")
                prefs.updateResult = "Update failed: ${reason(status)}" + if (detail.isEmpty()) "" else " ($detail)"
            }
        }
    }

    private fun reason(status: Int) = when (status) {
        PackageInstaller.STATUS_FAILURE_ABORTED -> "cancelled"
        PackageInstaller.STATUS_FAILURE_BLOCKED -> "blocked (Play Protect or a device policy)"
        PackageInstaller.STATUS_FAILURE_CONFLICT -> "conflicts with the installed app (signed with another key? then uninstall once and install the new APK)"
        PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "not compatible with this device"
        PackageInstaller.STATUS_FAILURE_INVALID -> "invalid APK"
        PackageInstaller.STATUS_FAILURE_STORAGE -> "not enough storage"
        else -> "error $status"
    }
}
