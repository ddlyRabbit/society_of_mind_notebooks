import QtQuick
import QtQuick.Window
import QtQuick.Controls
import QtQuick.Layouts
import QtQuick.Dialogs
import SoM.Ink 1.0
Window {
 id: win
 component TouchButton: Button {
  implicitWidth: Math.max(76,contentItem.implicitWidth+24)
  implicitHeight: 44
  font.pixelSize: 16
  padding: 10
  contentItem: Text { text: parent.text; font: parent.font; color: parent.enabled ? "#202025" : "#83838b"; horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter; elide: Text.ElideRight }
  background: Rectangle { radius: 5; color: parent.checked ? "#d7d4e9" : parent.pressed ? "#e5e4e3" : "#faf9f6"; border.color: parent.checked?"#62559b":"#b8b8bd";border.width:parent.checked?2:1 }
 }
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
 property bool penDown: false
 property var activeInk: null
 property bool controlPen: false
 property string savedPenTool: ""
 property point lastPen: Qt.point(0,0)
 function inkAt(normalized) {
   if(!workspace.active||!workspace.editable)return null
   let p=pages.contentItem.mapFromItem(win.contentItem,normalized.x*win.width,normalized.y*win.height)
   let i=pages.indexAt(p.x,p.y)
   if(i<0)return null
   let item=pages.itemAtIndex(i)
   if(!item||!item.inkTarget)return null
   let canvas=item.inkTarget
   let local=canvas.mapFromItem(win.contentItem,normalized.x*win.width,normalized.y*win.height)
   if(local.x<0||local.y<0||local.x>canvas.width||local.y>canvas.height)return null
   return {canvas:canvas,local:local,page:item.pageId}
 }
 Connections {
   target:penInput
   function onPenPressed(normalized,pressure,eraser){
     win.lastPen=normalized
     let hit=win.inkAt(normalized)
     if(hit){win.controlPen=false;win.activeInk=hit.canvas;win.selectedPage=hit.page;win.penDown=true
       if(eraser){win.savedPenTool=win.tool;win.tool="erase"}
       hit.canvas.beginStylus(hit.local,pressure)
     }else{win.controlPen=true;penInput.mouseInApp(win,normalized,0)}
   }
   function onPenMoved(normalized,pressure){
     win.lastPen=normalized
     if(win.activeInk){let p=win.activeInk.mapFromItem(win.contentItem,normalized.x*win.width,normalized.y*win.height);win.activeInk.moveStylus(p,pressure)}
     else if(win.controlPen)penInput.mouseInApp(win,normalized,1)
   }
   function onPenReleased(){
     if(win.activeInk)win.activeInk.endStylus()
     if(win.controlPen)penInput.mouseInApp(win,win.lastPen,2)
     win.activeInk=null;win.controlPen=false;win.penDown=false
     if(win.savedPenTool){win.tool=win.savedPenTool;win.savedPenTool=""}
   }
   function onPenCancelled(){
     if(win.activeInk)win.activeInk.cancelStylus()
     if(win.controlPen)penInput.mouseInApp(win,win.lastPen,3)
     win.activeInk=null;win.controlPen=false;win.penDown=false
     if(win.savedPenTool){win.tool=win.savedPenTool;win.savedPenTool=""}
   }
 }
 property bool desktopProbe: Qt.application.arguments.indexOf("--mouse-drawing") >= 0
 property var selectedDocs: []
 property bool selecting: false
 ListModel { id: pageModel }
 function refreshPages() {
   if(currentNotebook!==workspace.active) { currentNotebook=workspace.active; pageModel.clear(); selectedPage=""; pages.positionViewAtBeginning() }
   let p=workspace.pages
   for(let i=0;i<p.length;i++){
     const v={pageId:p[i].id,templateName:p[i].template||"blank",paperWidth:p[i].paper?p[i].paper.width:595.28,paperHeight:p[i].paper?p[i].paper.height:841.89,paperJson:JSON.stringify(p[i].paper||{})}
     if(i>=pageModel.count) pageModel.append(v)
     else if(pageModel.get(i).pageId!==v.pageId||pageModel.get(i).templateName!==v.templateName||pageModel.get(i).paperWidth!==v.paperWidth||pageModel.get(i).paperHeight!==v.paperHeight||pageModel.get(i).paperJson!==v.paperJson) pageModel.set(i,v)
   }
   while(pageModel.count>p.length) pageModel.remove(pageModel.count-1)
   if(!selectedPage&&p.length) selectedPage=p[0].id
 }
 Connections { target: workspace; function onChanged(){ win.refreshPages() } }
 Component.onCompleted: {penInput.attachWindow(win);refreshPages()}
 FileDialog { id: pdfImport; title: "Import a PDF"; nameFilters: ["PDF documents (*.pdf)"]; onAccepted: workspace.importPdf(selectedFile) }
 FileDialog { id: imageImport; title: "Insert image"; nameFilters: ["Images (*.png *.jpg *.jpeg)"]; onAccepted: workspace.insertImage(win.selectedPage,selectedFile) }
 FileDialog { id: pdfExport; title: "Save annotated copy"; fileMode: FileDialog.SaveFile; nameFilters: ["PDF (*.pdf)"]; defaultSuffix: "pdf"; onAccepted: workspace.exportPdf(selectedFile) }
 Dialog {
  id: folderDialog; modal: true; title: folderTarget===""?"New folder":"Rename folder"; anchors.centerIn: parent
  property string folderTarget: ""
  standardButtons: Dialog.Ok | Dialog.Cancel
  TextField { id: folderName; placeholderText: "Folder name"; width: Math.min(win.width*.7,600) }
  onAccepted: {if(folderTarget==="")workspace.createFolder(folderName.text);else workspace.renameFolder(folderTarget,folderName.text)}
 }
 Dialog {
  id: unlockDialog; modal:true; title:"Unlock folder"; anchors.centerIn: parent
  property string folderTarget: ""
  standardButtons: Dialog.Ok | Dialog.Cancel
  TextField { id: password; placeholderText: "Folder password"; echoMode: TextInput.Password; width: Math.min(win.width*.7,600) }
  onAccepted: { const value=password.text;password.clear();if(workspace.unlockFolder(folderTarget,value))workspace.selectFolder(folderTarget) }
  onRejected: password.clear()
 }
 Dialog {
  id: moveDialog; modal:true; title:"Move selected notebooks"; anchors.centerIn: parent
  ColumnLayout {
   TouchButton { text:"Unfiled"; onClicked: { workspace.moveDocuments(win.selectedDocs,"");win.selectedDocs=[];win.selecting=false;moveDialog.close() } }
   Repeater { model: workspace.folders
    TouchButton { required property var modelData; text:modelData.name; enabled:!modelData.locked; onClicked:{workspace.moveDocuments(win.selectedDocs,modelData.id);win.selectedDocs=[];win.selecting=false;moveDialog.close()} }
   }
  }
  standardButtons: Dialog.Cancel
 }
 Dialog {
  id: typeDialog; modal: true; title: "Typed note"; anchors.centerIn: parent
  property string objectId: ""
  standardButtons: Dialog.Ok | Dialog.Cancel
  ColumnLayout {
   width: Math.min(win.width*.85,850)
   Flow { Layout.fillWidth:true; Layout.preferredHeight:implicitHeight
    TouchButton { text:"New text"; onClicked:{typeDialog.objectId="";typed.text=""} }
    Repeater { model: workspace.pageObjects(win.selectedPage).filter(o=>o.kind==="text")
     TouchButton { required property var modelData; text:modelData.text.slice(0,23); onClicked:{typeDialog.objectId=modelData.id;typed.text=modelData.text} }
    }
   }
   ScrollView { Layout.fillWidth:true; Layout.preferredHeight: Math.min(550,win.height*.42); TextArea { id: typed; wrapMode: TextEdit.Wrap; placeholderText:"Write your note"; textFormat:TextEdit.PlainText } }
  }
  onAccepted: { if(objectId)workspace.editTyped(objectId,typed.text);else workspace.addTyped(win.selectedPage,typed.text) }
 }
 ColumnLayout {
  anchors.fill: parent; spacing: 0
  RowLayout {
   Layout.fillWidth: true; Layout.preferredHeight: 58
   TouchButton { text: workspace.active ? "‹ Library" : workspace.selectedFolder ? "‹ Folders" : "Notebooks"; onClicked: {if(workspace.active)workspace.open("");else workspace.selectFolder("")} }
   Label { visible:!workspace.active;Layout.fillWidth: true; text:"Society of Mind | Notebooks"; font.pixelSize:20; elide: Text.ElideRight }
   TextField { visible:workspace.active!=="";Layout.fillWidth:true;placeholderText:"Notebook name";text:workspace.title;readOnly:!workspace.editable||workspace.isCourse;font.pixelSize:20;onEditingFinished:workspace.rename(text) }
   TouchButton { visible:!workspace.active&&penInput.available&&penInput.calibrated;text:"Calibrate Marker";onClicked:penInput.beginCalibration() }
   TouchButton { enabled: !drive.busy; text: "Exit"; onClicked: Qt.quit() }
  }
  Flow {
   Layout.fillWidth: true; Layout.preferredHeight: visible?implicitHeight:0; spacing:5; visible: !workspace.active
   Label { text: drive.configured ? drive.status : "Local notebooks"; wrapMode: Text.Wrap; width: Math.min(win.width*.55,520) }
   TouchButton { visible: drive.configured && !drive.connected; enabled: !drive.busy; text: "Sign into Drive"; onClicked: drive.connectDrive() }
   TouchButton { visible: drive.connected || drive.busy; text: drive.busy ? "Cancel" : "Disconnect"; onClicked: drive.disconnectDrive() }
   TouchButton { visible: drive.connected; enabled: !drive.busy; text: "Sync"; onClicked: drive.sync() }
  }
  Label { Layout.fillWidth: true; visible: drive.code!==""; text: drive.verificationUrl+"  ·  "+drive.code; font.pixelSize: 27; wrapMode: Text.WrapAnywhere }
  StackLayout {
   Layout.fillWidth: true; Layout.fillHeight: true; currentIndex: workspace.active ? 1 : 0
   ColumnLayout {
    Flow {
     Layout.fillWidth: true; Layout.preferredHeight:implicitHeight; spacing:6
     TouchButton { objectName:"newNotebook"; enabled:!drive.busy; text:"+ Notebook"; onClicked:workspace.create("Untitled",win.paper) }
     TouchButton { enabled:!drive.busy; text:"Import PDF"; onClicked:pdfImport.open() }
     TouchButton { visible:workspace.selectedFolder===""; enabled:!drive.busy; text:"+ Folder"; onClicked:{folderDialog.folderTarget="";folderName.clear();folderDialog.open()} }
     TouchButton { visible:workspace.selectedFolder!==""; enabled:!drive.busy; text:"Rename folder"; onClicked:{folderDialog.folderTarget=workspace.selectedFolder;folderName.text="";folderDialog.open()} }
     TouchButton { text:win.selecting?"Cancel selection":"Select"; enabled:!drive.busy; onClicked:{win.selecting=!win.selecting;win.selectedDocs=[]} }
     TouchButton { visible:win.selecting; enabled:win.selectedDocs.length>0&&!drive.busy; text:"Move"; onClicked:moveDialog.open() }
    }
    Flow { Layout.fillWidth:true; Layout.preferredHeight:visible?implicitHeight:0; visible:workspace.selectedFolder===""; spacing:8
      Repeater { model:workspace.folders
       TouchButton { required property var modelData; enabled:!drive.busy; text:modelData.name+(modelData.locked?"  🔒":""); onClicked:{if(modelData.locked){unlockDialog.folderTarget=modelData.id;password.clear();unlockDialog.open()}else workspace.selectFolder(modelData.id)} }
      }
    }
    TextField { Layout.fillWidth:true;placeholderText:"Search notebooks or sections";text:workspace.searchQuery;onTextEdited:workspace.setSearch(text) }
    ListView { Layout.fillWidth:true;Layout.fillHeight:true; clip:true; model:workspace.documents
     delegate: TouchButton { required property var modelData; width:ListView.view.width;height:88;enabled:!drive.busy;checkable:win.selecting;checked:win.selectedDocs.indexOf(modelData.id)!==-1
      text:modelData.title+(modelData.type==="pdf"?"  PDF":"")+(modelData.readOnly?"  (read only)":"")
      onClicked:{if(win.selecting){let ids=win.selectedDocs.slice();let i=ids.indexOf(modelData.id);if(i<0)ids.push(modelData.id);else ids.splice(i,1);win.selectedDocs=ids;}else workspace.open(modelData.id)} }
    }
   }
   ColumnLayout {
    spacing: 0
    Flow {
     Layout.fillWidth: true; Layout.preferredHeight: implicitHeight; spacing: 5
     Repeater {
      model: [["pen","Pen"],["highlighter","Marker"],["erase","Eraser"]]
      delegate: TouchButton { required property var modelData; text: modelData[1]; checkable: true; checked: win.tool===modelData[0]; enabled:workspace.editable; onClicked: win.tool=modelData[0] }
     }
     Repeater {
      model: ["#000000","#007aff","#34c759","#ffcc00","#ff3b30","#af52de"]
      delegate: Rectangle { required property string modelData; width: 42; height: 42;radius:5; Accessible.name:"Ink colour "+modelData; color: modelData; border.color: "#111111"; border.width: win.inkColor.toString()===modelData?5:1
       TapHandler { enabled:workspace.editable; onTapped: { if(win.tool==="highlighter") win.markerColor=modelData; else win.penColor=modelData } } }
     }
     TouchButton { text:"Undo"; enabled:workspace.editable&&win.selectedPage!==""; onClicked:workspace.undo(win.selectedPage) }
     TouchButton { text:"Type";enabled:workspace.editable&&win.selectedPage!=="";onClicked:{typeDialog.objectId="";typed.clear();typeDialog.open()} }
     TouchButton { text:"Image";enabled:workspace.editable&&win.selectedPage!=="";onClicked:imageImport.open() }
     TouchButton { text:"Add Meeting"; visible:!workspace.isPdf&&!workspace.isCourse;enabled:workspace.editable&&win.selectedPage!=="";onClicked:workspace.addMeeting(win.selectedPage) }
     TouchButton { text:"Export PDF";onClicked:pdfExport.open() }
     Repeater {
      model: [["blank","Plain"],["ruled","Ruled"],["grid","Grid"],["dot","Dots"]]
      delegate: TouchButton { required property var modelData; visible:!workspace.isPdf;enabled:workspace.editable;text:modelData[1];onClicked:{win.paper=modelData[0];workspace.changePaper(win.selectedPage,win.paper)} }
     }
    }
    ListView {
     id: pages
     Layout.fillWidth:true;Layout.fillHeight:true
     clip:true;spacing:12;cacheBuffer:0;interactive:!win.penDown&&!penInput.inProximity
     model:pageModel
     onContentYChanged:{
      if(moving&&!workspace.isPdf&&count>0&&contentY+height>contentHeight-height*.23){const last=workspace.pages[workspace.pages.length-1];if(last)workspace.grow(last.id)}
      let i=indexAt(width/2,contentY+height/2);if(i>=0&&workspace.pages[i])win.selectedPage=workspace.pages[i].id
     }
     onCountChanged:if(count&&win.selectedPage==="")win.selectedPage=workspace.pages[0].id
     delegate: Item {
      id: pageItem
      required property string pageId
      required property string templateName
      required property real paperWidth
      required property real paperHeight
      required property string paperJson
      property alias inkTarget:canvas
      property var meetings: workspace.meetingBlocks(pageId)
      width:pages.width;height:pageColumn.implicitHeight
      Column {
       id:pageColumn;width:parent.width;spacing:4
       Repeater {
        model:pageItem.meetings
        delegate: Frame {
         required property var modelData;width:pageColumn.width
         ColumnLayout {
          width:parent.width
          Label { text:modelData.title; font.bold:true;font.pixelSize:24;Layout.fillWidth:true;wrapMode:Text.Wrap }
          Label { text:modelData.participants;visible:text!=="";Layout.fillWidth:true;wrapMode:Text.Wrap }
          Label { text:"Record and process on your connected phone or desktop.";Layout.fillWidth:true;wrapMode:Text.Wrap }
          TouchButton { id:summary; text:(checked?"▾ ":"▸ ")+"Summary"; checkable:true;checked:false;Layout.fillWidth:true }
          ColumnLayout { visible:summary.checked;Layout.fillWidth:true
           Repeater { model:[["Key points",modelData.keyPoints],["Action items",modelData.actions],["Open questions",modelData.questions]]
            delegate: ColumnLayout { required property var modelData;Layout.fillWidth:true
             Label { text:modelData[0];font.bold:true }
             Label { text:modelData[1].length?modelData[1].map(x=>"• "+x).join("\n"):"None yet.";Layout.fillWidth:true;wrapMode:Text.Wrap }
            }
           }
          }
          TouchButton { id:transcript; text:(checked?"▾ ":"▸ ")+"Transcript";checkable:true;checked:false;Layout.fillWidth:true }
          Label { visible:transcript.checked;text:modelData.transcript.length?modelData.transcript.join("\n\n"):"Transcript appears after processing.";Layout.fillWidth:true;wrapMode:Text.Wrap }
         }
        }
       }
       InkCanvas {
        id:canvas;objectName:"inkCanvas"
        width:pageColumn.width;height:width*pageItem.paperHeight/pageItem.paperWidth
        tool:win.tool;color:win.inkColor;paper:pageItem.templateName
        paperWidth:pageItem.paperWidth;paperHeight:pageItem.paperHeight;paperMeta:JSON.parse(pageItem.paperJson)
        editable:workspace.editable;mouseDrawing:win.desktopProbe;rawInput:penInput.available
        function refresh() { strokes=workspace.strokes(pageItem.pageId);objects=workspace.pageObjects(pageItem.pageId) }
        Component.onCompleted:{refresh();if(workspace.isPdf)backgroundImage=workspace.pdfImage(pageItem.pageId,width,height)}
        onStrokeFinished:function(stroke){win.selectedPage=pageItem.pageId;workspace.addStroke(pageItem.pageId,stroke)}
        onErasureFinished:function(ids){win.selectedPage=pageItem.pageId;workspace.erase(pageItem.pageId,ids)}
        Connections { target:workspace
         function onInkChanged(page){if(page===pageItem.pageId)canvas.strokes=workspace.strokes(page)}
         function onChanged(){canvas.refresh();pageItem.meetings=workspace.meetingBlocks(pageItem.pageId)}
        }
        PointHandler {
         id:stylus
         acceptedDevices: PointerDevice.Stylus | PointerDevice.Airbrush | PointerDevice.Puck
         enabled:workspace.editable&&!penInput.available
         onActiveChanged:{
          win.penDown=active;if(active){win.selectedPage=pageItem.pageId;canvas.beginStylus(point.position,point.pressure)}else canvas.endStylus()
         }
         onPointChanged:if(active)canvas.moveStylus(point.position,point.pressure)
        }
       }
      }
     }
    }
   }
  }
  Rectangle {
   Layout.fillWidth:true;Layout.preferredHeight:workspace.error?65:0;visible:workspace.error!==""
   color:"#dedede"
   RowLayout { anchors.fill:parent;Label{text:workspace.error;Layout.fillWidth:true;wrapMode:Text.Wrap}Button{text:"Dismiss";onClicked:workspace.clearError()} }
  }
 }
 Rectangle {
   anchors.fill:parent;z:100;visible:penInput.available&&!penInput.calibrated;color:"#faf9f6"
   property var positions:[[.15,.17],[.85,.17],[.15,.83],[.85,.83]]
   property int step:Math.min(3,penInput.calibrationStep)
   // Block taps through the overlay, but do not intercept the raw digitizer.
   MouseArea { anchors.fill:parent }
   Rectangle { x:parent.width*parent.positions[parent.step][0]-width/2;y:parent.height*parent.positions[parent.step][1]-height/2;width:52;height:52;radius:26;color:"transparent";border.color:"#352766";border.width:4
     Rectangle{anchors.centerIn:parent;width:8;height:8;radius:4;color:"#352766"}
   }
   Column {
     anchors.centerIn:parent;width:parent.width*.7;spacing:16
     Label{width:parent.width;text:"Calibrate your Marker";font.pixelSize:28;font.bold:true;horizontalAlignment:Text.AlignHCenter;wrapMode:Text.Wrap}
     Label{width:parent.width;text:penInput.status+" ("+(penInput.calibrationStep+1)+"/4)";font.pixelSize:18;horizontalAlignment:Text.AlignHCenter;wrapMode:Text.Wrap}
     TouchButton{text:"Exit to reMarkable";anchors.horizontalCenter:parent.horizontalCenter;onClicked:Qt.quit()}
   }
 }

}
