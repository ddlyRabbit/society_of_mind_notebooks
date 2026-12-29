import UIKit
import WebKit

/// The menu bar of an iPad, and the list a held Command key shows. The shortcuts are those of the Mac app.
/// Every command presses the button that is already on the page.
enum NotebooksMenu {
    private static func item(_ title: String, _ name: String, _ key: String, _ flags: UIKeyModifierFlags = .command) -> UIKeyCommand {
        UIKeyCommand(title: title, action: #selector(NotebooksBridgeViewController.pressFromMenu(_:)), input: key, modifierFlags: flags, propertyList: name)
    }
    static func build(_ builder: UIMenuBuilder) {
        guard builder.system == .main else { return }
        builder.insertChild(UIMenu(title: "", options: .displayInline, children: [
            item("New Notebook", "new", "n"), item("Open PDF…", "openPdf", "o"), item("Share", "export", "e")]), atStartOfMenu: .file)
        if #available(iOS 16.0, *) { builder.remove(menu: .find) }
        builder.insertChild(UIMenu(title: "", options: .displayInline, children: [
            item("Find in Notebook", "find", "f"), item("Search All Notebooks", "search", "f", [.command, .shift])]), atEndOfMenu: .edit)
        builder.insertChild(UIMenu(title: "", options: .displayInline, children: [
            item("Library", "library", "s", [.command, .control]), item("Zoom In", "zoomIn", "+"), item("Zoom Out", "zoomOut", "-")]), atStartOfMenu: .view)
        let write = UIMenu(title: "Insert", children: [
            item("Text", "text", "t"), item("Table", "table", "t", [.command, .alternate]), item("Meeting", "meeting", "m", [.command, .shift]),
            UIMenu(title: "", options: .displayInline, children: [
                item("Heading", "heading1", "1", [.command, .alternate]), item("Subheading", "heading2", "2", [.command, .alternate]), item("Smaller Heading", "heading3", "3", [.command, .alternate])]),
            UIMenu(title: "", options: .displayInline, children: [
                item("Bulleted List", "bullets", "7", [.command, .shift]), item("Numbered List", "numbers", "9", [.command, .shift]), item("To-do List", "todo", "l", [.command, .shift])])])
        let draw = UIMenu(title: "Draw", children: [
            item("Pen", "pen", "1"), item("Pencil", "pencil", "2"), item("Marker", "highlighter", "3"), item("Eraser", "eraser", "4"), item("Lasso", "lasso", "5")])
        builder.insertSibling(write, afterMenu: .edit); builder.insertSibling(draw, afterMenu: write.identifier)
    }
    static let page = """
    (()=>{
     const $=id=>document.getElementById(id),press=id=>{const b=$(id);if(b&&!b.disabled)b.click();},tab=name=>{const b=document.querySelector('.bar-tabs [data-show='+name+']');if(b?.offsetParent&&b.getAttribute('aria-pressed')!=='true')b.click();},
      tool=(where,id)=>()=>{tab(where);press(id);},library=()=>{if(!$('library').classList.contains('open'))press('libraryToggle');};
     const does={new:()=>press('newNotebook'),openPdf:()=>press('importPdf'),export:()=>press('exportPDF'),find:()=>{const bar=$('findBar');if(bar&&!bar.hidden)bar.querySelector('input').select();else press('findText');},
      search:()=>{library();if($('library').classList.contains('in-accounts'))press('accountsMenu');$('search').focus();$('search').select();},library:()=>press('libraryToggle'),zoomIn:()=>press('zoomIn'),zoomOut:()=>press('zoomOut'),
      pen:tool('draw','pen'),pencil:tool('draw','pencil'),highlighter:tool('draw','highlighter'),eraser:tool('draw','eraser'),lasso:tool('draw','lasso'),
      text:tool('insert','insertText'),heading1:tool('insert','heading1'),heading2:tool('insert','heading2'),heading3:tool('insert','heading3'),bullets:tool('insert','bulletList'),numbers:tool('insert','numberList'),todo:tool('insert','todoList'),table:tool('insert','insertTable'),meeting:tool('insert','addMeeting')};
     if(!document.querySelector('dialog[open]'))does[name]?.();
    })()
    """
}

extension NotebooksBridgeViewController {
    @objc func pressFromMenu(_ sender: UICommand) {
        guard let name = sender.propertyList as? String, let webView else { return }
        webView.callAsyncJavaScript(NotebooksMenu.page, arguments: ["name": name], in: nil, in: .page, completionHandler: nil)
    }
}
