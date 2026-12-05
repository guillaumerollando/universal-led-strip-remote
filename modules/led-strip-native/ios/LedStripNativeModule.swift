import ExpoModulesCore
import Network

/// Côté iOS du module : seulement la requête TCP courte (Magic Home, Yeelight).
/// L'infrarouge, les widgets et la configuration Wi-Fi des lumières neuves sont propres à Android :
/// l'appli les cache quand le module ne les propose pas.
public class LedStripNativeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LedStripNative")

    Function("hasIrEmitter") { () -> Bool in
      false
    }

    // Android a besoin d'un verrou pour recevoir le multicast ; iOS non.
    Function("acquireMulticastLock") {}
    Function("releaseMulticastLock") {}

    Function("setWidgetRooms") { (_: String, _: String) in }

    Function("moveToBack") { () -> Bool in
      false
    }

    /// Requête TCP courte : `replyBytes` 0 = ne rien lire, -1 = jusqu'au saut de ligne, n = n octets.
    /// Comme sur Android : échec si la connexion n'aboutit pas à temps, sinon on renvoie ce qui est arrivé.
    AsyncFunction("tcpRequest") { (host: String, port: Int, payload: [Int], replyBytes: Int, timeoutMs: Int, promise: Promise) in
      TcpRequest(host: host, port: port, payload: payload, replyBytes: replyBytes, timeoutMs: timeoutMs, promise: promise).start()
    }
  }
}

private final class TcpRequest {
  private let connection: NWConnection
  private let queue = DispatchQueue(label: "ledstrip.tcp")
  private let payload: Data
  private let replyBytes: Int
  private let timeoutMs: Int
  private let promise: Promise
  private var received = Data()
  private var connected = false
  private var finished = false

  init(host: String, port: Int, payload: [Int], replyBytes: Int, timeoutMs: Int, promise: Promise) {
    let nwPort = NWEndpoint.Port(rawValue: UInt16(clamping: port)) ?? NWEndpoint.Port(integerLiteral: 80)
    connection = NWConnection(host: NWEndpoint.Host(host), port: nwPort, using: .tcp)
    self.payload = Data(payload.map { UInt8(truncatingIfNeeded: $0) })
    self.replyBytes = replyBytes
    self.timeoutMs = timeoutMs
    self.promise = promise
  }

  func start() {
    connection.stateUpdateHandler = { state in
      switch state {
      case .ready:
        self.connected = true
        self.send()
      case .failed(let error):
        self.fail(error.localizedDescription)
      case .waiting(let error):
        self.fail(error.localizedDescription)
      default:
        break
      }
    }
    queue.asyncAfter(deadline: .now() + .milliseconds(max(timeoutMs, 1))) {
      if self.connected {
        self.succeed()
      } else {
        self.fail("timeout")
      }
    }
    connection.start(queue: queue)
  }

  private func send() {
    connection.send(content: payload, completion: .contentProcessed { error in
      if let error = error {
        self.fail(error.localizedDescription)
      } else if self.replyBytes == 0 {
        self.succeed()
      } else {
        self.receive()
      }
    })
  }

  private func receive() {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 256) { data, _, isComplete, error in
      if self.finished { return }
      if let data = data, !data.isEmpty {
        self.received.append(data)
        if self.replyBytes < 0 && data.contains(0x0A) {
          self.succeed()
          return
        }
        if self.replyBytes > 0 && self.received.count >= self.replyBytes {
          self.succeed()
          return
        }
      }
      if isComplete || error != nil {
        self.succeed()
      } else {
        self.receive()
      }
    }
  }

  private func succeed() {
    if finished { return }
    finished = true
    connection.stateUpdateHandler = nil
    connection.cancel()
    promise.resolve(received.map { Int($0) })
  }

  private func fail(_ message: String) {
    if finished { return }
    finished = true
    connection.stateUpdateHandler = nil
    connection.cancel()
    promise.reject("ERR_TCP", message)
  }
}
