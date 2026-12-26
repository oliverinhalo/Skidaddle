import XCTest

private let folder = ProcessInfo.processInfo.environment["LOOK"] ?? NSTemporaryDirectory()

/// The Mac that runs the simulator reads this, and gives it to simctl. See look.yml.
@discardableResult
private func ask(_ words: String) -> String {
    let file = "\(folder)/\(Int(Date().timeIntervalSince1970 * 1000)).ask"
    try? words.write(toFile: file, atomically: true, encoding: .utf8)
    return file
}

/// Goes through the game on the lock screen and in the Dynamic Island, and takes a picture of each.
@MainActor
final class Look: XCTestCase {
    private var phone: XCUIDevice { XCUIDevice.shared }
    private var home: XCUIApplication { XCUIApplication(bundleIdentifier: "com.apple.springboard") }

    func testLook() {
        continueAfterFailure = true

        simctl("ui booted appearance light")
        for scene in ["runner", "danger", "paused", "long"] { look(scene, "light-\(scene)") }
        simctl("ui booted appearance dark")
        for scene in ["hunter"] { look(scene, "dark-\(scene)") }
        for size in ["extra-extra-large", "accessibility-extra-extra-extra-large"] {
            simctl("ui booted content_size \(size)")
            rest(10)
            for scene in ["danger", "long", "paused"] { look(scene, "\(size)-\(scene)") }
        }
        simctl("ui booted content_size large")
        rest(10)

        // Two apps at once is the only time the island shrinks to a single mark.
        show("hunter")
        show("runner", in: "app.skiddadle.two")
        phone.press(.home)
        rest(3)
        picture("two-apps")
        show("over", in: "app.skiddadle.two")

        show("over")
        phone.press(.home)
        rest(3)
        picture("over-small")
        lock()
        picture("over-lock")
        unlock()

        // Closed without a word, and the clock runs out.
        show("last")
        phone.press(.home)
        rest(2)
        XCUIApplication(bundleIdentifier: "app.skiddadle").terminate()
        rest(260)
        island("late")
        lock()
        picture("late-lock")
    }

    private func look(_ scene: String, _ name: String) {
        show(scene)
        phone.press(.home)
        rest(3)
        island(name)
        lock()
        picture("\(name)-lock")
        for word in ["Always Allow", "Allow"] where home.buttons[word].exists {
            home.buttons[word].tap()
            rest(2)
            picture("\(name)-lock-allowed")
        }
        try? home.debugDescription.write(toFile: "\(folder)/\(name)-lock.txt", atomically: true, encoding: .utf8)
        unlock()
    }

    private func show(_ scene: String, in id: String = "app.skiddadle") {
        // The test's own way to open an app gives up for good when the Mac is slow.
        simctl("launch booted \(id)")
        let app = XCUIApplication(bundleIdentifier: id)
        let button = app.webViews.buttons[scene]
        guard app.wait(for: .runningForeground, timeout: 90), button.waitForExistence(timeout: 30) else { return XCTFail("There is no button for \(scene)") }
        button.tap()
        let done = scene + " shown"
        if !app.staticTexts[done].waitForExistence(timeout: 10) { XCTFail("\(scene) was not shown") }
        rest(1)
    }

    /// Small, and then held open. The picture is taken while the finger is still down.
    private func island(_ name: String) {
        picture("\(name)-small")
        let path = "\(folder)/\(name)-open.png"
        DispatchQueue.global().asyncAfter(deadline: .now() + 2) { ask("io booted screenshot \(path)") }
        home.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: home.frame.width / 2, dy: 32)).press(forDuration: 10)
        phone.press(.home)
        rest(2)
    }

    /// Off, and then on again.
    private func lock() {
        press("pressLockButton")
        rest(2)
        if !FileManager.default.fileExists(atPath: "\(folder)/asleep.png") { picture("asleep") }
        press("pressLockButton")
        rest(3)
    }

    private func press(_ name: String) {
        let button = Selector(name)
        guard phone.responds(to: button) else { return XCTFail("This phone has no lock button") }
        phone.perform(button)
    }

    private func unlock() {
        phone.press(.home)
        rest(1.5)
        phone.press(.home)
        rest(1.5)
    }

    private func picture(_ name: String) {
        simctl("io booted screenshot \(folder)/\(name).png")
    }

    private func simctl(_ words: String) {
        let file = ask(words)
        let limit = Date().addingTimeInterval(90)
        while FileManager.default.fileExists(atPath: file), Date() < limit { rest(0.1) }
    }

    private func rest(_ seconds: TimeInterval) {
        Thread.sleep(forTimeInterval: seconds)
    }
}
