import ExpoModulesCore
import Network

/// Côté iOS du module : seulement le TCP (requête courte : Magic Home, Yeelight ; connexion maintenue : Tuya).
/// L'infrarouge, les widgets et la configuration Wi-Fi des lumières neuves sont propres à Android :
/// l'appli les cache quand le module ne les propose pas.
public class LedStripNativeModule: Module {
  private let tcpLinks = TcpLinks()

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

    // Connexion TCP maintenue : dialogue en plusieurs échanges avec les lumières Tuya.
    AsyncFunction("tcpOpen") { (host: String, port: Int, timeoutMs: Int, promise: Promise) in
      self.tcpLinks.open(host: host, port: port, timeoutMs: timeoutMs, promise: promise)
    }
    AsyncFunction("tcpSend") { (id: Int, payload: [Int], promise: Promise) in
      self.tcpLinks.send(id: id, payload: payload, promise: promise)
    }
    AsyncFunction("tcpRead") { (id: Int, timeoutMs: Int, promise: Promise) in
      self.tcpLinks.read(id: id, timeoutMs: timeoutMs, promise: promise)
    }
    Function("tcpClose") { (id: Int) in
      self.tcpLinks.close(id: id)
    }
  }
}

/// Connexions TCP maintenues, comme `TcpLinks.kt` sur Android. Tout passe par une seule file : pas de verrou.
private final class TcpLinks {
  private final class Link {
    let connection: NWConnection
    var received = Data()
    var closed = false
    var opening: Promise?
    /// Lecture en attente ; le numéro évite qu'un vieux délai termine la lecture suivante.
    var reading: Promise?
    var readNumber = 0

    init(_ connection: NWConnection) {
      self.connection = connection
    }
  }

  private let queue = DispatchQueue(label: "ledstrip.tcp.links")
  private var links: [Int: Link] = [:]
  private var nextId = 1

  func open(host: String, port: Int, timeoutMs: Int, promise: Promise) {
    queue.async {
      let nwPort = NWEndpoint.Port(rawValue: UInt16(clamping: port)) ?? NWEndpoint.Port(integerLiteral: 80)
      let link = Link(NWConnection(host: NWEndpoint.Host(host), port: nwPort, using: .tcp))
      let id = self.nextId
      self.nextId += 1
      self.links[id] = link
      link.opening = promise
      link.connection.stateUpdateHandler = { state in
        switch state {
        case .ready:
          link.opening?.resolve(id)
          link.opening = nil
          self.receive(link)
        case .failed(let error), .waiting(let error):
          self.end(id, error.localizedDescription)
        default:
          break
        }
      }
      self.queue.asyncAfter(deadline: .now() + .milliseconds(max(timeoutMs, 1))) {
        if link.opening != nil { self.end(id, "timeout") }
      }
      link.connection.start(queue: self.queue)
    }
  }

  func send(id: Int, payload: [Int], promise: Promise) {
    queue.async {
      guard let link = self.links[id], !link.closed else {
        promise.reject("ERR_TCP", "closed")
        return
      }
      let data = Data(payload.map { UInt8(truncatingIfNeeded: $0) })
      link.connection.send(content: data, completion: .contentProcessed { error in
        if let error = error {
          promise.reject("ERR_TCP", error.localizedDescription)
        } else {
          promise.resolve(nil)
        }
      })
    }
  }

  func read(id: Int, timeoutMs: Int, promise: Promise) {
    queue.async {
      guard let link = self.links[id] else {
        promise.reject("ERR_TCP", "closed")
        return
      }
      link.readNumber += 1
      let number = link.readNumber
      link.reading = promise
      self.deliver(link)
      self.queue.asyncAfter(deadline: .now() + .milliseconds(max(timeoutMs, 1))) {
        guard link.readNumber == number, let waiting = link.reading else { return }
        link.reading = nil
        waiting.resolve([Int]())
      }
    }
  }

  func close(id: Int) {
    queue.async { self.end(id, "closed") }
  }

  private func receive(_ link: Link) {
    link.connection.receive(minimumIncompleteLength: 1, maximumLength: 2048) { data, _, isComplete, error in
      if let data = data { link.received.append(data) }
      if isComplete || error != nil { link.closed = true }
      self.deliver(link)
      if !link.closed { self.receive(link) }
    }
  }

  /// Donne à la lecture en attente ce qui est arrivé, ou lui dit que l'appareil a coupé.
  private func deliver(_ link: Link) {
    guard let promise = link.reading else { return }
    if !link.received.isEmpty {
      link.reading = nil
      promise.resolve(link.received.map { Int($0) })
      link.received = Data()
    } else if link.closed {
      link.reading = nil
      promise.reject("ERR_TCP", "closed")
    }
  }

  private func end(_ id: Int, _ reason: String) {
    guard let link = links.removeValue(forKey: id) else { return }
    link.closed = true
    link.connection.stateUpdateHandler = nil
    link.connection.cancel()
    link.opening?.reject("ERR_TCP", reason)
    link.opening = nil
    link.reading?.reject("ERR_TCP", reason)
    link.reading = nil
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
