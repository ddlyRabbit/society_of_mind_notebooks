import XCTest
import UIKit

// Actual simulator device rotation drives UIKit. The test-only app hook
// validates native safe-frame, exact HTML bounds and actual light/dark CSS.
final class NotebooksLayoutUITests: XCTestCase {
    override func setUpWithError() throws { continueAfterFailure = false }
    func testBothOrientationsAndAppearances() throws {
        let app = XCUIApplication()
        let variants:[(String,UIDeviceOrientation,Bool)] = [
            ("portrait-light",.portrait,false),("portrait-dark",.portrait,false),
            ("landscape-dark",.landscapeLeft,true),("landscape-light",.landscapeLeft,true)
        ]
        defer { if app.state != .notRunning { app.terminate() }; XCUIDevice.shared.orientation = .portrait }
        for (name,orientation,landscape) in variants {
            if app.state != .notRunning { app.terminate() }
            XCUIDevice.shared.orientation = orientation
            app.launchArguments = ["--notebooks-ci-smoke","--notebooks-ci-layout-only","--notebooks-ci-layout-variant",name]
            app.launch()
            XCUIDevice.shared.orientation = orientation
            let marker=app.staticTexts["NotebooksCILayoutResult"]
            XCTAssertTrue(marker.waitForExistence(timeout:45),"No native layout result for "+name)
            XCTAssertEqual(marker.label,"PASS "+name)
            let frame=app.frame
            XCTAssertEqual(frame.width>frame.height,landscape,"Simulator application did not actually rotate: "+name+" "+String(describing:frame))
            let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            attachment.name = "Notebooks "+name
            attachment.lifetime = .keepAlways
            add(attachment)
        }
    }
    func testActualSyntheticNativeShareAndSavePickers() throws {
        let app=XCUIApplication()
        defer{if app.state != .notRunning{app.terminate()};XCUIDevice.shared.orientation = .portrait}
        for mode in ["share","save"]{
            if app.state != .notRunning {app.terminate()}
            XCUIDevice.shared.orientation = .portrait
            app.launchArguments=["--notebooks-ci-smoke","--notebooks-ci-export-only",mode]
            app.launch()
            let marker=app.staticTexts["NotebooksCILayoutResult"]
            XCTAssertTrue(marker.waitForExistence(timeout:45),"Native export fixture did not finish: "+mode)
            XCTAssertEqual(marker.label,"PASS native export "+mode)
            let attachment=XCTAttachment(screenshot:XCUIScreen.main.screenshot())
            attachment.name="Native synthetic "+mode+" picker dismissed"
            attachment.lifetime = .keepAlways;add(attachment)
        }
    }

}
