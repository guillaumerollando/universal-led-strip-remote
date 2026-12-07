package expo.modules.ledstripnative

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import com.google.android.play.core.review.ReviewManagerFactory
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import com.google.mlkit.vision.common.InputImage
import expo.modules.kotlin.Promise

/**
 * Variante « play » (Google Play) : lecteur de QR code et lecture d'image par Play services / ML Kit, fenêtre d'avis
 * du Play Store. La variante « libre » (F-Droid) a le même objet dans src/libre/java, sans rien de Google.
 */
internal object Flavor {
  const val NAME = "play"
  const val HAS_REVIEW = true

  /**
   * Lit un QR code avec le lecteur de Google (sans autorisation caméra) : le texte brut, ou null si annulé.
   * Renvoie false : la réponse ne passe pas par OnActivityResult.
   */
  fun scanQr(activity: Activity, requestCode: Int, promise: Promise): Boolean {
    val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
    GmsBarcodeScanning.getClient(activity, options).startScan()
      .addOnSuccessListener { promise.resolve(it.rawValue) }
      .addOnCanceledListener { promise.resolve(null) }
      .addOnFailureListener { promise.reject("QR_SCAN", it.message ?: "scan", it) }
    return false
  }

  /** Jamais appelé ici (scanQr ne passe pas par OnActivityResult). */
  fun scanResult(resultCode: Int, data: Intent?): String? = null

  /** Lit le QR code d'une image choisie : son texte, "" si elle n'en contient pas. */
  fun readQrImage(context: Context, uri: Uri, promise: Promise) {
    val image = runCatching { InputImage.fromFilePath(context, uri) }.getOrNull() ?: return promise.resolve("")
    val options = BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
    BarcodeScanning.getClient(options).process(image)
      .addOnSuccessListener { codes -> promise.resolve(codes.firstOrNull()?.rawValue ?: "") }
      .addOnFailureListener { promise.resolve("") }
  }

  /** Fenêtre officielle d'avis du Play Store (Google décide s'il l'affiche) ; true une fois le parcours fini. */
  fun requestReview(activity: Activity, promise: Promise) {
    val manager = ReviewManagerFactory.create(activity)
    manager.requestReviewFlow().addOnCompleteListener { request ->
      if (!request.isSuccessful) return@addOnCompleteListener promise.resolve(false)
      manager.launchReviewFlow(activity, request.result).addOnCompleteListener { promise.resolve(true) }
    }
  }
}
