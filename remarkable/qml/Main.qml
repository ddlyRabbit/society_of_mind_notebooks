import QtQuick
import QtQuick.Window
import QtQuick.Controls
import QtQuick.Layouts
import QtQuick.Dialogs
import SoM.Ink 1.0

Window {
    id: win
    readonly property real u: Math.max(0.85, Math.min(2.2, width / 790, height / 740))
    readonly property bool compact: width < 660 * u
    readonly property int gutter: Math.round((compact ? 16 : 28) * u)
    readonly property color ink: "#1c1e2a"
    readonly property color muted: "#57575e"
    readonly property color accent: "#463b80"
    readonly property color rule: "#c4bdb7"
    readonly property color panel: "#fffaf4"
    readonly property color tint: "#eee5dc"
    readonly property bool editing: workspace.active !== ""
    readonly property bool searching: workspace.searchQuery.trim() !== ""
    readonly property string folderNameText: workspace.folders.find(f => f.id === workspace.selectedFolder)?.name || "Unfiled"
    property string updateNotice: Qt.application.arguments.includes("--notice") ? Qt.application.arguments[Qt.application.arguments.indexOf("--notice") + 1] : ""
    Timer { running: win.updateNotice !== ""; interval: 8000; onTriggered: win.updateNotice = "" }
    property string tab: "Draw"
    property bool showFolders: false
    property bool paletteOpen: false
    property var order: workspace.libraryOrder()
    Connections {
        target: workspace
        function onLibraryOrderChanged() {
            win.order = workspace.libraryOrder();
            trashDialog.close();
        }
    }
    readonly property string sortKey: order.sort || "Modified"
    function remember(next) {
        if (workspace.saveLibraryOrder(next))
            order = next;
    }
    function manual(items, key) {
        const ids = order[key] || [];
        const rank = new Map(ids.map((id, i) => [id, i]));
        return items.slice().sort((a, b) => (rank.get(a.id) ?? ids.length) - (rank.get(b.id) ?? ids.length));
    }
    component OrderGrip: MouseArea {
        id: grip
        required property ListView view
        required property string itemId
        property bool folder: false
        implicitWidth: 37 * win.u
        implicitHeight: 44 * win.u
        preventStealing: true
        onReleased: mouse => {
            const p = mapToItem(view.contentItem, mouse.x, mouse.y);
            const target = view.indexAt(p.x, p.y);
            const ids = view.model.map(d => d.id);
            const source = ids.indexOf(itemId);
            if (source < 0 || target < 0 || !ids[target] || source === target)
                return;
            ids.splice(target, 0, ids.splice(source, 1)[0]);
            if (folder)
                ids.shift();
            const key = folder ? "folders" : "documents";
            const saved = win.order[key] || [];
            const shown = new Set(ids);
            let i = 0;
            const next = Object.assign({}, win.order);
            next[key] = saved.concat(ids.filter(id => !saved.includes(id))).map(id => shown.has(id) ? ids[i++] : id);
            if (!folder)
                next.sort = "Manual";
            win.remember(next);
        }
        Copy {
            anchors.centerIn: parent
            text: "≡"
            color: grip.pressed ? win.ink : win.muted
            font.pixelSize: 25 * win.u
        }
    }
    readonly property var currentPage: pageNumber > 0 ? pageModel.get(pageNumber - 1) : null
    readonly property int pageNumber: {
        for (let i = 0; i < pageModel.count; i++)
            if (pageModel.get(i).pageId === selectedPage)
                return i + 1;
        return 0;
    }
    readonly property bool canWrite: workspace.editable && selectedPage !== ""
    readonly property var swatches: [["Black", "#000000"], ["Blue", "#007aff"], ["Green", "#34c759"], ["Yellow", "#ffcc00"], ["Red", "#ff3b30"], ["Purple", "#af52de"]]
    function cancelSelection() {
        selecting = false;
        selectedDocs = [];
    }
    function chooseFolder(folder) {
        cancelSelection();
        if (folder.locked) {
            unlockDialog.folderTarget = folder.id;
            password.clear();
            unlockDialog.open();
        } else {
            workspace.selectFolder(folder.id);
            showFolders = false;
        }
    }
    function renameFolder(id, name) {
        folderDialog.folderTarget = id;
        folderName.text = name;
        folderDialog.open();
    }
    function showFolderMenu(id, name, at) {
        folderMenu.folderTarget = id;
        folderMenu.folderText = name;
        folderMenu.template = workspace.folderTemplate(id);
        folderMenu.at = at;
        folderMenu.open();
    }
    function duplicateFolder(id, original) {
        if (!workspace.duplicateStructure(id, original))
            return;
        showFolders = false;
        updateNotice = "Created “" + folderNameText + "”.";
        drive.sync();
    }
    // The row that was pressed is gone after the first line, so these belong to the window.
    function trashNotebook(id) {
        workspace.trashDocument(id);
        updateNotice = "Moved to Trash.";
        drive.sync();
    }
    function restoreNotebook(id) {
        workspace.restoreDocument(id);
        drive.sync();
    }
    function openDocument(doc) {
        if (!selecting) {
            workspace.open(doc.id);
            return;
        }
        const ids = selectedDocs.slice();
        const i = ids.indexOf(doc.id);
        if (i >= 0)
            ids.splice(i, 1);
        else if (ids.length < 500)
            ids.push(doc.id);
        selectedDocs = ids;
    }
    function orderedDocuments(items, key) {
        if (key === "Manual")
            return manual(items, "documents");
        const docs = items.slice();
        if (key === "Name")
            return docs.sort((a, b) => a.title.localeCompare(b.title));
        const field = key === "Created" ? "createdAt" : "updatedAt";
        return docs.sort((a, b) => b[field] - a[field]);
    }
    component Copy: Text {
        textFormat: Text.PlainText
        font.pixelSize: Math.round(17 * win.u)
        color: win.ink
        elide: Text.ElideRight
        verticalAlignment: Text.AlignVCenter
    }
    component Line: Rectangle {
        color: win.rule
        implicitHeight: Math.max(1, Math.round(win.u))
        Layout.fillWidth: true
    }
    component TouchButton: Button {
        id: control
        property string symbol: ""
        property bool primary: false
        property bool quiet: false
        property bool iconOnly: false
        property bool selected: checked
        property bool leftAligned: false
        property color foreground: !enabled ? "#787878" : primary ? "white" : selected ? win.accent : win.ink
        TextMetrics {
            id: metrics
            font: control.font
            text: control.text
        }
        implicitWidth: Math.ceil(Math.max(48 * win.u, (iconOnly ? 0 : metrics.advanceWidth + 4) + (symbol ? (iconOnly ? 23 : 31) * win.u : 0) + 2 * horizontalPadding))
        implicitHeight: Math.round(49 * win.u)
        padding: 0
        horizontalPadding: (iconOnly ? 0 : quiet ? 10 : 16) * win.u
        font.pixelSize: Math.round(16 * win.u)
        font.weight: Font.DemiBold
        contentItem: Item {
            Row {
                id: row
                anchors.verticalCenter: parent.verticalCenter
                x: control.leftAligned ? 0 : Math.max(0, (parent.width - width) / 2)
                spacing: 8 * win.u
                Glyph {
                    visible: control.symbol !== ""
                    symbol: control.symbol
                    ink: control.foreground
                    width: Math.round(23 * win.u)
                    height: width
                    anchors.verticalCenter: parent.verticalCenter
                }
                Copy {
                    visible: !control.iconOnly
                    width: Math.min(implicitWidth, Math.max(0, control.availableWidth - (control.symbol ? 31 * win.u : 0)))
                    text: control.text
                    font: control.font
                    color: control.foreground
                    anchors.verticalCenter: parent.verticalCenter
                }
            }
        }
        background: Rectangle {
            radius: 10 * win.u
            color: control.pressed ? (control.primary ? "#292044" : "#d7cec5") : control.primary && control.enabled ? win.accent : control.selected ? win.tint : control.quiet ? "transparent" : win.panel
            border.color: control.visualFocus || control.selected ? win.accent : control.quiet || control.primary ? "transparent" : win.rule
            border.width: Math.max(1, Math.round((control.selected || control.visualFocus ? 2 : 1) * win.u))
        }
    }
    component ToolKey: TouchButton {
        quiet: true
        iconOnly: true
        implicitWidth: win.compact ? Math.floor(Math.min(42 * win.u, (win.width - 10 * win.u) / 10)) : 47 * win.u
        implicitHeight: win.compact ? 46 * win.u : 48 * win.u
    }
    property bool focusMode: false
    function togglePanel(name) {
        paletteOpen = false;
        tab = tab === name ? "Draw" : name;
    }
    component Field: TextField {
        font.pixelSize: Math.round(18 * win.u)
        color: win.ink
        placeholderTextColor: win.muted
        padding: 13 * win.u
        background: Rectangle {
            color: "white"
            radius: 10 * win.u
            border.color: parent.activeFocus ? win.accent : win.rule
            border.width: Math.round((parent.activeFocus ? 2 : 1) * win.u)
        }
    }
    component Sheet: Dialog {
        id: sheet
        anchors.centerIn: parent
        modal: true

        width: Math.min(win.width - 2 * win.gutter, 560 * win.u)
        padding: 20 * win.u
        font.pixelSize: Math.round(17 * win.u)
        background: Rectangle {
            color: win.panel
            radius: 16 * win.u
            border.color: win.ink
        }
        header: Copy {
            text: sheet.title
            padding: 20 * win.u
            bottomPadding: 0
            font.pixelSize: Math.round(23 * win.u)
            font.bold: true
        }
        footer: RowLayout {
            Item {
                Layout.fillWidth: true
            }
            TouchButton {
                text: "Cancel"
                quiet: true
                onClicked: sheet.reject()
            }
            TouchButton {
                visible: sheet.standardButtons & Dialog.Ok
                text: "Done"
                primary: true
                Layout.rightMargin: 16 * win.u
                onClicked: sheet.accept()
            }
            Item {
                implicitHeight: 80 * win.u
                implicitWidth: 0
            }
        }
    }
    visible: true
    width: 1000
    height: 1400
    color: editing ? "#fffdf8" : panel
    title: "Society of Mind | Notebooks"
    property string tool: "pen"
    property string writingTool: "pen"
    property color penColor: "#000000"
    property color markerColor: "#ffcc00"
    property color inkColor: tool === "highlighter" ? markerColor : penColor
    // How thick each of the three draws, as on the other apps: 3 is the usual line, two steps more are twice as thick.
    property var lineSteps: ({ pen: workspace.lineWidth("pen"), pencil: workspace.lineWidth("pencil"), highlighter: workspace.lineWidth("highlighter") })
    readonly property int lineStep: lineSteps[tool] ?? 3
    function lineFactor(step) { return Math.pow(2, (step - 3) / 2); }
    function setLineStep(step) {
        workspace.setLineWidth(tool, step);
        lineSteps = Object.assign({}, lineSteps, { [tool]: step });
    }
    property string paper: "ruled"
    property string selectedPage: ""
    // A finger is opening or closing space on a page; nothing scrolls meanwhile.
    property bool spacing: false
    property bool signedIn: false
    property string currentNotebook: ""
    property bool penDown: false
    property var activeInk: null
    property bool controlPen: false
    property string savedPenTool: ""
    property point lastPen: Qt.point(0, 0)
    // What did not fit on this page went on to another: show it.
    function showPage(id) {
        if (id === "" || id === selectedPage)
            return;
        for (let i = 0; i < pageModel.count; i++)
            if (pageModel.get(i).pageId === id)
                goToPage(i);
    }
    function goToPage(index) {
        if (index < 0 || index >= pageModel.count)
            return;
        pages.cancelFlick();
        pages.positionViewAtIndex(index, ListView.Beginning);
        selectedPage = pageModel.get(index).pageId;
    }
    function inkAt(normalized) {
        // Raw Marker hits must respect the same clipping and modal sheets as touch.
        if (restoreTools.visible && restoreTools.contains(restoreTools.mapFromItem(win.contentItem, normalized.x * win.width, normalized.y * win.height)))
            return null;
        if (documentDialog.visible || typeDialog.visible || imageImport.visible || pdfExport.visible)
            return null;
        let viewport = pages.mapFromItem(win.contentItem, normalized.x * win.width, normalized.y * win.height);
        if (!pages.contains(viewport))
            return null;
        if (!workspace.active || !workspace.editable)
            return null;
        let p = pages.contentItem.mapFromItem(win.contentItem, normalized.x * win.width, normalized.y * win.height);
        let i = pages.indexAt(p.x, p.y);
        if (i < 0)
            return null;
        let item = pages.itemAtIndex(i);
        if (!item || !item.inkTarget)
            return null;
        let canvas = item.inkTarget;
        let local = canvas.mapFromItem(win.contentItem, normalized.x * win.width, normalized.y * win.height);
        if (local.x < 0 || local.y < 0 || local.x > canvas.width || local.y > canvas.height || canvas.inGap(local.y))
            return null;
        return {
            canvas: canvas,
            local: local,
            page: item.pageId
        };
    }
    Connections {
        target: penInput
        function onPenPressed(normalized, pressure, eraser, tilt) {
            win.lastPen = normalized;
            screenLock.activity();
            let hit = screenLock.covered ? null : win.inkAt(normalized);
            if (hit) {
                win.controlPen = false;
                win.activeInk = hit.canvas;
                win.selectedPage = hit.page;
                win.penDown = true;
                if (eraser) {
                    win.savedPenTool = win.tool;
                    win.tool = "erase";
                }
                hit.canvas.beginStylus(hit.local, pressure, tilt);
            } else {
                win.controlPen = true;
                penInput.mouseInApp(win, normalized, 0);
            }
        }
        function onPenMoved(normalized, pressure, tilt) {
            screenLock.activity();
            win.lastPen = normalized;
            if (win.activeInk) {
                let p = win.activeInk.mapFromItem(win.contentItem, normalized.x * win.width, normalized.y * win.height);
                win.activeInk.moveStylus(p, pressure, tilt);
            } else if (win.controlPen)
                penInput.mouseInApp(win, normalized, 1);
        }
        function onPenReleased() {
            if (win.activeInk)
                win.activeInk.endStylus();
            if (win.controlPen)
                penInput.mouseInApp(win, win.lastPen, 2);
            win.activeInk = null;
            win.controlPen = false;
            win.penDown = false;
            if (win.savedPenTool) {
                win.tool = win.savedPenTool;
                win.savedPenTool = "";
            }
        }
        function onPenCancelled() { win.cancelMarker() }
    }
    function cancelMarker() {
        if (win.activeInk)
            win.activeInk.cancelStylus();
        if (win.controlPen)
            penInput.mouseInApp(win, win.lastPen, 3);
        win.activeInk = null;
        win.controlPen = false;
        win.penDown = false;
        if (win.savedPenTool) {
            win.tool = win.savedPenTool;
            win.savedPenTool = "";
        }
    }
    Connections {
        target: screenLock
        function onConceal() {
            win.cancelMarker();
            if (imageImport.visible) imageImport.close();
            if (pdfImport.visible) pdfImport.close();
            if (pdfExport.visible) pdfExport.close();
        }
    }
    LockScreen { unit: win.u }
    property bool desktopProbe: Qt.application.arguments.indexOf("--mouse-drawing") >= 0
    property var selectedDocs: []
    property bool selecting: false
    ListModel {
        id: pageModel
    }
    function refreshPages() {
        const another = currentNotebook !== workspace.active;
        if (another) {
            currentNotebook = workspace.active;
            focusMode = false;
            tab = "Draw";
            paletteOpen = false;
            cancelSelection();
            showFolders = false;
            pages.cancelFlick();
            pageModel.clear();
            selectedPage = "";
        }
        let p = workspace.pages;
        for (let i = 0; i < p.length; i++) {
            const v = {
                pageId: p[i].id,
                templateName: p[i].template || "blank",
                paperWidth: p[i].paper ? p[i].paper.width : 595.28,
                paperHeight: p[i].paper ? p[i].paper.height : 841.89,
                paperJson: JSON.stringify(p[i].paper || {})
            };
            if (i >= pageModel.count)
                pageModel.append(v);
            else if (pageModel.get(i).pageId !== v.pageId || pageModel.get(i).templateName !== v.templateName || pageModel.get(i).paperWidth !== v.paperWidth || pageModel.get(i).paperHeight !== v.paperHeight || pageModel.get(i).paperJson !== v.paperJson)
                pageModel.set(i, v);
        }
        while (pageModel.count > p.length)
            pageModel.remove(pageModel.count - 1);
        // Only a list with pages in it can be moved. Without this, a notebook opened straight after another one starts
        // where that one was left.
        if (another && p.length) {
            pages.forceLayout();
            pages.positionViewAtBeginning();
        }
        if (!selectedPage && p.length)
            selectedPage = p[0].id;
    }
    Connections {
        target: workspace
        function onChanged() {
            win.refreshPages();
        }
    }
    Component.onCompleted: {
        penInput.attachWindow(win);
        refreshPages();
        signedIn = drive.connected;
        if (workspace.isNew())
            welcome.visible = true;
    }
    // Signing in from the welcome: someone with notebooks finds them, an empty account goes on to the choice.
    Connections {
        target: drive
        function onChanged() {
            // Signed out with nothing left: from the beginning.
            const left = win.signedIn && !drive.connected;
            win.signedIn = drive.connected;
            if (left && !welcome.visible && workspace.isNew()) {
                accounts.close();
                welcome.screen = 1;
                welcome.visible = true;
            }
            if (!welcome.visible || !welcome.asking)
                return;
            if (drive.connected) {
                welcome.asking = false;
                if (workspace.isEmpty())
                    welcome.screen = 2;
                else
                    welcome.visible = false;
            } else if (!drive.busy) {
                welcome.asking = false;
                welcome.message = drive.status;
            }
        }
    }
    FileDialog {
        id: pdfImport
        title: "Import a PDF"
        nameFilters: ["PDF documents (*.pdf)"]
        onAccepted: workspace.importPdf(selectedFile)
    }
    FileDialog {
        id: imageImport
        title: "Insert image"
        nameFilters: ["Images (*.png *.jpg *.jpeg)"]
        onAccepted: win.showPage(workspace.insertImage(win.selectedPage, selectedFile))
    }
    FileDialog {
        id: pdfExport
        title: "Save annotated copy"
        fileMode: FileDialog.SaveFile
        nameFilters: ["PDF (*.pdf)"]
        defaultSuffix: "pdf"
        onAccepted: workspace.exportPdf(selectedFile)
    }
    Sheet {
        id: accounts
        objectName: "accounts"
        title: "Accounts"
        standardButtons: Dialog.NoButton
        footer: RowLayout {
            Item { Layout.fillWidth: true }
            TouchButton {
                objectName: "closeAccounts"
                text: "Done"
                quiet: true
                Layout.margins: 12 * win.u
                onClicked: accounts.close()
            }
        }
        contentItem: ColumnLayout {
            spacing: 8 * win.u
            RowLayout {
                Glyph {
                    symbol: "cloud"
                    ink: win.accent
                    implicitWidth: 25 * win.u
                    implicitHeight: implicitWidth
                }
                Copy {
                    text: "Google Drive"
                    font.bold: true
                    Layout.fillWidth: true
                }
                TouchButton {
                    visible: drive.configured && !drive.connected && !drive.busy
                    objectName: "driveSignIn"
                    text: "Sign in"
                    primary: true
                    onClicked: drive.connectDrive()
                }
                TouchButton {
                    visible: drive.connected || drive.busy
                    quiet: true
                    text: drive.busy ? "Cancel" : "Disconnect"
                    onClicked: drive.busy ? drive.cancelSync() : drive.disconnectDrive()
                }
            }
            Copy {
                Layout.fillWidth: true
                color: win.muted
                text: drive.configured ? (drive.status || "On this device") : "Drive is unavailable in this build."
                wrapMode: Text.Wrap
            }
            Loader {
                Layout.fillWidth: true
                active: accounts.visible && drive.code !== ""
                visible: active
                sourceComponent: DriveCode {
                    verificationUrl: drive.verificationUrl
                    userCode: drive.code
                    unit: win.u
                }
            }
            TouchButton {
                visible: drive.connected && !drive.busy
                text: "Sync now"
                primary: true
                onClicked: drive.sync()
            }
        }
    }
    Sheet {
        id: folderDialog
        title: folderTarget === "" ? "New folder" : "Rename folder"
        property string folderTarget: ""
        standardButtons: Dialog.Ok | Dialog.Cancel
        Field {
            id: folderName
            placeholderText: "Folder name"
            width: parent.width
        }
        onAccepted: {
            win.showFolders = false;
            if (folderTarget === "")
                workspace.createFolder(folderName.text);
            else
                workspace.renameFolder(folderTarget, folderName.text);
        }
    }
    Sheet {
        id: deleteDialog
        property int count: visible ? workspace.folderSize(folderMenu.folderTarget) : 0
        title: "Delete “" + folderMenu.folderText + "”?"
        contentItem: ColumnLayout {
            Copy {
                Layout.fillWidth: true
                text: deleteDialog.count ? "Its " + (deleteDialog.count === 1 ? "1 notebook" : deleteDialog.count + " notebooks") + " will move to Trash." : "There are no notebooks in it."
                wrapMode: Text.Wrap
            }
        }
        footer: RowLayout {
            Item { Layout.fillWidth: true }
            TouchButton {
                text: "Cancel"
                quiet: true
                Layout.topMargin: 12 * win.u
                Layout.bottomMargin: 16 * win.u
                onClicked: deleteDialog.close()
            }
            TouchButton {
                objectName: "deleteFolderYes"
                text: "Delete"
                primary: true
                Layout.topMargin: 12 * win.u
                Layout.bottomMargin: 16 * win.u
                Layout.rightMargin: 16 * win.u
                onClicked: {
                    const some = deleteDialog.count > 0;
                    deleteDialog.close();
                    if (workspace.removeFolder(folderMenu.folderTarget))
                        win.updateNotice = some ? "Folder deleted. Its notebooks are in Trash." : "Folder deleted.";
                    drive.sync();
                }
            }
        }
    }
    Sheet {
        id: trashDialog
        property var pending: []
        onClosed: pending = []
        title: "Trash"
        contentItem: ListView {
            id: trashList
            implicitHeight: Math.min(contentHeight, win.height * .55)
            clip: true
            model: trashDialog.visible ? workspace.trash : []
            delegate: RowLayout {
                id: gone
                required property var modelData
                width: trashList.width
                Copy {
                    Layout.fillWidth: true
                    text: gone.modelData.title
                }
                TouchButton {
                    objectName: "restore_" + gone.modelData.title
                    text: "Restore"
                    quiet: true
                    onClicked: win.restoreNotebook(gone.modelData.id)
                }
            }
        }
        footer: RowLayout {
            TouchButton {
                objectName: "emptyTrash"
                enabled: !drive.busy && trashList.count > 0
                text: trashDialog.pending.length ? "Permanently delete " + trashDialog.pending.length + " notebooks?" : "Empty Trash…"
                onClicked: {
                    if (!trashDialog.pending.length) {
                        trashDialog.pending = workspace.trash.slice();
                        return;
                    }
                    workspace.emptyTrash(trashDialog.pending);
                    trashDialog.close();
                }
            }
            Item { Layout.fillWidth: true }
            TouchButton {
                objectName: "closeTrash"
                text: trashDialog.pending.length ? "Cancel" : "Done"
                quiet: true
                Layout.margins: 12 * win.u
                onClicked: trashDialog.close()
            }
        }
    }
    // Hold a folder: a small menu right there.
    Popup {
        id: folderMenu
        objectName: "folderMenu"
        property string folderTarget: ""
        property string folderText: ""
        property string template: ""
        property point at: Qt.point(0, 0)
        x: Math.max(6 * win.u, Math.min(at.x, win.width - width - 6 * win.u))
        y: at.y + height + 10 * win.u > win.height ? Math.max(6 * win.u, at.y - height) : at.y + 4 * win.u
        padding: 6 * win.u
        closePolicy: Popup.CloseOnPressOutside | Popup.CloseOnEscape
        background: Rectangle {
            radius: 12 * win.u
            color: win.panel
            border.color: win.ink
            border.width: Math.max(1, Math.round(win.u))
        }
        contentItem: ColumnLayout {
            spacing: 0
            Copy {
                Layout.margins: 8 * win.u
                Layout.bottomMargin: 2 * win.u
                text: "Duplicate structure"
                color: win.muted
                font.pixelSize: Math.round(15 * win.u)
            }
            TouchButton {
                Layout.fillWidth: true
                objectName: "copyOriginal"
                visible: folderMenu.template !== ""
                text: "Copy original template"
                symbol: "pages"
                quiet: true
                leftAligned: true
                onClicked: {
                    folderMenu.close();
                    win.duplicateFolder(folderMenu.folderTarget, true);
                }
            }
            TouchButton {
                Layout.fillWidth: true
                objectName: "copyCurrent"
                text: "Copy current template"
                symbol: "pages"
                quiet: true
                leftAligned: true
                onClicked: {
                    folderMenu.close();
                    win.duplicateFolder(folderMenu.folderTarget, false);
                }
            }
            Line {}
            TouchButton {
                Layout.fillWidth: true
                objectName: "deleteFolder"
                text: "Delete folder"
                symbol: "close"
                quiet: true
                leftAligned: true
                onClicked: {
                    folderMenu.close();
                    deleteDialog.open();
                }
            }
        }
    }
    Sheet {
        id: unlockDialog
        title: "Unlock folder"
        property string folderTarget: ""
        standardButtons: Dialog.Ok | Dialog.Cancel
        Field {
            id: password
            placeholderText: "Folder password"
            echoMode: TextInput.Password
            width: parent.width
        }
        onAccepted: {
            const value = password.text;
            password.clear();
            if (workspace.unlockFolder(folderTarget, value))
                win.chooseFolder({
                    id: folderTarget
                });
        }
        onRejected: password.clear()
    }
    Sheet {
        id: moveDialog
        title: "Move selected notebooks"
        contentItem: ListView {
            id: moveFolders
            implicitHeight: Math.min(contentHeight, win.height * .55)
            clip: true
            model: [
                {
                    id: "",
                    name: "Unfiled",
                    locked: false
                }
            ].concat(workspace.folders)
            delegate: TouchButton {
                required property var modelData
                width: moveFolders.width
                text: modelData.name
                symbol: modelData.locked ? "lock" : "folder"
                enabled: !modelData.locked && !drive.busy
                quiet: true
                leftAligned: true
                onClicked: {
                    workspace.moveDocuments(win.selectedDocs, modelData.id);
                    win.cancelSelection();
                    moveDialog.close();
                }
            }
        }
        standardButtons: Dialog.Cancel
    }
    Sheet {
        id: sortDialog
        title: "Sort by"
        contentItem: ColumnLayout {
            Repeater {
                model: ["Name", "Created", "Modified", "Manual"]
                TouchButton {
                    required property string modelData
                    Layout.fillWidth: true
                    text: modelData
                    quiet: true
                    selected: win.sortKey === modelData
                    onClicked: {
                        win.remember(Object.assign({}, win.order, {sort: modelData}));
                        sortDialog.close();
                    }
                }
            }
        }
    }
    Sheet {
        id: documentDialog
        title: "Notebook options"
        standardButtons: Dialog.Ok | Dialog.Cancel
        contentItem: ColumnLayout {
            Field {
                id: titleField
                Layout.fillWidth: true
                placeholderText: "Notebook name"
                maximumLength: 180
                readOnly: !workspace.editable || workspace.isCourse
            }
            TouchButton {
                text: "Export PDF"
                symbol: "export"
                quiet: true
                onClicked: {
                    documentDialog.accept();
                    pdfExport.open();
                }
            }
        }
        onAccepted: if (!titleField.readOnly && titleField.text.trim() && titleField.text !== workspace.title)
            workspace.rename(titleField.text)
    }
    Sheet {
        id: typeDialog
        objectName: "typeDialog"
        property var notes: []
        title: "Typed note"
        property string objectId: ""
        // The words it was opened with. Another device may have changed the note by the time it is saved.
        property string was: ""
        property alias words: typed.text
        function take(note) {
            objectId = note ? note.id : "";
            typed.text = note ? note.text : "";
            was = typed.text;
        }
        standardButtons: Dialog.Ok | Dialog.Cancel
        width: Math.min(win.width * .9, 850 * win.u)
        contentItem: ColumnLayout {
            Flickable {
                Layout.fillWidth: true
                Layout.preferredHeight: 54 * win.u
                contentWidth: textChoices.width
                clip: true
                Row {
                    id: textChoices
                    spacing: 6 * win.u
                    TouchButton {
                        text: "New text"
                        onClicked: typeDialog.take(null)
                    }
                    Repeater {
                        model: typeDialog.notes
                        TouchButton {
                            required property var modelData
                            text: modelData.text.slice(0, 23)
                            onClicked: typeDialog.take(modelData)
                        }
                    }
                }
            }
            ScrollView {
                Layout.fillWidth: true
                Layout.preferredHeight: Math.min(550 * win.u, win.height * .42)
                TextArea {
                    id: typed
                    wrapMode: TextEdit.Wrap
                    placeholderText: "Write your note"
                    textFormat: TextEdit.PlainText
                }
            }
        }
        onAccepted: {
            if (objectId)
                win.showPage(workspace.editTyped(objectId, typed.text, was, win.selectedPage));
            else
                win.showPage(workspace.addTyped(win.selectedPage, typed.text));
        }
    }
    ColumnLayout {
        enabled: !screenLock.covered
        anchors.fill: parent
        spacing: 0
        ColumnLayout {
            visible: !win.editing
            Layout.fillWidth: true
            Layout.fillHeight: true
            Layout.margins: win.gutter
            Layout.bottomMargin: 12 * win.u
            spacing: 18 * win.u
            RowLayout {
                spacing: 12 * win.u
                Rectangle {
                    implicitWidth: 46 * win.u
                    implicitHeight: implicitWidth
                    radius: 12 * win.u
                    color: win.accent
                    Glyph {
                        anchors.centerIn: parent
                        width: parent.width * .72
                        height: width
                        symbol: "notebook"
                        ink: "white"
                    }
                }
                Copy {
                    Layout.fillWidth: true
                    text: "Notebooks"
                    font.pixelSize: Math.round(31 * win.u)
                    font.bold: true
                    font.letterSpacing: -0.8 * win.u
                }
                TouchButton {
                    visible: !win.compact
                    text: "Open PDF"
                    symbol: "pdf"
                    enabled: !drive.busy && !win.selecting
                    onClicked: pdfImport.open()
                }
                TouchButton {
                    objectName: "newNotebook"
                    primary: true
                    symbol: "plus"
                    text: "New notebook"
                    visible: !win.compact
                    enabled: !drive.busy && !win.selecting
                    onClicked: workspace.create("Untitled", win.paper)
                }
            }
            RowLayout {
                visible: win.compact
                spacing: 10 * win.u
                TouchButton {
                    Layout.fillWidth: true
                    primary: true
                    symbol: "plus"
                    text: "New notebook"
                    enabled: !drive.busy && !win.selecting
                    onClicked: workspace.create("Untitled", win.paper)
                }
                TouchButton {
                    Layout.fillWidth: true
                    text: "Open PDF"
                    symbol: "pdf"
                    enabled: !drive.busy && !win.selecting
                    onClicked: pdfImport.open()
                }
            }
            Field {
                id: search
                objectName: "search"
                Layout.fillWidth: true
                leftPadding: 50 * win.u
                rightPadding: 50 * win.u
                placeholderText: "Search notebooks and sections"
                text: workspace.searchQuery
                maximumLength: 200
                enabled: !win.selecting
                onTextEdited: workspace.setSearch(text)
                Glyph {
                    x: 16 * win.u
                    anchors.verticalCenter: parent.verticalCenter
                    symbol: "search"
                    ink: win.muted
                    width: 23 * win.u
                    height: width
                }
                TouchButton {
                    anchors.right: parent.right
                    anchors.verticalCenter: parent.verticalCenter
                    visible: search.text !== ""
                    text: "Clear search"
                    symbol: "close"
                    iconOnly: true
                    quiet: true
                    onClicked: workspace.setSearch("")
                }
            }
            RowLayout {
                Layout.fillWidth: true
                Layout.fillHeight: true
                spacing: 18 * win.u
                ColumnLayout {
                    visible: !win.compact || win.showFolders
                    Layout.preferredWidth: win.compact ? -1 : 204 * win.u
                    Layout.fillWidth: win.compact
                    Layout.fillHeight: true
                    spacing: 6 * win.u
                    RowLayout {
                        Copy {
                            Layout.fillWidth: true
                            text: "Folders"
                            font.bold: true
                            font.pixelSize: Math.round(20 * win.u)
                        }
                        TouchButton {
                            text: "New folder"
                            objectName: "newFolder"
                            symbol: "plus"
                            quiet: true
                            iconOnly: true
                            enabled: !drive.busy && !win.selecting
                            onClicked: {
                                folderDialog.folderTarget = "";
                                folderName.clear();
                                folderDialog.open();
                            }
                        }
                        TouchButton {
                            visible: win.compact
                            text: "Close folders"
                            symbol: "close"
                            iconOnly: true
                            quiet: true
                            onClicked: win.showFolders = false
                        }
                    }
                    Line {}
                    ListView {
                        id: folders
                        Layout.fillWidth: true
                        Layout.fillHeight: true
                        clip: true
                        spacing: 4 * win.u
                        boundsBehavior: Flickable.StopAtBounds
                        model: win.editing ? [] : [
                            {
                                name: "Unfiled",
                                id: "",
                                locked: false
                            }
                        ].concat(win.manual(workspace.folders.slice().sort((a, b) => a.name.localeCompare(b.name)), "folders"))
                        ScrollIndicator.vertical: ScrollIndicator {}
                        delegate: TouchButton {
                            required property var modelData
                            id: folderEntry
                            width: folders.width
                            rightPadding: 39 * win.u
                            OrderGrip {
                                anchors.right: parent.right
                                anchors.verticalCenter: parent.verticalCenter
                                visible: itemId !== ""
                                objectName: "reorderFolder_" + folderEntry.modelData.name
                                itemId: folderEntry.modelData.id
                                view: folders
                                folder: true
                            }
                            height: 54 * win.u
                            text: modelData.name
                            symbol: modelData.locked ? "lock" : "folder"
                            quiet: true
                            leftAligned: true
                            selected: !win.searching && workspace.selectedFolder === modelData.id
                            enabled: !drive.busy && !win.selecting
                            objectName: "folder_" + modelData.name
                            onClicked: win.chooseFolder(modelData)
                            onPressAndHold: {
                                if (modelData.id === "" || modelData.locked)
                                    return;
                                win.showFolderMenu(modelData.id, modelData.name, mapToItem(win.contentItem, pressX, pressY));
                            }
                        }
                    }
                    TouchButton {
                        visible: workspace.selectedFolder !== "" && !win.searching
                        enabled: !drive.busy && !win.selecting
                        text: "Rename folder"
                        symbol: "pen"
                        quiet: true
                        onClicked: win.renameFolder(workspace.selectedFolder, win.folderNameText)
                    }
                    TouchButton {
                        visible: workspace.selectedFolder !== "" && !win.searching
                        enabled: !drive.busy && !win.selecting
                        text: "Copy or delete"
                        symbol: "more"
                        quiet: true
                        onClicked: win.showFolderMenu(workspace.selectedFolder, win.folderNameText, mapToItem(win.contentItem, pressX, pressY))
                    }
                    TouchButton {
                        objectName: "openTrash"
                        visible: workspace.trash.length > 0
                        enabled: !drive.busy && !win.selecting
                        text: "Trash"
                        symbol: "trash"
                        quiet: true
                        onClicked: trashDialog.open()
                    }
                }
                Rectangle {
                    visible: !win.compact
                    Layout.fillHeight: true
                    implicitWidth: Math.max(1, Math.round(win.u))
                    color: win.rule
                }
                ColumnLayout {
                    visible: !win.compact || !win.showFolders
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    spacing: 6 * win.u
                    RowLayout {
                        TouchButton {
                            visible: win.compact
                            enabled: !win.selecting
                            symbol: "folder"
                            text: "Folders"
                            iconOnly: true
                            quiet: true
                            onClicked: win.showFolders = true
                        }
                        Copy {
                            Layout.fillWidth: true
                            text: win.selecting ? win.selectedDocs.length + " selected" : win.searching ? "Search results" : win.folderNameText
                            font.bold: true
                            font.pixelSize: Math.round(20 * win.u)
                        }
                        TouchButton {
                            visible: win.selecting
                            enabled: win.selectedDocs.length > 0 && !drive.busy
                            text: "Move"
                            primary: true
                            onClicked: moveDialog.open()
                        }
                        TouchButton {
                            visible: !win.selecting && documents.count > 1
                            quiet: true
                            text: win.sortKey
                            symbol: "down"
                            onClicked: sortDialog.open()
                        }
                        TouchButton {
                            text: win.selecting ? "Cancel" : "Select"
                            quiet: true
                            enabled: !drive.busy && (documents.count || win.selecting)
                            onClicked: {
                                if (win.selecting)
                                    win.cancelSelection();
                                else
                                    win.selecting = true;
                            }
                        }
                    }
                    Line {}
                    Item {
                        Layout.fillWidth: true
                        Layout.fillHeight: true
                        ListView {
                            id: documents
                            anchors.fill: parent
                            clip: true
                            boundsBehavior: Flickable.StopAtBounds
                            model: win.editing ? [] : win.orderedDocuments(workspace.documents, win.sortKey)
                            ScrollIndicator.vertical: ScrollIndicator {}
                            delegate: AbstractButton {
                                id: doc
                                required property var modelData
                                readonly property bool chosen: win.selectedDocs.indexOf(modelData.id) !== -1
                                readonly property int pageCount: modelData.pages?.length || 0
                                width: documents.width
                                height: 88 * win.u
                                enabled: !drive.busy && (!win.selecting || !modelData.course)
                                onClicked: win.openDocument(modelData)
                                background: Rectangle {
                                    radius: 10 * win.u
                                    color: doc.chosen || doc.pressed || doc.visualFocus ? win.tint : "transparent"
                                }
                                contentItem: RowLayout {
                                    spacing: 14 * win.u
                                    OrderGrip {
                                        visible: !win.selecting
                                        view: documents
                                        objectName: "reorderDoc_" + doc.modelData.title
                                        itemId: doc.modelData.id
                                    }
                                    Rectangle {
                                        Layout.leftMargin: 6 * win.u
                                        implicitWidth: 45 * win.u
                                        implicitHeight: 52 * win.u
                                        radius: 8 * win.u
                                        color: doc.modelData.type === "pdf" ? "#ffffff" : win.tint
                                        border.color: doc.modelData.type === "pdf" ? win.rule : "transparent"
                                        Glyph {
                                            anchors.centerIn: parent
                                            width: 28 * win.u
                                            height: width
                                            symbol: doc.modelData.type === "pdf" ? "pdf" : "notebook"
                                            ink: win.accent
                                        }
                                    }
                                    ColumnLayout {
                                        Layout.fillWidth: true
                                        spacing: 5 * win.u
                                        Copy {
                                            Layout.fillWidth: true
                                            text: doc.modelData.title
                                            font.pixelSize: Math.round(18 * win.u)
                                            font.weight: Font.DemiBold
                                        }
                                        Copy {
                                            Layout.fillWidth: true
                                            color: win.muted
                                            font.pixelSize: Math.round(15 * win.u)
                                            text: (doc.modelData.type === "pdf" ? "PDF" : doc.modelData.course ? "Course" : "Notebook") + (doc.pageCount ? "   ·   " + doc.pageCount + (doc.pageCount === 1 ? " page" : " pages") : "") + (doc.modelData.readOnly ? "   ·   Read only" : "")
                                        }
                                    }
                                    Rectangle {
                                        visible: win.selecting
                                        Layout.rightMargin: 10 * win.u
                                        implicitHeight: 26 * win.u
                                        implicitWidth: implicitHeight
                                        radius: 6 * win.u
                                        color: doc.chosen ? win.accent : "transparent"
                                        border.color: doc.enabled ? win.ink : win.rule
                                        Glyph {
                                            visible: doc.chosen
                                            anchors.centerIn: parent
                                            width: 20 * win.u
                                            height: width
                                            symbol: "check"
                                            ink: "white"
                                        }
                                    }
                                    TouchButton {
                                        visible: !win.selecting && !doc.modelData.course
                                        objectName: "trash_" + doc.modelData.title
                                        text: "Move " + doc.modelData.title + " to Trash"
                                        symbol: "close"
                                        iconOnly: true
                                        quiet: true
                                        onClicked: win.trashNotebook(doc.modelData.id)
                                    }
                                }
                            }
                        }
                        Column {
                            visible: documents.count === 0
                            anchors.centerIn: parent
                            width: parent.width
                            spacing: 12 * win.u
                            Glyph {
                                anchors.horizontalCenter: parent.horizontalCenter
                                symbol: win.searching ? "search" : "notebook"
                                ink: win.accent
                                weight: 1.25
                                width: 60 * win.u
                                height: width
                            }
                            Copy {
                                width: parent.width
                                text: win.searching ? "No matching notebooks" : workspace.selectedFolder ? "This folder is empty" : "A place for your thoughts."
                                font.bold: true
                                font.pixelSize: Math.round(22 * win.u)
                                wrapMode: Text.Wrap
                                horizontalAlignment: Text.AlignHCenter
                            }
                            Copy {
                                width: parent.width
                                text: win.searching ? "Try a different title or section." : "Create a notebook or open a PDF to get started."
                                color: win.muted
                                wrapMode: Text.Wrap
                                horizontalAlignment: Text.AlignHCenter
                            }
                        }
                    }
                }
            }
            Line {}
            RowLayout {
                spacing: 6 * win.u
                Glyph {
                    visible: drive.configured
                    symbol: "cloud"
                    ink: win.muted
                    implicitWidth: 24 * win.u
                    implicitHeight: implicitWidth
                }
                Copy {
                    Layout.fillWidth: true
                    color: win.muted
                    text: win.updateNotice || (drive.configured && drive.status ? drive.status : "On this device")
                    wrapMode: Text.Wrap
                    font.pixelSize: Math.round(15 * win.u)
                }
                TouchButton {
                    objectName: "pinSettings"
                    text: "PIN"
                    symbol: "lock"
                    iconOnly: win.compact
                    quiet: true
                    onClicked: screenLock.settings()
                }
                TouchButton {
                    objectName: "accountsButton"
                    text: "Accounts"
                    symbol: "account"
                    iconOnly: win.compact
                    quiet: true
                    onClicked: accounts.open()
                }
                TouchButton {
                    visible: penInput.available && penInput.calibrated
                    quiet: true
                    text: "Calibrate Marker"
                    iconOnly: win.compact || drive.configured
                    symbol: "pen"
                    onClicked: penInput.beginCalibration()
                }
                TouchButton {
                    visible: Qt.application.arguments.includes("--usb-updates")
                    enabled: !drive.busy
                    quiet: true
                    text: "Update"
                    onClicked: Qt.exit(42)
                }
                TouchButton {
                    enabled: !drive.busy
                    text: "Exit"
                    symbol: "exit"
                    iconOnly: win.compact
                    quiet: true
                    onClicked: Qt.quit()
                }
            }
        }
        ColumnLayout {
            visible: win.editing
            Layout.fillWidth: true
            Layout.fillHeight: true
            spacing: 0
            RowLayout {
                id: toolbar
                objectName: "editorToolbar"
                visible: !win.focusMode
                Layout.fillWidth: true
                Layout.leftMargin: 4 * win.u
                Layout.rightMargin: 4 * win.u
                spacing: win.compact ? Math.floor(Math.max(0, (win.width - 428 * win.u) / 9)) : 3 * win.u
                ToolKey {
                    objectName: "library"
                    text: "Library"
                    symbol: "back"
                    onClicked: workspace.open("")
                }
                TouchButton {
                    objectName: "documentMenu"
                    text: win.compact ? "Notebook options" : workspace.title
                    quiet: true
                    leftAligned: true
                    symbol: win.compact ? "more" : ""
                    iconOnly: win.compact
                    Layout.fillWidth: !win.compact
                    Layout.minimumWidth: 0
                    implicitWidth: win.compact ? Math.floor(Math.min(42 * win.u, (win.width - 10 * win.u) / 10)) : 100 * win.u
                    onClicked: {
                        titleField.text = workspace.title;
                        documentDialog.open();
                    }
                }
                Repeater {
                    model: [["pen", "Pen"], ["highlighter", "Marker"], ["erase", "Eraser"]]
                    ToolKey {
                        required property var modelData
                        objectName: modelData[0]
                        readonly property bool pencil: modelData[0] === "pen" && win.writingTool === "pencil"
                        symbol: pencil ? "pencil" : modelData[0]
                        text: pencil ? "Pencil" : modelData[1]
                        selected: win.tool === symbol
                        enabled: win.canWrite
                        onClicked: {
                            win.tab = "Draw";
                            if (modelData[0] === "pen" && selected) {
                                win.paletteOpen = !win.paletteOpen;
                                return;
                            }
                            win.tool = symbol;
                            win.paletteOpen = false;
                        }
                    }
                }
                ToolKey {
                    objectName: "palette"
                    text: "Ink colour"
                    enabled: win.canWrite && win.tool !== "erase"
                    selected: win.paletteOpen
                    onClicked: {
                        win.tab = "Draw";
                        win.paletteOpen = !win.paletteOpen;
                    }
                    contentItem: Item {
                        Rectangle {
                            anchors.centerIn: parent
                            width: 22 * win.u
                            height: width
                            radius: width / 2
                            color: parent.parent.enabled ? win.inkColor : "transparent"
                            border.color: win.ink
                        }
                    }
                }
                ToolKey {
                    text: "Undo"
                    symbol: "undo"
                    enabled: win.canWrite
                    onClicked: workspace.undo(win.selectedPage)
                }
                ToolKey {
                    objectName: "tabInsert"
                    text: "Insert"
                    symbol: "plus"
                    selected: win.tab === "Insert"
                    enabled: win.canWrite
                    onClicked: win.togglePanel("Insert")
                }
                TouchButton {
                    id: pageButton
                    objectName: "tabPage"
                    symbol: "pages"
                    text: win.compact ? "Page" : win.pageNumber + " / " + pageModel.count
                    selected: win.tab === "Page"
                    quiet: true
                    iconOnly: win.compact
                    implicitWidth: win.compact ? Math.floor(Math.min(42 * win.u, (win.width - 10 * win.u) / 10)) : Math.max(90 * win.u, pageText.advanceWidth + 54 * win.u)
                    TextMetrics {
                        id: pageText
                        text: pageButton.text
                        font: pageButton.font
                    }
                    onClicked: win.togglePanel("Page")
                }
                ToolKey {
                    objectName: "hideTools"
                    text: "Hide toolbar"
                    symbol: "expand"
                    onClicked: {
                        win.tab = "Draw";
                        win.paletteOpen = false;
                        win.focusMode = true;
                    }
                }
            }
            RowLayout {
                visible: win.tab === "Insert" && !win.focusMode
                Layout.alignment: Qt.AlignHCenter
                spacing: 5 * win.u
                TouchButton {
                    objectName: "typeNote"
                    text: "Text"
                    symbol: "type"
                    quiet: true
                    enabled: win.canWrite
                    onClicked: {
                        win.tab = "Draw";
                        typeDialog.objectId = "";
                        typeDialog.notes = workspace.pageObjects(win.selectedPage).filter(o => o.kind === "text");
                        typed.clear();
                        typeDialog.open();
                    }
                }
                TouchButton {
                    text: "Image"
                    symbol: "image"
                    quiet: true
                    enabled: win.canWrite
                    onClicked: {
                        win.tab = "Draw";
                        imageImport.open();
                    }
                }
                TouchButton {
                    text: "Meeting"
                    symbol: "meeting"
                    quiet: true
                    visible: !workspace.isPdf && !workspace.isCourse
                    enabled: win.canWrite
                    onClicked: {
                        win.tab = "Draw";
                        const ids = workspace.pages.map(p => p.id);
                        workspace.addMeeting(win.selectedPage);
                        const added = workspace.pages.findIndex(p => !ids.includes(p.id));
                        if (added >= 0)
                            Qt.callLater(win.goToPage, added);
                    }
                }
            }
            GridLayout {
                visible: win.tab === "Page" && !win.focusMode
                columns: win.compact ? 1 : 3
                rowSpacing: 0
                columnSpacing: 4 * win.u
                Layout.fillWidth: true
                RowLayout {
                    Layout.fillWidth: true
                    spacing: 2 * win.u
                    ToolKey {
                        symbol: "back"
                        text: "Previous page"
                        enabled: win.pageNumber > 1
                        onClicked: win.goToPage(win.pageNumber - 2)
                    }
                    Copy {
                        text: win.pageNumber + " / " + pageModel.count
                        visible: win.compact || workspace.isPdf
                        Layout.fillWidth: true
                        horizontalAlignment: Text.AlignHCenter
                    }
                    ToolKey {
                        symbol: "next"
                        text: "Next page"
                        enabled: win.pageNumber < pageModel.count
                        onClicked: win.goToPage(win.pageNumber)
                    }
                    Item {
                        Layout.fillWidth: true
                        visible: !win.compact
                    }
                    TouchButton {
                        visible: win.compact
                        text: "Export PDF"
                        symbol: "export"
                        quiet: true
                        onClicked: {
                            win.tab = "Draw";
                            pdfExport.open();
                        }
                    }
                }
                RowLayout {
                    visible: win.tab === "Page" && !win.focusMode && !workspace.isPdf
                    Layout.alignment: Qt.AlignHCenter
                    spacing: 4 * win.u
                    Repeater {
                        model: [["blank", "Plain"], ["ruled", "Ruled"], ["grid", "Grid"], ["dot", "Dots"]]
                        TouchButton {
                            required property var modelData
                            objectName: "paper" + modelData[0]
                            quiet: true
                            selected: win.currentPage?.templateName === modelData[0]
                            text: modelData[1]
                            enabled: win.canWrite
                            onClicked: {
                                win.paper = modelData[0];
                                workspace.changePaper(win.selectedPage, win.paper);
                                win.tab = "Draw";
                            }
                        }
                    }
                }
                TouchButton {
                    visible: !win.compact
                    text: "Export PDF"
                    symbol: "export"
                    quiet: true
                    onClicked: {
                        win.tab = "Draw";
                        pdfExport.open();
                    }
                }
            }
            RowLayout {
                visible: win.paletteOpen && (win.tool === "pen" || win.tool === "pencil")
                Layout.fillWidth: true
                Layout.leftMargin: 6 * win.u
                Layout.rightMargin: 6 * win.u
                Repeater {
                    model: [["pen", "Pen"], ["pencil", "Pencil"]]
                    TouchButton {
                        required property var modelData
                        objectName: "choose_" + modelData[0]
                        Layout.fillWidth: true
                        symbol: modelData[0]
                        text: modelData[1]
                        quiet: true
                        selected: win.tool === modelData[0]
                        enabled: win.canWrite
                        onClicked: {
                            win.writingTool = modelData[0];
                            win.tool = win.writingTool;
                            win.paletteOpen = false;
                        }
                    }
                }
            }
            RowLayout {
                visible: win.paletteOpen && win.tool !== "erase"
                Layout.fillWidth: true
                Layout.margins: 6 * win.u
                spacing: 1
                Repeater {
                    model: win.swatches
                    AbstractButton {
                        id: swatch
                        required property var modelData
                        Layout.fillWidth: true
                        implicitHeight: 64 * win.u
                        enabled: win.canWrite
                        onClicked: {
                            if (win.tool === "highlighter")
                                win.markerColor = modelData[1];
                            else
                                win.penColor = modelData[1];
                            win.paletteOpen = false;
                        }
                        background: Rectangle {
                            radius: 9 * win.u
                            color: swatch.pressed || win.inkColor.toString() === swatch.modelData[1] ? win.tint : "transparent"
                        }
                        contentItem: Column {
                            spacing: 4 * win.u
                            Rectangle {
                                anchors.horizontalCenter: parent.horizontalCenter
                                width: 31 * win.u
                                height: width
                                radius: width / 2
                                color: swatch.modelData[1]
                                border.color: win.ink
                                Glyph {
                                    visible: win.inkColor.toString() === swatch.modelData[1]
                                    anchors.centerIn: parent
                                    width: 22 * win.u
                                    height: width
                                    symbol: "check"
                                    weight: 3
                                    ink: ["Yellow", "Green"].includes(swatch.modelData[0]) ? "black" : "white"
                                }
                            }
                            Copy {
                                anchors.horizontalCenter: parent.horizontalCenter
                                text: swatch.modelData[0]
                                font.pixelSize: Math.round(15 * win.u)
                            }
                        }
                    }
                }
            }
            RowLayout {
                objectName: "lineWidths"
                visible: win.paletteOpen && win.tool !== "erase"
                Layout.fillWidth: true
                Layout.margins: 6 * win.u
                Layout.topMargin: 0
                spacing: 1
                Repeater {
                    model: 8
                    AbstractButton {
                        id: widthKey
                        required property int index
                        objectName: "width_" + index
                        Layout.fillWidth: true
                        implicitHeight: 54 * win.u
                        enabled: win.canWrite
                        onClicked: {
                            win.setLineStep(index);
                            win.paletteOpen = false;
                        }
                        background: Rectangle {
                            radius: 9 * win.u
                            color: widthKey.pressed || win.lineStep === widthKey.index ? win.tint : "transparent"
                            border.color: win.lineStep === widthKey.index ? win.accent : "transparent"
                            border.width: Math.max(1, Math.round(2 * win.u))
                        }
                        contentItem: Item {
                            Rectangle {
                                anchors.centerIn: parent
                                width: Math.min(parent.width * .7, 46 * win.u)
                                // As thick as it will be on the page. The marker gets thicker than this row is high, so its samples only compare.
                                height: win.tool === "highlighter" ? parent.height * .78 * (widthKey.index + 1.5) / 8.5 : Math.max(1, Math.min(parent.height * .72, 1.92 * win.lineFactor(widthKey.index) * pages.width / 595.28))
                                radius: Math.min(width, height) / 2
                                color: win.inkColor
                                opacity: win.tool === "highlighter" ? .45 : 1
                            }
                        }
                    }
                }
            }
            Line {
                visible: !win.focusMode
            }
            ListView {
                id: pages
                objectName: "pages"
                Layout.fillWidth: true
                Layout.fillHeight: true
                clip: true
                spacing: 12
                cacheBuffer: 0
                interactive: !win.penDown && !penInput.inProximity && !win.spacing
                // Let go while moving, the paper goes on and slows down, also after a quick flick over several pages.
                flickDeceleration: 1500 * win.u
                maximumFlickVelocity: 5000 * win.u
                model: pageModel
                // One finger turns a single page horizontally. The ListView retains
                // vertical scrolling. Never turn pages on a cancelled drag or pen stroke.
                DragHandler {
                    target: null
                    acceptedDevices: PointerDevice.TouchScreen
                    enabled: pages.interactive && win.editing
                    yAxis.enabled: false
                    property int startIndex: -1
                    property string documentId: ""
                    onGrabChanged: function (transition, point) {
                        if (transition === PointerDevice.GrabExclusive) {
                            startIndex = win.pageNumber - 1;
                            documentId = workspace.active;
                        } else if (transition === PointerDevice.CancelGrabExclusive) {
                            startIndex = -1;
                        } else if (transition === PointerDevice.UngrabExclusive) {
                            const index = startIndex;
                            startIndex = -1;
                            const dx = point.scenePosition.x - point.scenePressPosition.x;
                            const dy = point.scenePosition.y - point.scenePressPosition.y;
                            if (!enabled || index < 0 || documentId !== workspace.active ||
                                    Math.abs(dx) < Math.max(42 * win.u, pages.width * 0.12) ||
                                    Math.abs(dx) < 1.6 * Math.abs(dy))
                                return;
                            const next = index + (dx < 0 ? 1 : -1);
                            if (next === pageModel.count && !workspace.isPdf && win.canWrite)
                                workspace.grow(pageModel.get(index).pageId);
                            pages.forceLayout();
                            win.goToPage(next);
                        }
                    }
                }
                onContentYChanged: {
                    if (draggingVertically && contentY > originY && !workspace.isPdf && count > 0 && contentY + height > contentHeight - height * .23)
                        workspace.grow(pageModel.get(count - 1).pageId);
                    let i = indexAt(width / 2, contentY + height / 2);
                    if (i >= 0 && i < pageModel.count)
                        win.selectedPage = pageModel.get(i).pageId;
                }
                onCountChanged: if (count && win.selectedPage === "")
                    win.selectedPage = workspace.pages[0].id
                delegate: Item {
                    id: pageItem
                    required property string pageId
                    required property string templateName
                    required property real paperWidth
                    required property real paperHeight
                    required property string paperJson
                    property alias inkTarget: canvas
                    property var meetings: workspace.meetingBlocks(pageId)
                    width: pages.width
                    height: canvas.height + 4
                    // A meeting stands where it was put: the page is cut there and goes on below it.
                    function place() {
                        const cuts = [];
                        let above = 0;
                        for (let i = 0; i < cards.count; i++) {
                            const card = cards.itemAt(i);
                            if (!card)
                                return;
                            card.y = card.modelData.y * canvas.sheet + above;
                            above += card.height;
                            cuts.push({
                                y: card.modelData.y,
                                h: card.height
                            });
                        }
                        canvas.gaps = cuts;
                    }
                    Item {
                        id: pageColumn
                        width: parent.width
                        height: canvas.height
                        InkCanvas {
                            id: canvas
                            objectName: "inkCanvas"
                            width: pageColumn.width
                            readonly property real sheet: width * pageItem.paperHeight / pageItem.paperWidth
                            height: sheet + gapHeight
                            onSheetChanged: pageItem.place()
                            tool: win.tool
                            color: win.inkColor
                            widthFactor: win.lineFactor(win.lineStep)
                            paper: pageItem.templateName
                            paperWidth: pageItem.paperWidth
                            paperHeight: pageItem.paperHeight
                            paperMeta: JSON.parse(pageItem.paperJson)
                            editable: workspace.editable
                            mouseDrawing: win.desktopProbe
                            rawInput: penInput.available
                            function refresh() {
                                strokes = workspace.strokes(pageItem.pageId);
                                objects = workspace.pageObjects(pageItem.pageId);
                            }
                            Component.onCompleted: {
                                refresh();
                                if (workspace.isPdf)
                                    backgroundImage = workspace.pdfImage(pageItem.pageId, width, sheet);
                            }
                            onStrokeFinished: function (stroke) {
                                win.selectedPage = pageItem.pageId;
                                workspace.addStroke(pageItem.pageId, stroke);
                            }
                            onErasureFinished: function (ids) {
                                win.selectedPage = pageItem.pageId;
                                workspace.erase(pageItem.pageId, ids);
                            }
                            Connections {
                                target: workspace
                                function onStrokeAppended(page, stroke) {
                                    if (page === pageItem.pageId)
                                        canvas.appendStroke(stroke);
                                }
                                function onInkChanged(page) {
                                    if (page === pageItem.pageId)
                                        canvas.strokes = workspace.strokes(page);
                                }
                                function onChanged() {
                                    canvas.refresh();
                                    // Made anew only when something in it changed: what is unfolded stays so.
                                    const now = workspace.meetingBlocks(pageItem.pageId);
                                    if (JSON.stringify(now) !== JSON.stringify(pageItem.meetings))
                                        pageItem.meetings = now;
                                }
                            }
                            // Hold a finger on empty paper, then drag: down for room, up to close what is empty. Nothing moves
                            // until it is let go; a band shows how much, which suits the paper screen.
                            Item {
                                id: gap
                                objectName: "gap_" + pageItem.pageId
                                property bool on: false
                                property var at: ({})
                                property real from: 0
                                property int rows: 0
                                readonly property bool blocked: win.penDown || penInput.inProximity
                                onBlockedChanged: if (blocked) stop()
                                function stop() {
                                    held.stop();
                                    if (!on)
                                        return;
                                    on = false;
                                    rows = 0;
                                    win.spacing = false;
                                }
                                function begin(y) {
                                    if (blocked || pages.moving || !workspace.editable || workspace.isPdf || canvas.inGap(y))
                                        return;
                                    const found = workspace.spaceAt(pageItem.pageId, canvas.toSheet(y) / canvas.sheet);
                                    if (found.row === undefined)
                                        return;
                                    at = found;
                                    from = canvas.toSheet(y);
                                    rows = 0;
                                    on = true;
                                    win.spacing = true;
                                    win.selectedPage = pageItem.pageId;
                                }
                                function move(y) {
                                    const most = Math.floor(.9 / at.row);
                                    rows = Math.max(-Math.min(at.up, most), Math.min(most, Math.round((canvas.toSheet(y) - from) / (at.row * canvas.sheet))));
                                }
                                function finish() {
                                    const n = rows, line = at.line;
                                    stop();
                                    if (n)
                                        workspace.space(pageItem.pageId, line, n);
                                }
                                visible: on
                                x: 0
                                width: canvas.width
                                y: on ? canvas.fromSheet((rows < 0 ? at.edge + rows * at.row : at.line) * canvas.sheet) : 0
                                height: on ? Math.max(3, Math.abs(rows) * at.row * canvas.sheet) : 0
                                Rectangle {
                                    anchors.fill: parent
                                    color: win.tint
                                    border.color: win.accent
                                    border.width: Math.max(2, Math.round(2 * win.u))
                                }
                                Copy {
                                    anchors.centerIn: parent
                                    visible: Math.abs(gap.rows) > 1
                                    text: gap.rows > 0 ? "+ " + gap.rows + " lines" : "− " + -gap.rows + " lines"
                                    font.bold: true
                                }
                            }
                            Timer {
                                id: held
                                interval: 420
                                onTriggered: if (finger.active) gap.begin(finger.point.position.y)
                            }
                            PointHandler {
                                id: finger
                                acceptedDevices: PointerDevice.TouchScreen
                                enabled: workspace.editable && !workspace.isPdf
                                onActiveChanged: {
                                    if (active && !gap.blocked)
                                        held.restart();
                                    else if (!active) {
                                        held.stop();
                                        if (gap.on)
                                            gap.finish();
                                    }
                                }
                                onPointChanged: {
                                    if (!active)
                                        return;
                                    if (gap.on)
                                        gap.move(point.position.y);
                                    else if (Math.hypot(point.position.x - point.pressPosition.x, point.position.y - point.pressPosition.y) > 10 * win.u)
                                        held.stop();
                                }
                            }
                            PointHandler {
                                id: stylus
                                acceptedDevices: PointerDevice.Stylus | PointerDevice.Airbrush | PointerDevice.Puck
                                enabled: workspace.editable && !penInput.available
                                onActiveChanged: {
                                    win.penDown = active;
                                    if (active) {
                                        win.selectedPage = pageItem.pageId;
                                        canvas.beginStylus(point.position, point.pressure);
                                    } else
                                        canvas.endStylus();
                                }
                                onPointChanged: if (active)
                                    canvas.moveStylus(point.position, point.pressure)
                            }
                        }
                        Repeater {
                            id: cards
                            onItemAdded: Qt.callLater(pageItem.place)
                            onItemRemoved: Qt.callLater(pageItem.place)
                            model: pageItem.meetings
                            delegate: Frame {
                                required property var modelData
                                objectName: "meetingCard"
                                width: pageColumn.width
                                onHeightChanged: pageItem.place()
                                ColumnLayout {
                                    width: parent.width
                                    Copy {
                                        text: modelData.title
                                        font.bold: true
                                        font.pixelSize: Math.round(23 * win.u)
                                        Layout.fillWidth: true
                                        wrapMode: Text.Wrap
                                    }
                                    Copy {
                                        text: modelData.participants
                                        visible: text !== ""
                                        Layout.fillWidth: true
                                        wrapMode: Text.Wrap
                                    }
                                    Copy {
                                        color: win.muted
                                        text: "Record and process on your connected phone or desktop."
                                        Layout.fillWidth: true
                                        wrapMode: Text.Wrap
                                    }
                                    TouchButton {
                                        id: summary
                                        text: "Summary"
                                        symbol: checked ? "down" : "next"
                                        leftAligned: true
                                        quiet: true
                                        checkable: true
                                        checked: false
                                        Layout.fillWidth: true
                                    }
                                    ColumnLayout {
                                        visible: summary.checked
                                        Layout.fillWidth: true
                                        Repeater {
                                            model: [["Key points", modelData.keyPoints], ["Action items", modelData.actions]]
                                            delegate: ColumnLayout {
                                                required property var modelData
                                                Layout.fillWidth: true
                                                Copy {
                                                    text: modelData[0]
                                                    font.bold: true
                                                }
                                                Copy {
                                                    text: modelData[1].length ? modelData[1].map(x => "• " + x).join("\n") : "None yet."
                                                    Layout.fillWidth: true
                                                    wrapMode: Text.Wrap
                                                }
                                            }
                                        }
                                    }
                                    TouchButton {
                                        id: transcript
                                        text: "Transcript"
                                        symbol: checked ? "down" : "next"
                                        leftAligned: true
                                        quiet: true
                                        checkable: true
                                        checked: false
                                        Layout.fillWidth: true
                                    }
                                    Copy {
                                        visible: transcript.checked
                                        text: modelData.transcript.length ? modelData.transcript.join("\n\n") : "Transcript appears after processing."
                                        Layout.fillWidth: true
                                        wrapMode: Text.Wrap
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        Rectangle {
            Layout.fillWidth: true
            Layout.preferredHeight: Math.max(60 * win.u, errorRow.implicitHeight + 16 * win.u)
            visible: workspace.error !== ""
            color: "#dedede"
            RowLayout {
                id: errorRow
                anchors.fill: parent
                anchors.margins: 8 * win.u
                Copy {
                    text: workspace.error
                    Layout.fillWidth: true
                    wrapMode: Text.Wrap
                }
                TouchButton {
                    text: "Dismiss"
                    onClicked: workspace.clearError()
                }
            }
        }
    }
    ToolKey {
        id: restoreTools
        objectName: "showTools"
        anchors.top: parent.top
        anchors.right: parent.right
        anchors.margins: 4 * win.u
        visible: win.editing && win.focusMode
        text: "Show toolbar"
        symbol: "down"
        background: Rectangle {
            radius: 10 * win.u
            color: win.panel
            border.color: win.rule
        }
        onClicked: win.focusMode = false
    }
    Welcome {
        id: welcome
        objectName: "welcome"
        anchors.fill: parent
        z: 90
        visible: false
        unit: win.u
        kinds: visible ? workspace.workspaces() : []
        art: visible ? workspace.welcomeArt() : []
        canSignIn: drive.configured
        verificationUrl: drive.verificationUrl
        userCode: drive.code
        onSignIn: {
            message = "";
            asking = true;
            drive.connectDrive();
        }
        onStopSignIn: {
            asking = false;
            drive.cancelSync();
        }
        onChosen: persona => {
            if (asking) {
                asking = false;
                drive.cancelSync();
            }
            working = true;
            if (workspace.startWith(persona)) {
                visible = false;
                win.updateNotice = "Your notebooks are ready.";
                drive.sync();
            } else {
                message = workspace.error;
                workspace.clearError();
            }
            working = false;
        }
    }
    Rectangle {
        anchors.fill: parent
        z: 100
        visible: penInput.available && !penInput.calibrated
        color: "#faf9f6"
        property var positions: [[.15, .17], [.85, .17], [.15, .83], [.85, .83]]
        property int step: Math.min(3, penInput.calibrationStep)
        // Block taps through the overlay, but do not intercept the raw digitizer.
        MouseArea {
            anchors.fill: parent
        }
        Rectangle {
            x: parent.width * parent.positions[parent.step][0] - width / 2
            y: parent.height * parent.positions[parent.step][1] - height / 2
            width: 52
            height: 52
            radius: 26
            color: "transparent"
            border.color: "#352766"
            border.width: 4
            Rectangle {
                anchors.centerIn: parent
                width: 8
                height: 8
                radius: 4
                color: "#352766"
            }
        }
        Column {
            anchors.centerIn: parent
            width: parent.width * .7
            spacing: 16
            Label {
                width: parent.width
                text: "Calibrate your Marker"
                font.pixelSize: 28
                font.bold: true
                horizontalAlignment: Text.AlignHCenter
                wrapMode: Text.Wrap
            }
            Label {
                width: parent.width
                text: penInput.status + " (" + (penInput.calibrationStep + 1) + "/4)"
                font.pixelSize: 18
                horizontalAlignment: Text.AlignHCenter
                wrapMode: Text.Wrap
            }
            TouchButton {
                text: "Exit to reMarkable"
                anchors.horizontalCenter: parent.horizontalCenter
                onClicked: Qt.quit()
            }
        }
    }
}
