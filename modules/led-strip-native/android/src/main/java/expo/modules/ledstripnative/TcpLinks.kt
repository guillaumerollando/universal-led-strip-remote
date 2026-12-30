package expo.modules.ledstripnative

import expo.modules.kotlin.Promise
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicInteger

/**
 * Connexions TCP maintenues, une tâche chacune : les fonctions du module passent toutes par une seule file, qu'une
 * lecture qui attend bloquerait pour toute l'appli.
 */
internal class TcpLinks {
  private class Link(val socket: Socket, val worker: ExecutorService)

  private val links = ConcurrentHashMap<Int, Link>()
  private val nextId = AtomicInteger(1)

  /** Se connecte et donne le numéro de la connexion. */
  fun open(host: String, port: Int, timeoutMs: Int, promise: Promise) {
    val link = Link(Socket(), Executors.newSingleThreadExecutor())
    val id = nextId.getAndIncrement()
    links[id] = link
    link.worker.execute {
      try {
        link.socket.connect(InetSocketAddress(host, port), timeoutMs)
        link.socket.tcpNoDelay = true
        promise.resolve(id)
      } catch (e: Exception) {
        close(id)
        promise.reject("ERR_TCP", e.message, e)
      }
    }
  }

  fun send(id: Int, payload: List<Int>, promise: Promise) = on(id, promise) { link ->
    val out = link.socket.getOutputStream()
    out.write(ByteArray(payload.size) { payload[it].toByte() })
    out.flush()
    promise.resolve(null)
  }

  /** Ce qui arrive en premier, au plus tard dans `timeoutMs` (rien : liste vide) ; échec si l'appareil a coupé. */
  fun read(id: Int, timeoutMs: Int, promise: Promise) = on(id, promise) { link ->
    link.socket.soTimeout = maxOf(timeoutMs, 1)
    val buf = ByteArray(2048)
    val n = try {
      link.socket.getInputStream().read(buf)
    } catch (_: SocketTimeoutException) {
      0
    }
    if (n < 0) promise.reject("ERR_TCP", "closed", null) else promise.resolve(List(n) { buf[it].toInt() and 0xff })
  }

  fun close(id: Int) {
    val link = links.remove(id) ?: return
    link.worker.shutdown()
    // Fermer hors du fil principal ; débloque aussi une lecture en cours.
    Thread { runCatching { link.socket.close() } }.start()
  }

  fun closeAll() = links.keys.toList().forEach { close(it) }

  private fun on(id: Int, promise: Promise, job: (Link) -> Unit) {
    val link = links[id] ?: return promise.reject("ERR_TCP", "closed", null)
    try {
      link.worker.execute {
        try {
          job(link)
        } catch (e: Exception) {
          promise.reject("ERR_TCP", e.message, e)
        }
      }
    } catch (e: RejectedExecutionException) {
      promise.reject("ERR_TCP", "closed", e)
    }
  }
}
