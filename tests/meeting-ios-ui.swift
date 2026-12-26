import XCTest
import UIKit

// Include only in the temporary Simulator UI test target, after the strict
// PRODUCT_NAME/target product reference fix. Pre-grant simulated microphone
// permission with simctl on the disposable runner. No device-user recordings.
final class MeetingNativeUITests: XCTestCase {
    override func setUpWithError() throws {continueAfterFailure=false}
    func testActualNativeLocalSpeechRuntime() throws {
        let app=XCUIApplication();app.launchArguments=["--som-meeting-native-test"];app.launch();defer{if app.state != .notRunning{app.terminate()}}
        let marker=app.staticTexts["MeetingNativeCIResult"];XCTAssertTrue(marker.waitForExistence(timeout:40));let button=app.buttons["MeetingNativeCI-speech"];XCTAssertTrue(button.exists);button.tap()
        let result=NSPredicate(format:"label BEGINSWITH %@", "PASS speech");let wait=expectation(for:result,evaluatedWith:marker);waitForExpectations(timeout:1000);XCTAssertTrue(marker.label.hasPrefix("PASS speech"),marker.label)
    }
    func testActualNativeLocalQwenRuntime() throws {
        let app=XCUIApplication();app.launchArguments=["--som-meeting-native-test"];app.launch();defer{if app.state != .notRunning{app.terminate()}}
        let marker=app.staticTexts["MeetingNativeCIResult"];XCTAssertTrue(marker.waitForExistence(timeout:40));let button=app.buttons["MeetingNativeCI-qwen"];XCTAssertTrue(button.exists);button.tap()
        let result=NSPredicate(format:"label BEGINSWITH %@", "PASS qwen");let wait=expectation(for:result,evaluatedWith:marker);waitForExpectations(timeout:1800);XCTAssertTrue(marker.label.hasPrefix("PASS qwen"),marker.label)
    }
    func testExplicitNativeMeetingRecordingWhileAppBackgrounded() throws {
        let app=XCUIApplication()
        app.launchArguments=["--som-meeting-native-test"]
        app.launch()
        defer { if app.state != .notRunning {app.terminate()} }
        let marker=app.staticTexts["MeetingNativeCIResult"]
        XCTAssertTrue(marker.waitForExistence(timeout:40),"Native meeting bridge test controls unavailable")
        func stage(_ name:String,timeout:TimeInterval=40){
            let button=app.buttons["MeetingNativeCI-"+name]
            XCTAssertTrue(button.exists,"Missing actual native test action "+name)
            button.tap()
            let result=NSPredicate(format:"label BEGINSWITH %@", "PASS "+name)
            let wait=expectation(for:result,evaluatedWith:marker)
            waitForExpectations(timeout:timeout)
            XCTAssertTrue(marker.label.hasPrefix("PASS "+name),marker.label)
        }
        stage("start")
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval:18)
        app.activate()
        stage("background")
        stage("pause")
        Thread.sleep(forTimeInterval:1)
        stage("resume")
        Thread.sleep(forTimeInterval:3)
        stage("stop")
        stage("purge")
        let attachment=XCTAttachment(screenshot:XCUIScreen.main.screenshot())
        attachment.name="Actual native meeting consent/background/pause/resume/purge"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
