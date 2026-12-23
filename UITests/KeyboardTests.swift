import XCTest

// Opens the page in Safari, brings up the keyboard, drags the page with a finger and takes screenshots.
// The page itself reports the sizes to the server (page.log); steps.log has the time of every step.
@MainActor
final class KeyboardTests: XCTestCase {
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    private let out = "/tmp/stand"
    private var scenario = ""
    private var step = 0

    // MARK: Steps

    private func note(_ text: String) {
        let line = "\(Date().timeIntervalSince1970) \(scenario) \(text)\n"
        print("STAND \(line)", terminator: "")
        let url = URL(fileURLWithPath: "\(out)/steps.log")
        if let handle = try? FileHandle(forWritingTo: url) {
            handle.seekToEndOfFile()
            handle.write(Data(line.utf8))
            try? handle.close()
        } else {
            try? line.write(to: url, atomically: true, encoding: .utf8)
        }
    }

    private func shot(_ name: String) {
        step += 1
        let file = "\(scenario)-\(step < 10 ? "0" : "")\(step)-\(name)"
        note("shot \(file)")
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(out)/\(file).png"))
    }

    private func pause(_ seconds: Double) {
        RunLoop.current.run(until: Date().addingTimeInterval(seconds))
    }

    private func start(_ name: String, _ query: String) {
        scenario = name
        step = 0
        safari.open(URL(string: "http://localhost:8080/?\(query)&t=\(Int(Date().timeIntervalSince1970))")!)
        if !button("Rename label").waitForExistence(timeout: 60) { note("PAGE NOT READY") }
        pause(1)
    }

    private func button(_ label: String) -> XCUIElement {
        safari.webViews.buttons.matching(NSPredicate(format: "label ==[c] %@", label)).firstMatch
    }

    private func field(_ label: String) -> XCUIElement {
        safari.webViews.textFields
            .matching(NSPredicate(format: "label ==[c] %@ OR placeholderValue ==[c] %@", label, label)).firstMatch
    }

    private func tap(_ element: XCUIElement, _ name: String) {
        guard element.waitForExistence(timeout: 8) else {
            note("NOT FOUND \(name)")
            shot("not-found")
            return
        }
        note("tap \(name) at \(element.frame)")
        element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    }

    private func waitForKeyboard() {
        let keyboard = safari.keyboards.firstMatch
        note(keyboard.waitForExistence(timeout: 6) ? "keyboard \(keyboard.frame)" : "NO KEYBOARD")
        pause(1.2)
    }

    // A slow drag that stops before the finger is lifted, so the page is not thrown further.
    private func drag(x: Double = 195, from: Double, to: Double) {
        let origin = safari.coordinate(withNormalizedOffset: .zero)
        note("drag \(from) -> \(to)")
        origin.withOffset(CGVector(dx: x, dy: from))
            .press(forDuration: 0.05, thenDragTo: origin.withOffset(CGVector(dx: x, dy: to)),
                   withVelocity: .default, thenHoldForDuration: 0.2)
        pause(0.8)
    }

    private func hideKeyboard() {
        let done = safari.buttons.matching(NSPredicate(format: "label ==[c] 'done' OR label ==[c] 'selected' OR label ==[c] 'checkmark'")).firstMatch
        if done.waitForExistence(timeout: 2) { tap(done, "done") } else { note("NO DONE BUTTON") }
        pause(1.2)
    }

    // MARK: Scenarios

    // The window from the ticket: the keyboard comes up by itself, then the page is dragged both ways.
    private func labelWindow(_ name: String, _ query: String, open: () -> Void) {
        start(name, query)
        open()
        waitForKeyboard()
        shot("keyboard")
        drag(from: 330, to: 80)
        shot("dragged-up")
        drag(from: 360, to: 100)
        shot("dragged-up-again")
        drag(from: 150, to: 380)
        shot("dragged-down")
        hideKeyboard()
        shot("keyboard-hidden")
        tap(safari.webViews.textFields.firstMatch, "the field")
        waitForKeyboard()
        shot("field-tapped")
        drag(from: 360, to: 100)
        shot("field-tapped-dragged-up")
        tap(button("Cancel"), "Cancel")
        pause(1.5)
        shot("closed")
    }

    private func form(_ name: String, _ query: String) {
        start(name, query)
        tap(button("Open form"), "Open form")
        pause(0.8)
        tap(field("Field 8"), "Field 8")
        waitForKeyboard()
        shot("low-field")
        tap(field("Field 7"), "Field 7")
        pause(1)
        shot("field-above")
        drag(from: 340, to: 130)
        drag(from: 340, to: 130)
        drag(from: 340, to: 130)
        shot("scrolled-to-the-end")
        drag(from: 340, to: 130)
        shot("dragged-at-the-end")
        hideKeyboard()
        shot("keyboard-hidden")
    }

    // MARK: Tests, one per part of the run

    private func openRename() { tap(button("Rename label"), "Rename label") }

    private func openMenu() {
        tap(button("menu"), "menu")
        pause(0.8)
    }

    func testRenameBefore() {
        continueAfterFailure = true
        labelWindow("before-rename", "fix=0", open: openRename)
    }

    func testRenameAfter() {
        continueAfterFailure = true
        labelWindow("after-rename", "fix=1", open: openRename)
    }

    func testCreateBefore() {
        continueAfterFailure = true
        labelWindow("before-create", "fix=0") { openMenu(); tap(button("Create label"), "Create label") }
    }

    func testCreateAfter() {
        continueAfterFailure = true
        labelWindow("after-create", "fix=1") { openMenu(); tap(button("Create label"), "Create label") }
    }

    func testFormBefore() {
        continueAfterFailure = true
        form("before-form", "fix=0")
    }

    func testFormAfter() {
        continueAfterFailure = true
        form("after-form", "fix=1")
    }

    func testFormWithoutFocus() {
        continueAfterFailure = true
        form("nofocus-form", "fix=1&focus=0")
    }

    func testDrawer() {
        continueAfterFailure = true
        start("after-drawer", "fix=1")
        openMenu()
        tap(field("Search labels"), "Search labels")
        waitForKeyboard()
        shot("keyboard")
        for _ in 1...4 { drag(x: 120, from: 380, to: 150) }
        shot("scrolled")
        drag(x: 350, from: 380, to: 150)
        shot("dragged-beside")
    }

    func testTall() {
        continueAfterFailure = true
        start("after-tall", "fix=1")
        tap(button("Open tall"), "Open tall")
        pause(0.8)
        tap(field("Tall 5"), "Tall 5")
        waitForKeyboard()
        shot("keyboard")
        drag(from: 300, to: 120)
        shot("scrolled")
    }

    func testFull() {
        continueAfterFailure = true
        start("after-full", "fix=1")
        tap(button("Open full"), "Open full")
        pause(0.8)
        tap(field("Search contacts"), "Search contacts")
        waitForKeyboard()
        shot("keyboard")
        drag(from: 380, to: 150)
        shot("scrolled")
    }
}
