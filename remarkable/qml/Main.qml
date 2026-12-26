import QtQuick
import QtQuick.Window
import QtQuick.Controls
import QtQuick.Layouts
import SoM.Ink 1.0
Window {
 id: win
 visible: true
 width: 1000; height: 1400
 color: "#eeefed"
 title: "Society of Mind | Notebooks"
 property string tool: "pen"
 property color penColor: "#000000"
 property color markerColor: "#ffcc00"
 property color inkColor: tool==="highlighter"?markerColor:penColor
 property string paper: "ruled"
 property string selectedPage: ""
 property string currentNotebook: ""
 ListModel { id: pageModel }
 function refreshPages() {
   if(currentNotebook!==workspace.active) { currentNotebook=workspace.active; pageModel.clear(); selectedPage=""; pages.positionViewAtBeginning() }
   let p=workspace.pages
   for(let i=0;i<p.length;i++){
     const v={pageId:p[i].id,templateName:p[i].template||"blank",paperWidth:p[i].paper?p[i].paper.width:595.28,paperHeight:p[i].paper?p[i].paper.height:841.89}
     if(i>=pageModel.count) pageModel.append(v)
     else if(pageModel.get(i).pageId!==v.pageId||pageModel.get(i).templateName!==v.templateName||pageModel.get(i).paperWidth!==v.paperWidth||pageModel.get(i).paperHeight!==v.paperHeight) pageModel.set(i,v)
   }
   while(pageModel.count>p.length) pageModel.remove(pageModel.count-1)
   if(!selectedPage&&p.length) selectedPage=p[0].id
 }
 Connections { target: workspace; function onChanged(){ win.refreshPages() } }
 property bool desktopProbe: Qt.platform.os === "linux" && Qt.application.arguments.indexOf("--mouse-drawing") >= 0
 ColumnLayout {
  anchors.fill: parent; spacing: 0
  RowLayout {
   Layout.fillWidth: true; Layout.preferredHeight: 76
   Button { text: workspace.active ? "‹ Library" : "Notebooks"; onClicked: workspace.open("") }
   Label { Layout.fillWidth: true; text: workspace.active ? workspace.title : "Society of Mind"; font.pixelSize: 24; elide: Text.ElideRight }
   Button { visible: !workspace.active; enabled: !drive.busy; text: "+ Notebook"; onClicked: workspace.create("Untitled", win.paper) }
   Button { enabled: !drive.busy; text: "Exit"; onClicked: Qt.quit() }
  }
  RowLayout {
   Layout.fillWidth: true; visible: !workspace.active
   Label { text: drive.configured ? drive.status : "Local notebooks · Google device client not configured"; Layout.fillWidth: true; wrapMode: Text.Wrap }
   Button { visible: drive.configured && !drive.connected; enabled: !drive.busy; text: "Sign into Drive"; onClicked: drive.connectDrive() }
   Button { visible: drive.connected || drive.busy; text: drive.busy ? "Cancel" : "Disconnect"; onClicked: drive.disconnectDrive() }
   Button { visible: drive.connected; enabled: !drive.busy; text: "Sync"; onClicked: drive.sync() }
  }
  Label { Layout.fillWidth: true; visible: drive.code!==""; text: drive.verificationUrl+"  ·  "+drive.code; font.pixelSize: 27; wrapMode: Text.WrapAnywhere }
  StackLayout {
   Layout.fillWidth: true; Layout.fillHeight: true; currentIndex: workspace.active ? 1 : 0
   ListView {
    clip: true; model: workspace.documents
    delegate: Button { required property var modelData; width: ListView.view.width; enabled: !drive.busy; height: 88; text: modelData.title + (modelData.readOnly ? " (limited preview)" : ""); onClicked: workspace.open(modelData.id) }
   }
   ColumnLayout {
    spacing: 0
    Flow {
     Layout.fillWidth: true; Layout.preferredHeight: implicitHeight; spacing: 5
     Repeater {
      model: [["pen","Pen"],["highlighter","Marker"],["erase","Eraser"]]
      delegate: Button { required property var modelData; text: modelData[1]; checkable: true; checked: win.tool===modelData[0]; onClicked: win.tool=modelData[0] }
     }
     Repeater {
      model: ["#000000","#007aff","#34c759","#ffcc00","#ff3b30","#af52de"]
      delegate: Rectangle { required property string modelData; width: 48; height: 48; color: modelData; border.color: "#111111"; border.width: win.inkColor.toString()===modelData?5:1
       TapHandler { onTapped: { if(win.tool==="highlighter") win.markerColor=modelData; else win.penColor=modelData } } }
     }
     Button { text: "Undo"; enabled: win.selectedPage!==""; onClicked: workspace.undo(win.selectedPage) }
     Repeater {
      model: [["blank","Plain"],["ruled","Ruled"],["grid","Grid"],["dot","Dots"]]
      delegate: Button { required property var modelData; text: modelData[1]; onClicked: { win.paper=modelData[0]; workspace.changePaper(win.selectedPage,win.paper) } }
     }
    }
    TextField { Layout.fillWidth: true; placeholderText: "Notebook name"; text: workspace.title; onEditingFinished: workspace.rename(text) }
    ListView {
     id: pages
     Layout.fillWidth: true; Layout.fillHeight: true
     clip: true; spacing: 12; cacheBuffer: 0
     model: pageModel
     onContentYChanged: {
      if(moving && count>0 && contentY+height>contentHeight-height*.23) {
       const last=workspace.pages[workspace.pages.length-1]
       if(last) workspace.grow(last.id)
      }
      let i=indexAt(width/2,contentY+height/2)
      if(i>=0 && workspace.pages[i]) win.selectedPage=workspace.pages[i].id
     }
     onCountChanged: if(count && win.selectedPage==="") win.selectedPage=workspace.pages[0].id
     delegate: Item {
      required property string pageId
      required property string templateName
      required property real paperWidth
      required property real paperHeight
      width: pages.width
      height: width*paperHeight/paperWidth
      InkCanvas {
       id: canvas
       anchors.fill: parent
       tool: win.tool; color: win.inkColor; paper: templateName
       paperWidth: parent.paperWidth
       paperHeight: parent.paperHeight
       mouseDrawing: win.desktopProbe
       Component.onCompleted: strokes=workspace.strokes(pageId)
       onStrokeFinished: function(stroke) { win.selectedPage=pageId; workspace.addStroke(pageId,stroke) }
       onErasureFinished: function(ids) { win.selectedPage=pageId; workspace.erase(pageId,ids) }
       Connections { target: workspace; function onInkChanged(page) { if(page===pageId) canvas.strokes=workspace.strokes(page) } }
      }
     }
    }
   }
  }
  Rectangle {
   Layout.fillWidth: true; Layout.preferredHeight: workspace.error ? 65 : 0; visible: workspace.error!==""
   color: "#dedede"
   RowLayout { anchors.fill: parent; Label { text: workspace.error; Layout.fillWidth: true; wrapMode: Text.Wrap } Button { text: "Dismiss"; onClicked: workspace.clearError() } }
  }
 }
}
