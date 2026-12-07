package expo.modules.ledstripnative

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.LuminanceSource
import com.google.zxing.MultiFormatReader
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.GlobalHistogramBinarizer
import com.google.zxing.common.HybridBinarizer
import com.journeyapps.barcodescanner.ScanIntentResult
import com.journeyapps.barcodescanner.ScanOptions
import expo.modules.kotlin.Promise

/**
 * Variante « libre » (F-Droid) : rien de Google Play. Lecture de QR code par ZXing (Apache 2.0) — à la caméra avec
 * zxing-android-embedded (demande l'autorisation caméra), dans une image avec zxing:core. Pas de fenêtre d'avis :
 * F-Droid n'a pas de notes.
 */
internal object Flavor {
  const val NAME = "libre"
  const val HAS_REVIEW = false

  /** Ouvre le lecteur de ZXing ; la réponse arrive par OnActivityResult (`requestCode`). Renvoie true. */
  fun scanQr(activity: Activity, requestCode: Int, promise: Promise): Boolean {
    val options = ScanOptions()
      .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
      .setPrompt("")
      .setBeepEnabled(false)
      .setOrientationLocked(false)
    activity.startActivityForResult(options.createScanIntent(activity), requestCode)
    return true
  }

  /** Texte du QR code lu par le lecteur de ZXing, ou null si annulé. */
  fun scanResult(resultCode: Int, data: Intent?): String? = ScanIntentResult.parseActivityResult(resultCode, data).contents

  /** Lit le QR code d'une image choisie (hors du fil principal) : son texte, "" si elle n'en contient pas. */
  fun readQrImage(context: Context, uri: Uri, promise: Promise) {
    Thread {
      val text = runCatching { decode(context, uri) }.getOrNull()
      promise.resolve(text ?: "")
    }.start()
  }

  /** Pas de store, pas d'avis : jamais déclarée au JS (HAS_REVIEW = false). */
  fun requestReview(activity: Activity, promise: Promise) = promise.resolve(false)

  private fun decode(context: Context, uri: Uri): String? {
    val bitmap = loadBitmap(context, uri) ?: return null
    val pixels = IntArray(bitmap.width * bitmap.height)
    bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
    val source: LuminanceSource = RGBLuminanceSource(bitmap.width, bitmap.height, pixels)
    val hints = mapOf(
      DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
      DecodeHintType.TRY_HARDER to true,
    )
    val reader = MultiFormatReader().apply { setHints(hints) }
    // Capture d'écran (net, contrasté) ou photo (éclairage inégal), QR code clair sur fond sombre : plusieurs essais.
    for (candidate in listOf(source, source.invert())) {
      for (binarizer in listOf(HybridBinarizer(candidate), GlobalHistogramBinarizer(candidate))) {
        val result = runCatching { reader.decodeWithState(BinaryBitmap(binarizer)) }.getOrNull()
        reader.reset()
        if (result != null) return result.text
      }
    }
    return null
  }

  /** Image réduite à ~2000 px de côté au plus : assez pour un QR code, sans saturer la mémoire. */
  private fun loadBitmap(context: Context, uri: Uri): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 2000) sample *= 2
    val options = BitmapFactory.Options().apply { inSampleSize = sample }
    return context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
  }
}
