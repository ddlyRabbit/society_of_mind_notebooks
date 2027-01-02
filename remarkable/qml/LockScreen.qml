import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Popup {
    id: gate
    objectName: "lockScreen"
    required property real unit
    readonly property string stage: screenLock.stage
    readonly property bool pad: ["unlock", "verify", "new", "confirm"].includes(stage)
    readonly property real side: Math.floor(Math.min(86 * unit, (width - 60 * unit) / 3, height / 8))
    parent: Overlay.overlay
    width: parent.width
    height: parent.height
    z: 10000
    modal: true
    focus: true
    dim: false
    padding: 0
    margins: 0
    closePolicy: Popup.NoAutoClose
    enter: Transition {}
    exit: Transition {}
    visible: screenLock.covered
    background: Rectangle { color: "white" }

    component Key: Button {
        id: key
        implicitWidth: Math.max(gate.side, label.implicitWidth + 30 * gate.unit)
        implicitHeight: gate.side * 0.8
        background: Rectangle {
            color: key.down || key.checked ? "black" : "white"
            border.width: Math.max(1, Math.round(gate.unit))
            radius: 9 * gate.unit
        }
        contentItem: Text {
            id: label
            text: key.text
            color: key.down || key.checked ? "white" : "black"
            font.pixelSize: Math.round(18 * gate.unit)
            font.weight: Font.DemiBold
            horizontalAlignment: Text.AlignHCenter
            verticalAlignment: Text.AlignVCenter
        }
    }
    component Caption: Text {
        width: parent.width
        font.pixelSize: 17 * gate.unit
        horizontalAlignment: Text.AlignHCenter
        wrapMode: Text.Wrap
        color: "black"
    }
    contentItem: Rectangle {
        objectName: "privacyCurtain"
        color: screenLock.blanking ? "black" : "white"
        Column {
            visible: !screenLock.blanking
            anchors.centerIn: parent
            width: Math.min(parent.width - 32 * gate.unit, 480 * gate.unit)
            spacing: 15 * gate.unit
            Glyph {
                anchors.horizontalCenter: parent.horizontalCenter
                width: 38 * gate.unit
                height: width
                ink: "black"
                symbol: "lock"
            }
            Caption {
                font.pixelSize: 28 * gate.unit
                font.bold: true
                text: ({unlock: "Unlock Notebooks", verify: "Enter your PIN", new: "Choose a six-digit PIN",
                        confirm: "Confirm your PIN", manage: "Notebooks PIN", cover: "Notebooks",
                        error: "PIN unavailable"})[gate.stage] || ""
            }
            Caption {
                visible: text !== ""
                text: gate.stage === "new" ? "This PIN protects the app on this tablet. It cannot be recovered and does not encrypt your files."
                    : gate.stage === "manage" ? "Lock on sleep and after this much inactivity"
                    : gate.stage === "error" ? "The PIN file could not be read. Return to reMarkable and contact support." : ""
            }
            Caption {
                visible: gate.pad
                font.pixelSize: 25 * gate.unit
                text: "● ".repeat(screenLock.digits) + "○ ".repeat(6 - screenLock.digits)
            }
            Caption {
                visible: gate.pad || gate.stage === "manage"
                text: screenLock.waitSeconds ? "Try again in " + screenLock.waitSeconds + " seconds." : screenLock.message || " "
            }
            Grid {
                anchors.horizontalCenter: parent.horizontalCenter
                visible: gate.pad
                columns: 3
                spacing: 10 * gate.unit
                Repeater {
                    model: [1,2,3,4,5,6,7,8,9,-1,0,-2]
                    Key {
                        required property int modelData
                        objectName: "pinKey" + modelData
                        width: gate.side
                        text: modelData === -1 ? "" : modelData === -2 ? "Delete" : String(modelData)
                        opacity: modelData === -1 ? 0 : 1
                        enabled: !screenLock.waitSeconds && modelData !== -1
                        onClicked: modelData === -2 ? screenLock.erase() : screenLock.digit(modelData)
                    }
                }
            }
            Grid {
                visible: gate.stage === "manage"
                anchors.horizontalCenter: parent.horizontalCenter
                columns: 2
                spacing: 10 * gate.unit
                Repeater {
                    model: [1,5,15,30]
                    Key {
                        required property int modelData
                        text: modelData + " min"
                        checked: screenLock.minutes === modelData
                        onClicked: screenLock.setMinutes(modelData)
                    }
                }
                Key { text: "Change PIN"; onClicked: screenLock.changePin() }
                Key { text: "Turn off PIN"; onClicked: screenLock.disable() }
            }
            Key {
                anchors.horizontalCenter: parent.horizontalCenter
                visible: gate.stage === "manage"
                objectName: "lockNow"
                text: "Lock now"
                onClicked: screenLock.lock()
            }
            Key {
                anchors.horizontalCenter: parent.horizontalCenter
                visible: gate.stage !== "unlock" && gate.stage !== ""
                text: gate.stage === "manage" ? "Done" : gate.stage === "cover" ? "Continue"
                    : gate.stage === "error" ? "Exit to reMarkable" : "Cancel"
                onClicked: gate.stage === "error" ? Qt.quit() : screenLock.cancel()
            }
            Key {
                anchors.horizontalCenter: parent.horizontalCenter
                visible: gate.stage === "unlock"
                text: "Exit to reMarkable"
                onClicked: Qt.quit()
            }
        }
    }
}
