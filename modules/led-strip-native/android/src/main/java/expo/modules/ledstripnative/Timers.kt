package expo.modules.ledstripnative

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Horaires : une seule alarme, au prochain passage calculé par l'appli (src/services/timers.ts). À l'heure dite, le
 * téléphone lance le JavaScript de l'appli sans ouvrir d'écran ; il envoie les ordres puis programme l'alarme suivante.
 */
object Timers {
  private const val PREFS = "ledstrip_timers"
  const val ACTION = "expo.modules.ledstripnative.TIMER"

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  private fun manager(context: Context) = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
  fun label(context: Context): String = prefs(context).getString("label", null) ?: "LED"

  fun canBeExact(context: Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.S || manager(context).canScheduleExactAlarms()

  fun plan(context: Context, at: Long, label: String) {
    prefs(context).edit().putLong("at", at).putString("label", label).apply()
    arm(context, at)
  }

  /** Redémarrage, mise à jour, nouvelle autorisation : Android a oublié l'alarme, ou peut la rendre exacte. */
  fun restore(context: Context) = arm(context, prefs(context).getLong("at", 0))

  /** L'heure ou le fuseau a changé : l'appli recalcule tout de suite (si elle a un horaire). */
  fun recompute(context: Context) {
    if (prefs(context).getLong("at", 0) > 0) arm(context, System.currentTimeMillis() + 3_000)
  }

  private fun arm(context: Context, at: Long) {
    val intent = Intent(context, TimerReceiver::class.java).setAction(ACTION)
    val pending = PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    if (at <= 0) return manager(context).cancel(pending)
    val time = maxOf(at, System.currentTimeMillis() + 1_000)
    try {
      if (canBeExact(context)) return manager(context).setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, pending)
    } catch (_: SecurityException) {
      // Autorisation retirée entre-temps.
    }
    manager(context).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, pending)
  }

  fun askExact(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    open(context, Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${context.packageName}"))) || openDetails(context)
  }

  private val AUTOSTART = ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")
  fun hasAutostart(): Boolean = listOf("xiaomi", "redmi", "poco").any { Build.MANUFACTURER.equals(it, true) || Build.BRAND.equals(it, true) }
  fun openAutostart(context: Context) {
    open(context, Intent().setComponent(AUTOSTART)) || openDetails(context)
  }

  private fun openDetails(context: Context) =
    open(context, Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))

  private fun open(context: Context, intent: Intent): Boolean = try {
    context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    true
  } catch (_: Exception) {
    false
  }
}

class TimerReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Timers.ACTION -> TimerService.launch(context)
      Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED -> Timers.recompute(context)
      else -> Timers.restore(context)
    }
  }
}

/** Le temps d'envoyer les ordres (quelques secondes, trois minutes au plus). */
class TimerService : HeadlessJsTaskService() {
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    try {
      foreground()
    } catch (_: Exception) {
      // Lancé comme service simple (alarme sans heure exacte) : Android refuse la notification, l'envoi se fait quand même.
    }
    super.onStartCommand(intent, flags, startId)
    return START_NOT_STICKY
  }

  private fun foreground() {
    val notifications = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val label = Timers.label(this)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      notifications.createNotificationChannel(NotificationChannel(CHANNEL, label, NotificationManager.IMPORTANCE_MIN))
    }
    val notification = NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(R.drawable.ledstrip_power_on)
      .setContentTitle(label)
      .setPriority(NotificationCompat.PRIORITY_MIN)
      .build()
    val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE else 0
    ServiceCompat.startForeground(this, 1, notification, type)
  }

  override fun getTaskConfig(intent: Intent?) = HeadlessJsTaskConfig("ledstrip-timers", Arguments.createMap(), 150_000, true)

  override fun onTimeout(startId: Int) = stopSelf()

  companion object {
    private const val CHANNEL = "timers"

    fun launch(context: Context) {
      val intent = Intent(context, TimerService::class.java)
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
      } catch (_: IllegalStateException) {
        // Alarme sans heure exacte : seul un service simple est permis, pendant quelques secondes.
        try {
          context.startService(intent)
        } catch (_: IllegalStateException) {
          // Refusé aussi : l'appli rattrapera à sa prochaine ouverture, ou dira que l'horaire n'a pas été suivi.
        }
      }
    }
  }
}
