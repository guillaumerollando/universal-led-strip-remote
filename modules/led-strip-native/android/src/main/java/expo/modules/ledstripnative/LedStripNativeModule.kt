package expo.modules.ledstripnative

import android.content.Context
import android.hardware.ConsumerIrManager
import android.net.wifi.WifiManager
import java.io.ByteArrayOutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import android.content.Intent
import android.provider.MediaStore
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

internal class NoIrEmitterException :
  CodedException("Ce téléphone n'a pas d'émetteur infrarouge")

/**
 * Accès natif dont l'appli a besoin et qu'Expo ne fournit pas :
 * l'émetteur infrarouge (ConsumerIrManager) et le verrou multicast Wi-Fi,
 * sans lequel Android jette les paquets de découverte (Govee, mDNS).
 */
class LedStripNativeModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val irManager: ConsumerIrManager?
    get() = context.getSystemService(Context.CONSUMER_IR_SERVICE) as? ConsumerIrManager

  private var multicastLock: WifiManager.MulticastLock? = null

  /** Choix d'une image de QR code en cours (réponse attendue dans OnActivityResult). */
  private var qrImagePromise: Promise? = null

  /** Lecture à la caméra en cours, quand la variante passe par OnActivityResult (libre : ZXing). */
  private var qrCameraPromise: Promise? = null

  /** Secousse du téléphone → événement « onShake » (écouté seulement quand l'appli s'y abonne). */
  private var shakeDetector: ShakeDetector? = null

  private val tcpLinks = TcpLinks()

  private var wifiSetupInstance: WifiSetup? = null
  private val wifiSetup: WifiSetup
    get() = wifiSetupInstance ?: WifiSetup(context).also { wifiSetupInstance = it }

  override fun definition() = ModuleDefinition {
    Name("LedStripNative")

    Events("onShake")

    OnStartObserving("onShake") {
      shakeDetector = shakeDetector ?: ShakeDetector(context) { sendEvent("onShake", emptyMap<String, Any>()) }
      shakeDetector?.start()
    }

    OnStopObserving("onShake") {
      shakeDetector?.stop()
    }

    Function("hasIrEmitter") {
      irManager?.hasIrEmitter() == true
    }

    /** Plages de fréquences porteuses supportées, en Hz : [[min, max], ...]. */
    Function("getIrCarrierFrequencies") {
      irManager?.carrierFrequencies?.map { listOf(it.minFrequency, it.maxFrequency) } ?: emptyList<List<Int>>()
    }

    /** Émet un motif marche/arrêt en microsecondes sur une porteuse donnée. */
    AsyncFunction("transmitIr") { frequency: Int, pattern: List<Int> ->
      val ir = irManager
      if (ir == null || !ir.hasIrEmitter()) throw NoIrEmitterException()
      ir.transmit(frequency, pattern.toIntArray())
    }

    /**
     * Émet plusieurs trames, une par appel à transmit(), au rythme de `periodMs` entre le début de deux trames.
     * Indispensable sur les Xiaomi récents : le pilote ir-spi refuse en silence tout appel de plus d'environ 108 ms
     * (tampon de 4096 périodes de porteuse) ; une rafale doit donc être découpée en appels successifs.
     */
    AsyncFunction("transmitSequence") { frequency: Int, frames: List<List<Int>>, periodMs: Int ->
      val ir = irManager
      if (ir == null || !ir.hasIrEmitter()) throw NoIrEmitterException()
      // Durée de chaque appel, en µs : le pilote attend la fin réelle de l'émission, donc une trame de ~68 ms
      // émise prend ~68 ms ; un appel refusé en silence revient presque tout de suite (diagnostic).
      val durations = mutableListOf<Long>()
      for (frame in frames) {
        val start = System.nanoTime()
        ir.transmit(frequency, frame.toIntArray())
        val elapsedUs = (System.nanoTime() - start) / 1_000
        durations.add(elapsedUs)
        val elapsedMs = elapsedUs / 1_000
        if (elapsedMs < periodMs) Thread.sleep(periodMs - elapsedMs)
      }
      durations
    }

    /**
     * Requête TCP courte (Magic Home 5577, Yeelight 55443) : se connecte, envoie `payload`, puis lit la réponse
     * jusqu'à `replyBytes` octets (0 = ne rien lire, -1 = jusqu'au premier saut de ligne) ou `timeoutMs`.
     * Renvoie les octets lus (peut-être aucun si l'appareil ne répond pas).
     */
    AsyncFunction("tcpRequest") { host: String, port: Int, payload: List<Int>, replyBytes: Int, timeoutMs: Int ->
      Socket().use { socket ->
        socket.connect(InetSocketAddress(host, port), timeoutMs)
        socket.soTimeout = timeoutMs
        val out = socket.getOutputStream()
        out.write(ByteArray(payload.size) { payload[it].toByte() })
        out.flush()
        val received = ByteArrayOutputStream()
        if (replyBytes != 0) {
          val input = socket.getInputStream()
          val buf = ByteArray(256)
          try {
            while (replyBytes < 0 || received.size() < replyBytes) {
              val n = input.read(buf)
              if (n <= 0) break
              received.write(buf, 0, n)
              if (replyBytes < 0 && buf.take(n).contains('\n'.code.toByte())) break
            }
          } catch (_: SocketTimeoutException) {
            // L'appareil a répondu moins que prévu : on renvoie ce qu'on a.
          }
        }
        received.toByteArray().map { it.toInt() and 0xff }
      }
    }

    // Connexion TCP maintenue (`TcpLinks.kt`) : dialogue en plusieurs échanges avec les lumières Tuya.
    AsyncFunction("tcpOpen") { host: String, port: Int, timeoutMs: Int, promise: Promise -> tcpLinks.open(host, port, timeoutMs, promise) }
    AsyncFunction("tcpSend") { id: Int, payload: List<Int>, promise: Promise -> tcpLinks.send(id, payload, promise) }
    AsyncFunction("tcpRead") { id: Int, timeoutMs: Int, promise: Promise -> tcpLinks.read(id, timeoutMs, promise) }
    Function("tcpClose") { id: Int -> tcpLinks.close(id) }

    /** Pousse les pièces (JSON : [{name, on, link, label}]) et le texte « aucune pièce » au widget, puis le redessine. */
    Function("setWidgetRooms") { rooms: String, empty: String ->
      context.getSharedPreferences(LedStripWidget.PREFS, Context.MODE_PRIVATE).edit()
        .putString("rooms", rooms).putString("empty", empty).apply()
      LedStripWidget.refresh(context)
    }

    /** Pousse les pièces et leurs ambiances (JSON) aux widgets « Pièce » et « Ambiance », puis les redessine. */
    Function("setWidgetPlaces") { places: String, empty: String ->
      PlaceWidgets.prefs(context).edit().putString("places", places).putString("empty", empty).apply()
      PlaceWidgets.refreshAll(context)
    }

    /** Propose de poser un widget « Pièce » ou « Ambiance » sur l'écran d'accueil (false si le lanceur ne sait pas). */
    Function("pinWidget") { kind: String, roomId: String, sceneId: String ->
      PlaceWidgets.pin(context, kind, roomId, sceneId)
    }

    /** Horaires : prochain réveil du téléphone (ms, 0 = aucun) et texte de la notification le temps de l'envoi. */
    Function("setTimersAlarm") { at: Double, label: String -> Timers.plan(context, at.toLong(), label) }

    Function("canUseExactAlarm") { Timers.canBeExact(context) }

    Function("askExactAlarm") { Timers.askExact(context) }

    /** Téléphones Xiaomi, Redmi, Poco : réglage « démarrage automatique ». */
    Function("hasAutostartSetting") { Timers.hasAutostart() }

    Function("openAutostart") { Timers.openAutostart(context) }

    /** Remet l'appli en arrière-plan (après une action lancée depuis le widget). */
    Function("moveToBack") {
      appContext.currentActivity?.moveTaskToBack(true) ?: false
    }

    Function("acquireMulticastLock") {
      if (multicastLock == null) {
        val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        multicastLock = wifi.createMulticastLock("ledstrip-discovery").apply { setReferenceCounted(false) }
      }
      multicastLock?.acquire()
    }

    Function("releaseMulticastLock") {
      multicastLock?.takeIf { it.isHeld }?.release()
    }

    /** Position approximative [latitude, longitude], pour le soleil des horaires ; null si introuvable. */
    AsyncFunction("approxPlace") { promise: Promise -> Place.find(context) { promise.resolve(it) } }

    // ── Configurer une lumière Wi-Fi neuve (WifiSetup.kt) ──

    /** Réseaux Wi-Fi autour : [{ssid, frequency, level, secure}]. */
    AsyncFunction("wifiScan") { wifiSetup.scan() }

    Function("wifiCurrentSsid") { wifiSetup.currentSsid() }

    /** [Wi-Fi allumé, localisation allumée, connexion possible depuis l'appli]. */
    Function("wifiSetupState") { listOf(wifiSetup.isWifiOn(), wifiSetup.isLocationOn(), wifiSetup.canConnectFromApp()) }

    /** Se connecte au réseau de la lumière (Android demande l'accord) ; true une fois connecté. */
    AsyncFunction("wifiConnectAp") { ssid: String, password: String?, timeoutMs: Int, promise: Promise ->
      wifiSetup.connect(ssid, password, timeoutMs) { ok -> promise.resolve(ok) }
    }

    /** Requête HTTP vers la lumière par son réseau : [statut, corps] (statut -1 : coupée en route). */
    AsyncFunction("apHttp") { method: String, url: String, body: String?, contentType: String?, timeoutMs: Int ->
      wifiSetup.http(method, url, body, contentType, timeoutMs)
    }

    /** Messages UDP vers la lumière par son réseau ; renvoie ses réponses. */
    AsyncFunction("apUdp") { host: String, port: Int, messages: List<String>, waitMs: Int ->
      wifiSetup.udp(host, port, messages, waitMs)
    }

    Function("wifiReleaseAp") { wifiSetup.release() }

    /**
     * Choisit une image (capture d'écran d'un QR code) avec le sélecteur de photos d'Android, sans autorisation, puis
     * y lit le QR code : son texte, "" si l'image n'en contient pas, null si annulé.
     */
    AsyncFunction("readQrFromImage") { promise: Promise ->
      val activity = appContext.currentActivity ?: return@AsyncFunction promise.resolve(null)
      qrImagePromise?.resolve(null)
      qrImagePromise = promise
      val intent = if (android.os.Build.VERSION.SDK_INT >= 33) Intent(MediaStore.ACTION_PICK_IMAGES)
        else Intent(Intent.ACTION_GET_CONTENT).setType("image/*")
      activity.startActivityForResult(intent, QR_IMAGE_REQUEST)
    }

    /** Variante de l'appli : « play » (Google Play) ou « libre » (F-Droid, sans store). */
    Function("flavor") { Flavor.NAME }

    /** Fenêtre officielle d'avis du Play Store (Google décide s'il l'affiche) ; absente de la variante libre. */
    if (Flavor.HAS_REVIEW) {
      AsyncFunction("requestReview") { promise: Promise ->
        val activity = appContext.currentActivity ?: return@AsyncFunction promise.resolve(false)
        Flavor.requestReview(activity, promise)
      }

      // Mise à jour proposée par Google Play (`StoreUpdate.kt`, `services/storeUpdate.ts`) : version Play seulement.
      AsyncFunction("updateInfo") { promise: Promise ->
        val context = appContext.reactContext ?: return@AsyncFunction promise.resolve("none")
        StoreUpdate.info(context) { promise.resolve(it) }
      }
      AsyncFunction("updateStart") { immediate: Boolean, promise: Promise ->
        val activity = appContext.currentActivity ?: return@AsyncFunction promise.resolve("failed")
        activity.runOnUiThread { StoreUpdate.start(activity, immediate) { promise.resolve(it) } }
      }
      AsyncFunction("updateFinish") {
        appContext.reactContext?.let { StoreUpdate.finish(it) }
        Unit
      }
    }

    OnActivityResult { _, payload ->
      when (payload.requestCode) {
        QR_CAMERA_REQUEST -> {
          val promise = qrCameraPromise ?: return@OnActivityResult
          qrCameraPromise = null
          promise.resolve(Flavor.scanResult(payload.resultCode, payload.data))
        }
        QR_IMAGE_REQUEST -> {
          val promise = qrImagePromise ?: return@OnActivityResult
          qrImagePromise = null
          val uri = payload.data?.data ?: return@OnActivityResult promise.resolve(null)
          Flavor.readQrImage(context, uri, promise)
        }
      }
    }

    /**
     * Lit un QR code à la caméra : le texte brut, ou null si on a annulé. Un QR code de Wi-Fi donne
     * « WIFI:T:WPA;S:nom;P:mot de passe;; ». Play : lecteur de Google, sans autorisation caméra ; libre : ZXing.
     */
    AsyncFunction("scanQrCode") { promise: Promise ->
      val activity = appContext.currentActivity ?: return@AsyncFunction promise.resolve(null)
      qrCameraPromise?.resolve(null)
      qrCameraPromise = null
      if (Flavor.scanQr(activity, QR_CAMERA_REQUEST, promise)) qrCameraPromise = promise
    }

    OnDestroy {
      tcpLinks.closeAll()
      shakeDetector?.stop()
      wifiSetupInstance?.release()
      multicastLock?.takeIf { it.isHeld }?.release()
    }
  }
}

private const val QR_IMAGE_REQUEST = 0x51C0
private const val QR_CAMERA_REQUEST = 0x51C1
