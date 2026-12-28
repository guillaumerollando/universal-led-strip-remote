package expo.modules.ledstripnative

import android.app.Activity
import android.content.Context

/** Variante « libre » (F-Droid) : pas de store de Google, F-Droid propose lui-même les mises à jour. */
internal object StoreUpdate {
  fun info(ctx: Context, done: (String) -> Unit) = done("none|0|false|false")
  fun start(activity: Activity, immediate: Boolean, done: (String) -> Unit) = done("failed")
  fun finish(ctx: Context) = Unit
}
