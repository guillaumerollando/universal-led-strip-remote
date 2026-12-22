package expo.modules.ledstripnative

import android.annotation.SuppressLint
import android.content.Context
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import android.os.Looper

/**
 * Position approximative, pour l'heure du lever et du coucher du soleil : la dernière connue du téléphone, sinon une
 * seule demande au réseau. Lue une fois, à la demande de la personne ; l'appli ne garde qu'un dixième de degré.
 */
internal object Place {
  private const val TIMEOUT_MS = 20_000L

  @SuppressLint("MissingPermission")
  fun find(context: Context, done: (List<Double>?) -> Unit) {
    val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    val answer = { l: Location? -> done(l?.let { listOf(it.latitude, it.longitude) }) }
    val enabled = try { lm.getProviders(true) } catch (_: SecurityException) { return done(null) }
    // Où que soit la dernière position connue, elle suffit : le soleil se couche à la même heure à 10 km près.
    val known = enabled.mapNotNull { p -> try { lm.getLastKnownLocation(p) } catch (_: Exception) { null } }.maxByOrNull { it.time }
    if (known != null) return answer(known)
    val provider = listOf(LocationManager.NETWORK_PROVIDER, "fused", LocationManager.GPS_PROVIDER).firstOrNull { it in enabled } ?: return done(null)
    val main = Handler(Looper.getMainLooper())
    var finished = false
    val finish = { l: Location? -> if (!finished) { finished = true; answer(l) } }
    try {
      if (Build.VERSION.SDK_INT >= 30) {
        lm.getCurrentLocation(provider, null, context.mainExecutor) { finish(it) }
      } else {
        val listener = object : LocationListener {
          override fun onLocationChanged(l: Location) { lm.removeUpdates(this); finish(l) }
          @Deprecated("Android 10 et avant") override fun onStatusChanged(p: String?, s: Int, e: android.os.Bundle?) {}
          override fun onProviderEnabled(p: String) {}
          override fun onProviderDisabled(p: String) {}
        }
        @Suppress("DEPRECATION") lm.requestSingleUpdate(provider, listener, Looper.getMainLooper())
        main.postDelayed({ lm.removeUpdates(listener) }, TIMEOUT_MS)
      }
      main.postDelayed({ finish(null) }, TIMEOUT_MS)
    } catch (_: Exception) {
      finish(null)
    }
  }
}
