import QtQuick

// 24-unit line icons from the shared Notebooks toolbar in web/index.html.
// Paint only on a size, symbol or colour change. No icon font or SVG plugin.
Canvas {
    id: icon
    required property string symbol
    property color ink: "#1c1e2a"
    property real weight: 1.8

    onSymbolChanged: requestPaint()
    onInkChanged: requestPaint()
    onWeightChanged: requestPaint()
    onPaint: {
        const ctx = getContext("2d")
        ctx.reset()
        ctx.scale(width / 24, height / 24)
        ctx.strokeStyle = ink
        ctx.lineWidth = weight
        ctx.lineCap = "round"
        ctx.lineJoin = "round"
        ctx.beginPath()
        switch (symbol) {
        case "notebook":
            ctx.path = "M7 3H18Q20 3 20 5V19Q20 21 18 21H7Q5 21 5 19V5Q5 3 7 3ZM9 3V21M3 8H7M3 13H7M3 18H7M12 8H17M12 12H17"
            break
        case "folder": ctx.path = "M2 7Q2 5 4 5H9L12 8H20Q22 8 22 10V17Q22 19 20 19H4Q2 19 2 17Z"; break
        case "lock": ctx.path = "M5 11H19V21H5ZM8 11V8A4 4 0 0 1 16 8V11"; break
        case "pdf": ctx.path = "M6 3H14L19 8V21H6ZM14 3V9H19M9 14H16M9 17H15"; break
        case "account": ctx.path = "M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M15.5 9A3.5 3.5 0 1 1 8.5 9A3.5 3.5 0 1 1 15.5 9M5.5 19.3C6 13.5 18 13.5 18.5 19.3"; break
        case "plus": ctx.path = "M12 5V19M5 12H19"; break
        case "search": ctx.path = "M17 10.5A6.5 6.5 0 1 1 4 10.5A6.5 6.5 0 1 1 17 10.5M16 16L21 21"; break
        case "close": ctx.path = "M6 6L18 18M6 18L18 6"; break
        case "back": ctx.path = "M15 5L8 12L15 19"; break
        case "next": ctx.path = "M9 5L16 12L9 19"; break
        case "down": ctx.path = "M5 9L12 16L19 9"; break
        case "trash": ctx.path = "M4 6H20M9 6V3H15V6M6 6L7 21H17L18 6M10 10V17M14 10V17"; break
        case "check": ctx.path = "M4 12L10 18L20 6"; break
        case "pencil": ctx.path = "M3 18L5 12L15 2L20 7L10 17L3 18ZM5 12L10 17M8 14L17 5M3 21H11M14 21H18M21 21H22"; break
        case "pen": ctx.path = "M4 20L8 19.1L20 7L17 4L5 16L4 20ZM14 7L17 10M5 16L8 19"; break
        case "highlighter": ctx.path = "M4 15L14 5Q16 3 18 5L20 7Q22 9 20 11L9 20ZM4 15L2 20H9M12 8L17 13M3 22H13"; break
        case "erase": ctx.path = "M3 14L13 4Q15 2 17 4L21 8Q23 10 21 12L13 20H9ZM8 9L16 17M11 20H21"; break
        case "undo": ctx.path = "M9 6L4 11L9 16M4 11H14A6 6 0 0 1 20 17"; break
        case "type": ctx.path = "M4 8V5H20V8M12 5V20M8 20H16"; break
        case "image": ctx.path = "M3 5H21V20H3ZM11 10A2 2 0 1 1 7 10A2 2 0 1 1 11 10M4 18L9 13L12 16L16 12L21 17"; break
        case "meeting": ctx.path = "M3 6H21V21H3ZM7 3V9M17 3V9M3 11H21M8 16H12"; break
        case "export": ctx.path = "M12 16V3M7 8L12 3L17 8M4 13V20H20V13"; break
        case "cloud": ctx.path = "M20 16.2A4.1 4.1 0 0 0 19.1 8.1A6.5 6.5 0 0 0 6.8 9.2A3.7 3.7 0 0 0 7.7 16.5H20Z"; break
        case "pages": ctx.path = "M7 3H20V19H7ZM4 7V22H16M11 8H16M11 12H16"; break
        case "more": ctx.path = "M5 11V13M12 11V13M19 11V13"; break
        case "expand": ctx.path = "M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15"; break
        case "exit": ctx.path = "M11 4H4V20H11M9 12H21M16 7L21 12L16 17"; break
        }
        ctx.stroke()
    }
}
