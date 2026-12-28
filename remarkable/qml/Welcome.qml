import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

// The first start, as in web/src/welcome-ui.js: a page that is being written, one choice, and the library.
// It draws in a few steps instead of moving, which suits the paper screen.
Rectangle {
    id: hello
    property real unit: 1
    property int screen: 1
    property var kinds: []
    property var art: []
    property bool canSignIn: false
    property bool asking: false
    property bool working: false
    property string message: ""
    property string verificationUrl: ""
    property string userCode: ""
    signal chosen(string persona)
    signal signIn()
    signal stopSignIn()

    readonly property bool wide: width > height
    readonly property color ink: "#1c1e2a"
    readonly property color soft: "#57575e"
    readonly property color accent: "#463b80"
    color: "#f3e9df"
    onScreenChanged: message = ""

    // Nothing underneath reacts.
    MouseArea { anchors.fill: parent }

    component Words: Text {
        textFormat: Text.PlainText
        color: hello.ink
        wrapMode: Text.Wrap
        font.pixelSize: Math.round(19 * hello.unit)
    }
    component Key: AbstractButton {
        id: key
        property bool primary: false
        implicitWidth: Math.max(48 * hello.unit, label.implicitWidth + 52 * hello.unit)
        implicitHeight: Math.round(58 * hello.unit)
        font.pixelSize: Math.round(20 * hello.unit)
        Accessible.name: text
        contentItem: Text {
            id: label
            text: key.text
            textFormat: Text.PlainText
            color: key.primary ? "white" : hello.accent
            font.pixelSize: key.font.pixelSize
            font.weight: Font.DemiBold
            horizontalAlignment: Text.AlignHCenter
            verticalAlignment: Text.AlignVCenter
        }
        background: Rectangle {
            radius: 14 * hello.unit
            color: key.primary ? (key.pressed ? "#292044" : hello.accent) : key.pressed ? "#e2d5c8" : "transparent"
        }
    }

    // 1. A place for your thoughts.
    GridLayout {
        visible: hello.screen === 1
        anchors.centerIn: parent
        columns: hello.wide ? 2 : 1
        columnSpacing: 48 * hello.unit
        rowSpacing: 36 * hello.unit
        Rectangle {
            id: page
            readonly property real side: Math.min(hello.width * (hello.wide ? .46 : .8), hello.height * (hello.wide ? .8 : .52))
            Layout.alignment: Qt.AlignHCenter
            implicitWidth: side
            implicitHeight: side
            color: "#fffdf8"
            radius: 10 * hello.unit
            border.color: "#c4bdb7"
            border.width: Math.max(1, Math.round(hello.unit))
            Rectangle {
                width: Math.round(8 * hello.unit)
                height: parent.height
                color: hello.accent
                radius: 3 * hello.unit
            }
            Text {
                x: page.side * .09
                y: page.side * .035
                text: "The Moon"
                font.family: "Caveat"
                font.bold: true
                font.pixelSize: Math.round(page.side * .1)
                color: hello.ink
            }
            Canvas {
                id: drawing
                objectName: "helloDrawing"
                anchors.fill: parent
                property int done: 0
                property int drawn: 0
                readonly property int steps: 14
                readonly property int total: hello.art.reduce((n, s) => n + s.points.length, 0)
                function finish() { done = steps; }
                onDoneChanged: requestPaint()
                onWidthChanged: { drawn = 0; requestPaint(); }
                onTotalChanged: { drawn = 0; requestPaint(); }
                onPaint: {
                    const ctx = getContext("2d");
                    if (!drawn) {
                        ctx.reset();
                        ctx.strokeStyle = "#cfd3d8";
                        ctx.lineWidth = Math.max(1, width / 900);
                        for (let y = height * .2; y < height * .97; y += height * .032) {
                            ctx.beginPath();
                            ctx.moveTo(width * .03, y);
                            ctx.lineTo(width * .985, y);
                            ctx.stroke();
                        }
                    }
                    const size = width * .84, left = (width - size * .86) / 2, top = height * .17, until = total * done / steps;
                    let count = 0, at = 0;
                    ctx.lineCap = ctx.lineJoin = "round";
                    for (const stroke of hello.art) {
                        if (count >= until) break;
                        if (at++ >= drawn) {
                            ctx.strokeStyle = { soft: "#77747f", plum: "#4d418d" }[stroke.color] || "#1c1e2a";
                            ctx.lineWidth = Math.max(1, stroke.width * size * .93);
                            ctx.beginPath();
                            const p = stroke.points;
                            ctx.moveTo(left + p[0] * size, top + p[1] * size);
                            if (p.length < 4) ctx.lineTo(left + p[0] * size + .5, top + p[1] * size);
                            for (let i = 2; i < p.length; i += 2) ctx.lineTo(left + p[i] * size, top + p[i + 1] * size);
                            ctx.stroke();
                            drawn = at;
                        }
                        count += stroke.points.length;
                    }
                }
                Timer {
                    interval: 330
                    repeat: true
                    running: hello.visible && hello.screen === 1 && drawing.done < drawing.steps
                    onTriggered: drawing.done++
                }
                MouseArea { anchors.fill: parent; onClicked: drawing.finish() }
            }
        }
        ColumnLayout {
            Layout.alignment: Qt.AlignCenter
            Layout.maximumWidth: hello.wide ? hello.width * .4 : hello.width * .86
            spacing: 14 * hello.unit
            Words {
                Layout.fillWidth: true
                horizontalAlignment: Text.AlignHCenter
                text: "A place for your thoughts."
                font.pixelSize: Math.round(34 * hello.unit)
                font.bold: true
            }
            Words {
                Layout.fillWidth: true
                horizontalAlignment: Text.AlignHCenter
                visible: !hello.asking
                text: "Write, draw and type, all in one notebook."
                color: hello.soft
            }
            Key {
                Layout.alignment: Qt.AlignHCenter
                Layout.topMargin: 10 * hello.unit
                objectName: "helloStart"
                primary: true
                text: "Get started"
                enabled: !hello.working
                onClicked: hello.screen = 2
            }
            Key {
                Layout.alignment: Qt.AlignHCenter
                objectName: "helloSignIn"
                visible: hello.canSignIn && !hello.asking
                text: "I already have notebooks"
                onClicked: hello.signIn()
            }
            Loader {
                Layout.fillWidth: true
                active: hello.asking && hello.userCode !== ""
                visible: active
                sourceComponent: DriveCode {
                    verificationUrl: hello.verificationUrl
                    userCode: hello.userCode
                    unit: hello.unit
                }
            }
            Key {
                Layout.alignment: Qt.AlignHCenter
                visible: hello.asking
                text: "Cancel sign-in"
                onClicked: hello.stopSignIn()
            }
            Words {
                Layout.fillWidth: true
                horizontalAlignment: Text.AlignHCenter
                visible: text !== ""
                text: hello.message
                color: hello.soft
            }
        }
    }

    // 2. What will you use it for?
    ColumnLayout {
        id: choice
        visible: hello.screen === 2
        anchors.fill: parent
        anchors.margins: Math.round(30 * hello.unit)
        spacing: 18 * hello.unit
        RowLayout {
            Layout.fillWidth: true
            Layout.topMargin: hello.wide ? 0 : 20 * hello.unit
            Key {
                objectName: "helloBack"
                text: "Back"
                implicitWidth: 90 * hello.unit
                enabled: !hello.working
                onClicked: hello.screen = 1
            }
            Words {
                Layout.fillWidth: true
                horizontalAlignment: Text.AlignHCenter
                text: "What will you use it for?"
                font.pixelSize: Math.round(30 * hello.unit)
                font.bold: true
            }
            Item { implicitWidth: 90 * hello.unit; implicitHeight: 1 }
        }
        Item { Layout.fillHeight: true; Layout.preferredHeight: 0 }
        GridLayout {
            Layout.fillWidth: true
            Layout.fillHeight: true
            columns: hello.wide ? 3 : 2
            columnSpacing: 16 * hello.unit
            rowSpacing: 16 * hello.unit
            Repeater {
                model: hello.kinds
                delegate: AbstractButton {
                    id: card
                    required property var modelData
                    objectName: "persona_" + modelData.id
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    Layout.preferredWidth: 1
                    Layout.preferredHeight: 215 * hello.unit
                    Layout.maximumHeight: 236 * hello.unit
                    padding: 16 * hello.unit
                    enabled: !hello.working
                    Accessible.name: modelData.name + ". " + modelData.line
                    onClicked: hello.chosen(modelData.id)
                    background: Rectangle {
                        radius: 16 * hello.unit
                        color: card.pressed ? "#e9e2f2" : "#fffdf8"
                        border.color: card.pressed ? hello.accent : "#c4bdb7"
                        border.width: Math.max(1, Math.round((card.pressed ? 2 : 1) * hello.unit))
                    }
                    contentItem: ColumnLayout {
                        spacing: 7 * hello.unit
                        RowLayout {
                            spacing: 12 * hello.unit
                            Canvas {
                                implicitWidth: Math.round(56 * hello.unit)
                                implicitHeight: implicitWidth
                                onPaint: {
                                    const ctx = getContext("2d");
                                    ctx.reset();
                                    ctx.scale(width / 64, height / 64);
                                    ctx.strokeStyle = hello.ink;
                                    ctx.lineWidth = 2.1;
                                    ctx.lineCap = ctx.lineJoin = "round";
                                    ctx.beginPath();
                                    ctx.path = card.modelData.art;
                                    ctx.stroke();
                                }
                            }
                            ColumnLayout {
                                spacing: 2 * hello.unit
                                Words {
                                    Layout.fillWidth: true
                                    text: card.modelData.name
                                    font.bold: true
                                    font.pixelSize: Math.round(21 * hello.unit)
                                }
                                Words {
                                    Layout.fillWidth: true
                                    text: card.modelData.line
                                    color: hello.soft
                                    font.pixelSize: Math.round(15 * hello.unit)
                                }
                            }
                        }
                        Repeater {
                            model: card.modelData.shelf
                            delegate: RowLayout {
                                id: line
                                required property var modelData
                                spacing: 8 * hello.unit
                                Glyph {
                                    symbol: line.modelData.symbol
                                    ink: hello.accent
                                    implicitWidth: Math.round(20 * hello.unit)
                                    implicitHeight: implicitWidth
                                }
                                Text {
                                    Layout.fillWidth: true
                                    text: line.modelData.name
                                    textFormat: Text.PlainText
                                    elide: Text.ElideRight
                                    color: hello.ink
                                    font.pixelSize: Math.round(16 * hello.unit)
                                }
                            }
                        }
                        Item { Layout.fillHeight: true }
                    }
                }
            }
        }
        Item { Layout.fillHeight: true; Layout.preferredHeight: 0 }
        Words {
            Layout.fillWidth: true
            horizontalAlignment: Text.AlignHCenter
            visible: text !== ""
            text: hello.message
        }
        Key {
            objectName: "helloSkip"
            Layout.alignment: Qt.AlignHCenter
            text: "Skip"
            enabled: !hello.working
            onClicked: hello.chosen("")
        }
    }
}
