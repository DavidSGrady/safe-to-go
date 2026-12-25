import XCTest

/// Opens the app, then puts the widgets on the simulator's Home Screen the way a
/// person would, and keeps a picture of each step.
final class HomeScreenTests: XCTestCase {
    private func keep(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testAppAndWidgets() throws {
        continueAfterFailure = true
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.webViews.staticTexts.firstMatch.waitForExistence(timeout: 40))
        sleep(8)
        keep("app-1")
        app.swipeUp()
        sleep(2)
        keep("app-2")

        let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        // Poster small, clock small, clock medium: how many swipes along each one is.
        for (page, swipes) in [0, 2, 3].enumerated() {
            XCUIDevice.shared.press(.home)
            sleep(2)
            home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.72)).press(forDuration: 2.5)
            let edit = home.buttons.matching(NSPredicate(format: "label IN {'Edit', 'Rediger'}")).firstMatch
            guard edit.waitForExistence(timeout: 8) else { keep("no-edit"); print(home.debugDescription); return XCTFail("No Edit button") }
            edit.tap()
            let addWidget = home.buttons.matching(NSPredicate(format: "label IN {'Add Widget', 'Tilføj widget'}")).firstMatch
            guard addWidget.waitForExistence(timeout: 8) else { keep("no-add"); print(home.debugDescription); return XCTFail("No Add Widget") }
            addWidget.tap()
            let search = home.searchFields.firstMatch
            guard search.waitForExistence(timeout: 15) else { keep("no-search"); print(home.debugDescription); return XCTFail("No search") }
            search.tap()
            search.typeText("Mand")
            sleep(4)
            keep("gallery-\(page)")
            let row = home.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Mandø' AND NOT (label CONTAINS 'widget')")).allElementsBoundByIndex.last { $0.isHittable }
            guard let row else { print(home.debugDescription); return XCTFail("Widget not in the gallery") }
            row.tap()
            sleep(4)
            for _ in 0..<swipes { home.swipeLeft(); sleep(2) }
            keep("choose-\(page)")
            let place = home.buttons.matching(NSPredicate(format: "label CONTAINS 'Add Widget' OR label CONTAINS 'Tilføj widget'")).allElementsBoundByIndex.last { $0.isHittable }
            guard let place else { print(home.debugDescription); return XCTFail("Can't place the widget") }
            place.tap()
            sleep(3)
            XCUIDevice.shared.press(.home)
            sleep(35)
            keep("home-\(page)")
            // The widget lands on whichever page had room.
            home.swipeLeft()
            sleep(3)
            keep("home-\(page)-next")
        }
    }
}
