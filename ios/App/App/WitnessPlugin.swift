import Capacitor
import CoreBluetooth
import UIKit

/// Bluetooth, for knowing who was next to whom when someone is caught. A hunter's phone sends out one number and
/// nothing else, and a runner's phone listens for it. Phones never connect. The website decides who does what,
/// and when. See witness.ts.
@objc(WitnessPlugin)
public class WitnessPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WitnessPlugin"
    public let jsName = "Witness"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "state", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "allow", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "be", returnType: CAPPluginReturnPromise)
    ]

    private static let tellEvery: TimeInterval = 1
    private static let retry: TimeInterval = 15

    /// Making either of these is what brings up the system's question, so not before the person has said yes.
    private var ears: CBCentralManager?
    private var voice: CBPeripheralManager?

    /// What the website asked for.
    private var beacon: CBUUID?
    private var listen: [CBUUID] = []
    private var hard = false

    private var sending: CBUUID?
    private var sendFailed = false
    private var listenAgain: Timer?
    /// Calls that wait until the phone knows whether Bluetooth is on, or until the person has answered.
    private var waiting: [CAPPluginCall] = []

    /// The strongest of each since the website was last told.
    private var heard: [String: Int] = [:]
    private var toldAt = Date.distantPast
    private var tellAgain: Timer?

    override public func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(inFront), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    // MARK: what the website can ask

    @objc func state(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if self.allowed == "yes" { self.wake() }
            if self.allowed == "ask" { call.resolve(self.now) } else { self.answer(call) }
        }
    }

    @objc func allow(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if self.allowed != "no" { self.wake() }
            self.answer(call)
        }
    }

    @objc func be(_ call: CAPPluginCall) {
        let number = { (text: String) in UUID(uuidString: text).map { CBUUID(nsuuid: $0) } }
        let beacon = call.getString("beacon").flatMap(number)
        let listen = (call.getArray("listen", String.self) ?? []).compactMap(number)
        let hard = call.getBool("hard") ?? false
        DispatchQueue.main.async {
            self.beacon = beacon
            self.listen = listen
            self.hard = hard
            if listen.isEmpty { self.heard = [:] }
            self.work()
            call.resolve()
        }
    }

    /// "yes" and "no" as the person answered, and "ask" if they never were.
    private var allowed: String {
        switch CBManager.authorization {
        case .allowedAlways: return "yes"
        case .notDetermined: return "ask"
        default: return "no"
        }
    }

    private var now: [String: Any] {
        let capable = ears?.state != .unsupported
        return ["allowed": allowed, "on": ears?.state == .poweredOn, "sends": capable && !sendFailed, "listens": capable]
    }

    private func wake() {
        // Whether Bluetooth is off is said in the lobby, so the system need not say so too.
        if ears == nil { ears = CBCentralManager(delegate: self, queue: nil, options: [CBCentralManagerOptionShowPowerAlertKey: false]) }
    }

    /// The phone needs a moment to find out whether Bluetooth is on, and the person needs one to answer.
    private var known: Bool {
        switch allowed {
        case "ask": return false
        case "no": return true
        default: return [.poweredOn, .poweredOff, .unsupported].contains(ears?.state)
        }
    }

    private func answer(_ call: CAPPluginCall) {
        waiting.append(call)
        answerAll()
    }

    private func answerAll() {
        guard known else { return }
        let calls = waiting
        waiting = []
        for call in calls { call.resolve(now) }
    }

    private func tellState() {
        notifyListeners("state", data: now)
    }

    /// iPhones stop sending when the app is put away, so begin again. There is a background mode for sending, but
    /// it squeezes the number until others look the same, and the wrong hunter could be believed.
    @objc private func inFront() {
        answerAll()
        guard sending != nil else { return }
        voice?.stopAdvertising()
        sending = nil
        work()
    }

    // MARK: the radio

    /// Brings the radio in line with what was asked for. Harmless to call at any time.
    private func work() {
        guard allowed == "yes" else { return }
        if beacon != nil && voice == nil {
            voice = CBPeripheralManager(delegate: self, queue: nil, options: [CBPeripheralManagerOptionShowPowerAlertKey: false])
        }
        if !listen.isEmpty { wake() }
        send()
        hearOut()
    }

    private func send() {
        guard let voice, voice.state == .poweredOn else {
            sending = nil
            return
        }
        guard sending != beacon else { return }
        voice.stopAdvertising()
        sending = beacon
        if let beacon { voice.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [beacon]]) }
    }

    /// In a pocket, iPhones report each phone only once for every time an app starts listening. So start often.
    private func hearOut() {
        listenAgain?.invalidate()
        listenAgain = nil
        guard let ears, ears.state == .poweredOn else { return }
        if ears.isScanning { ears.stopScan() }
        guard !listen.isEmpty else { return }
        ears.scanForPeripherals(withServices: listen, options: [CBCentralManagerScanOptionAllowDuplicatesKey: true])
        listenAgain = Timer.scheduledTimer(withTimeInterval: hard ? 2 : 5, repeats: false) { [weak self] _ in self?.hearOut() }
    }

    /// At once if it has been quiet, and otherwise once a second.
    private func tellHeard() {
        tellAgain?.invalidate()
        tellAgain = nil
        guard !heard.isEmpty else { return }
        let wait = Self.tellEvery - Date().timeIntervalSince(toldAt)
        if wait > 0 && wait <= Self.tellEvery {
            tellAgain = Timer.scheduledTimer(withTimeInterval: wait, repeats: false) { [weak self] _ in self?.tellHeard() }
            return
        }
        toldAt = Date()
        let list: [[Any]] = heard.map { [$0.key, $0.value] }
        heard = [:]
        notifyListeners("heard", data: ["heard": list])
    }
}

extension WitnessPlugin: CBCentralManagerDelegate {
    public func centralManagerDidUpdateState(_ central: CBCentralManager) {
        work()
        answerAll()
        if known { tellState() }
    }

    public func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData: [String: Any], rssi: NSNumber) {
        // 127 means that the phone does not know how strong it was.
        let strength = rssi.intValue
        guard strength < 20, let numbers = advertisementData[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] else { return }
        for number in numbers where listen.contains(number) {
            heard.merge([number.uuidString.lowercased(): strength], uniquingKeysWith: max)
        }
        tellHeard()
    }
}

extension WitnessPlugin: CBPeripheralManagerDelegate {
    public func peripheralManagerDidUpdateState(_ peripheral: CBPeripheralManager) {
        work()
    }

    public func peripheralManagerDidStartAdvertising(_ peripheral: CBPeripheralManager, error: Error?) {
        let failed = error != nil
        if failed {
            sending = nil
            DispatchQueue.main.asyncAfter(deadline: .now() + Self.retry) { [weak self] in self?.work() }
        }
        guard failed != sendFailed else { return }
        sendFailed = failed
        tellState()
    }
}
