import QtQuick
import QtQuick.Layouts
import "qr.mjs" as QR

// Google's verification URL is public. Only encode that exact URL locally.
// The user enters the case-sensitive code separately on their phone.
GridLayout {
    id: card
    required property string verificationUrl
    required property string userCode
    required property real unit
    columns: width < 550 * unit ? 1 : 2
    columnSpacing: 16 * unit
    rowSpacing: 6 * unit

    Canvas {
        id: qr
        objectName: "verificationQr"
        Layout.alignment: Qt.AlignHCenter
        implicitWidth: Math.round(164 * card.unit)
        implicitHeight: implicitWidth
        property string link: card.verificationUrl
        onLinkChanged: requestPaint()
        onPaint: {
            const ctx = getContext("2d");
            ctx.reset();
            ctx.fillStyle = "white";
            ctx.fillRect(0, 0, width, height);
            if (!link) return;
            const matrix = QR.encode(link, { border: 4, ecc: "M" }).data;
            const cell = Math.floor(width / matrix.length);
            const offset = Math.floor((width - cell * matrix.length) / 2);
            ctx.fillStyle = "black";
            for (let y = 0; y < matrix.length; ++y)
                for (let x = 0; x < matrix.length; ++x)
                    if (matrix[y][x])
                        ctx.fillRect(offset + cell * x, offset + cell * y, cell, cell);
        }
    }
    ColumnLayout {
        Layout.fillWidth: true
        Text {
            Layout.fillWidth: true
            text: "Scan with your phone or visit"
            font.pixelSize: Math.round(17 * card.unit)
            wrapMode: Text.Wrap
        }
        Text {
            Layout.fillWidth: true
            text: card.verificationUrl
            textFormat: Text.PlainText
            wrapMode: Text.WrapAnywhere
            font.pixelSize: Math.round(17 * card.unit)
        }
        Text {
            Layout.fillWidth: true
            text: card.userCode
            textFormat: Text.PlainText
            wrapMode: Text.WrapAnywhere
            font.pixelSize: Math.round(26 * card.unit)
            font.bold: true
        }
    }
}
