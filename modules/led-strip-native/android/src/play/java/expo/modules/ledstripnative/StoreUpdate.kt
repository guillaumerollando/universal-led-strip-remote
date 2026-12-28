package expo.modules.ledstripnative

import android.app.Activity
import android.content.Context
import com.google.android.play.core.appupdate.AppUpdateInfo
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.InstallStateUpdatedListener
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability

/**
 * Mise à jour proposée dans l'appli, par la fenêtre officielle de Google Play (standard-mise-a-jour.md). Seulement le
 * pont : le moment et la fréquence sont décidés par `storeUpdate.ts`. Hors du Play Store : « none ».
 * Même fichier dans chaque appli ; modèle : ~/Dev/Atelier/modeles/mise-a-jour/react-native.
 */
internal object StoreUpdate {
  private var manager: AppUpdateManager? = null
  private var last: AppUpdateInfo? = null

  private fun manager(ctx: Context) =
    manager ?: AppUpdateManagerFactory.create(ctx.applicationContext).also { manager = it }

  private fun options(immediate: Boolean) =
    AppUpdateOptions.newBuilder(if (immediate) AppUpdateType.IMMEDIATE else AppUpdateType.FLEXIBLE).build()

  /** « état|priorité|flexible|immédiate » ; état : none, available, downloaded ou running (immédiate interrompue). */
  fun info(ctx: Context, done: (String) -> Unit) {
    manager(ctx).appUpdateInfo.addOnCompleteListener { t ->
      val i = if (t.isSuccessful) t.result else null
      last = i
      if (i == null) return@addOnCompleteListener done("none|0|false|false")
      val state = when {
        i.installStatus() == InstallStatus.DOWNLOADED -> "downloaded"
        i.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS -> "running"
        i.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE -> "available"
        else -> "none"
      }
      done("$state|${i.updatePriority()}|${i.isUpdateTypeAllowed(options(false))}|${i.isUpdateTypeAllowed(options(true))}")
    }
  }

  /**
   * Ouvre la fenêtre de Google : « refused », « failed », ou « ok ». Pour une flexible, « ok » n'arrive qu'une fois la
   * mise à jour téléchargée, prête à installer.
   */
  fun start(activity: Activity, immediate: Boolean, done: (String) -> Unit) {
    val info = last
    last = null // une réponse de Google ne sert qu'une fois
    if (info == null || !info.isUpdateTypeAllowed(options(immediate))) return done("failed")
    val m = manager(activity)
    var finished = false
    var listener: InstallStateUpdatedListener? = null
    fun end(result: String) {
      if (finished) return
      finished = true
      listener?.let { m.unregisterListener(it) }
      done(result)
    }
    if (!immediate) {
      listener = InstallStateUpdatedListener { s ->
        when (s.installStatus()) {
          InstallStatus.DOWNLOADED -> end("ok")
          InstallStatus.FAILED, InstallStatus.CANCELED -> end("failed")
          else -> Unit
        }
      }.also { m.registerListener(it) }
    }
    m.startUpdateFlow(info, activity, options(immediate)).addOnCompleteListener { t ->
      when {
        !t.isSuccessful -> end("failed")
        t.result == Activity.RESULT_CANCELED -> end("refused")
        t.result != Activity.RESULT_OK -> end("failed")
        immediate -> end("ok")
      }
    }
  }

  /** Installe la mise à jour téléchargée : l'appli redémarre. */
  fun finish(ctx: Context) {
    manager(ctx).completeUpdate()
  }
}
