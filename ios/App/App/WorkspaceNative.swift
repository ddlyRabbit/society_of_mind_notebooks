import UIKit
import AVFoundation
import VisionKit
import WebKit
import LocalAuthentication
import Capacitor
import UniformTypeIdentifiers
import Security
import AuthenticationServices
import GoogleSignIn
import Darwin
import CryptoKit
import AppIntents

private let byteLimit = 30 * 1024 * 1024
private let transferLimit = 200 * 1024 * 1024
private let chunkLimit = 1024 * 1024
private let keychainService = "co.societyofmind.notebooks.private"
private enum StorageError: Error { case invalid, missing, unavailable, oversized }

@objc(WorkspaceNative)
public class WorkspaceNative: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate, ASWebAuthenticationPresentationContextProviding {
    public let identifier = "WorkspaceNative"
    public let jsName = "WorkspaceNative"
    public let pluginMethods: [CAPPluginMethod] = [
        .init(name: "authorize", returnType: CAPPluginReturnPromise),
        .init(name: "googleAuthorize", returnType: CAPPluginReturnPromise),
        .init(name: "googleDisconnect", returnType: CAPPluginReturnPromise),
        .init(name: "googleReady", returnType: CAPPluginReturnPromise),
        .init(name: "readClipboard", returnType: CAPPluginReturnPromise),
        .init(name: "stylusSupport", returnType: CAPPluginReturnPromise),
        .init(name: "takeIncomingShare", returnType: CAPPluginReturnPromise),
        .init(name: "setSecret", returnType: CAPPluginReturnPromise),
        .init(name: "getSecret", returnType: CAPPluginReturnPromise),
        .init(name: "deleteSecret", returnType: CAPPluginReturnPromise),
        .init(name: "pickFolder", returnType: CAPPluginReturnPromise),
        .init(name: "meetingAudioImportCapability", returnType: CAPPluginReturnPromise),
        .init(name: "selectMeetingAudio", returnType: CAPPluginReturnPromise),
        .init(name: "nextMeetingAudio", returnType: CAPPluginReturnPromise),
        .init(name: "closeMeetingAudio", returnType: CAPPluginReturnPromise),
        .init(name: "listFolder", returnType: CAPPluginReturnPromise),
        .init(name: "resolveFolderIdentity", returnType: CAPPluginReturnPromise),
        .init(name: "deletePrivateAudioSession", returnType: CAPPluginReturnPromise),
        .init(name: "readFolder", returnType: CAPPluginReturnPromise),
        .init(name: "writeFolder", returnType: CAPPluginReturnPromise),
        .init(name: "downloadPdf", returnType: CAPPluginReturnPromise),
        .init(name: "sharePdf", returnType: CAPPluginReturnPromise),
        .init(name: "openFolderFile", returnType: CAPPluginReturnPromise),
        .init(name: "readChunk", returnType: CAPPluginReturnPromise),
        .init(name: "createTransfer", returnType: CAPPluginReturnPromise),
        .init(name: "writeChunk", returnType: CAPPluginReturnPromise),
        .init(name: "releaseTransfer", returnType: CAPPluginReturnPromise),
        .init(name: "commitFolderFile", returnType: CAPPluginReturnPromise),
        .init(name: "shareTransfer", returnType: CAPPluginReturnPromise),
        .init(name: "prepareTransferExport", returnType: CAPPluginReturnPromise),
        .init(name: "presentTransferExport", returnType: CAPPluginReturnPromise),
        .init(name: "discardTransferExport", returnType: CAPPluginReturnPromise),
        .init(name: "openExternalLink", returnType: CAPPluginReturnPromise),
        .init(name: "updateInfo", returnType: CAPPluginReturnPromise),
        .init(name: "releasePolicyInfo", returnType: CAPPluginReturnPromise),
        .init(name: "openAppStore", returnType: CAPPluginReturnPromise)
    ]
    private var folderCall: CAPPluginCall?
    private var audioPickerCall: CAPPluginCall?
    private let audioImport=AppleMeetingAudioImport()
    private var exportCall: CAPPluginCall?
    private var exportDirectory: URL?
    private struct PreparedExport {
        let directory:URL,file:URL,scope:String,expiry:Date,epoch:Int
    }
    private var preparedExports:[String:PreparedExport]=[:]
    private var exportEpoch=0
    public override func load(){
        NotificationCenter.default.addObserver(self,selector:#selector(invalidatePreparedExports),name:UIApplication.willResignActiveNotification,object:nil)
        NotificationCenter.default.addObserver(self,selector:#selector(cancelMeetingAudio),name:UIApplication.didEnterBackgroundNotification,object:nil)
        NotificationCenter.default.addObserver(self,selector:#selector(shareArrived),name:IncomingFiles.arrived,object:nil)
        for name in [SharedLinks.arrived,UIApplication.didBecomeActiveNotification]{NotificationCenter.default.addObserver(self,selector:#selector(linkArrived),name:name,object:nil)}
        SharedLinks.listen()
    }
    @objc private func shareArrived(){notifyListeners("incomingShare",data:[:])}
    @objc private func linkArrived(){fileQueue.async{if SharedLinks.waiting(){self.shareArrived()}}}
    /// Every iPad here writes with an Apple Pencil; an iPhone never does.
    @objc func stylusSupport(_ call:CAPPluginCall){
        DispatchQueue.main.async{call.resolve(["supported":UIDevice.current.userInterfaceIdiom == .pad])}
    }
    /// A PDF or picture that another app opened in Notebooks, or a link from the Share menu. It waits here until the person says yes on the page.
    @objc func takeIncomingShare(_ call:CAPPluginCall){
        fileQueue.async{
            guard let source=IncomingFiles.shared.next() else{
                if let link=SharedLinks.next(){call.resolve(["kind":"text","text":link.text,"title":link.title])}else{call.resolve([:])}
                return
            }
            defer{IncomingFiles.shared.forget(source)}
            var token:String?
            do{
                let kind=UTType(filenameExtension:source.pathExtension) ?? .data,pdf=kind.conforms(to:.pdf)
                guard pdf||kind.conforms(to:.image) else{throw StorageError.invalid}
                let (made,file)=try TransferRegistry.shared.create();token=made
                var size=0,name=source.lastPathComponent,mime=kind.preferredMIMEType ?? "application/pdf"
                if pdf{
                    size=try copyBounded(source,file,max:transferLimit)
                    let handle=try FileHandle(forReadingFrom:file);defer{try? handle.close()}
                    guard (try handle.read(upToCount:5))==Data("%PDF-".utf8) else{throw StorageError.invalid}
                }else if ["image/png","image/jpeg","image/webp","image/gif"].contains(mime){
                    size=try copyBounded(source,file,max:20*1024*1024)
                }else{
                    // A photo from the camera is HEIC, which the page's own picture tools may not read.
                    let bytes=(try source.resourceValues(forKeys:[.fileSizeKey]).fileSize) ?? 0
                    guard bytes>0,bytes<=40*1024*1024,let jpeg=UIImage(contentsOfFile:source.path)?.jpegData(compressionQuality:0.9),jpeg.count<=20*1024*1024 else{throw StorageError.oversized}
                    try jpeg.write(to:file,options:[.completeFileProtectionUntilFirstUserAuthentication]);size=jpeg.count
                    name=source.deletingPathExtension().lastPathComponent+".jpg";mime="image/jpeg"
                }
                guard size>0 else{throw StorageError.invalid}
                TransferRegistry.shared.complete(made,size)
                call.resolve(["kind":pdf ? "pdf" : "image","token":made,"size":size,"name":String(name.suffix(180)),"mimeType":mime])
            }catch{
                if let token{try? TransferRegistry.shared.release(token)}
                call.reject("Could not open shared content. Import a local copy instead.")
            }
        }
    }
    deinit{NotificationCenter.default.removeObserver(self);audioImport.closeAll()}
    @objc private func invalidatePreparedExports(){
        exportEpoch+=1
        for entry in preparedExports.values{try? FileManager.default.removeItem(at:entry.directory)}
        preparedExports.removeAll()
    }
    private func validExportScope(_ scope:String)->Bool{scope.range(of:"^[A-Za-z0-9_-]{16,128}$",options:.regularExpression) != nil}
    private var webSession: ASWebAuthenticationSession?
    private var googleBusy = false
    private let fileQueue = DispatchQueue(label: "notebooks.folder", qos: .userInitiated)

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        return bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }
    // iOS installation is always handled by the App Store. Public App Store
    // number is injected after registration; an unregistered build has no link.
    private var appStoreIdentifier: String? {
        guard let value = Bundle.main.object(forInfoDictionaryKey: "NotebooksAppStoreID") as? String,
              value.range(of: "^[1-9][0-9]{0,19}$", options: .regularExpression) != nil else { return nil }
        return value
    }
    @objc func releasePolicyInfo(_ call:CAPPluginCall){
        guard let raw=Bundle.main.object(forInfoDictionaryKey:"CFBundleVersion") as? String,raw.range(of:"^[1-9][0-9]{0,14}$",options:.regularExpression) != nil,let build=Int64(raw),build>0 else{call.reject("Installed build number unavailable");return}
        #if DEBUG
        let channel="development"
        #else
        let channel="appstore"
        #endif
        call.resolve(["app":"notebooks","platform":"ios","build":build,"channel":channel])
    }
    @objc func updateInfo(_ call: CAPPluginCall) {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        call.resolve(["channel": "appstore", "status": appStoreIdentifier == nil ? "unconfigured" : "store", "installedVersion": version])
    }
    @objc func openAppStore(_ call: CAPPluginCall) {
        guard let id = appStoreIdentifier, let url = URL(string: "https://apps.apple.com/app/id" + id) else {
            call.reject("The App Store listing has not been configured."); return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(url, options: [:]) { success in
                if success { call.resolve(["channel": "appstore", "status": "storeOpened"]) }
                else { call.reject("Could not open the App Store.") }
            }
        }
    }
    @objc func openExternalLink(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), raw.count <= 4096, let url = URL(string: raw),
              url.scheme?.lowercased() == "https", url.host != nil, url.user == nil, url.password == nil
        else { call.reject("Invalid source link"); return }
        DispatchQueue.main.async { UIApplication.shared.open(url, options: [:]) { success in
            if success { call.resolve() } else { call.reject("No browser is available") }
        } }
    }
    @objc func authorize(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw), url.scheme == "https", url.host == "login.microsoftonline.com", url.user == nil,
              let redirect = call.getString("redirectUri"), let expected = URL(string: redirect),
              expected.scheme == "co.societyofmind.notebooks", expected.host == "oauth" else { call.reject("Invalid authorization URL"); return }
        DispatchQueue.main.async {
            guard self.webSession == nil else { call.reject("Authorization already open"); return }
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: expected.scheme) { callback, error in
                DispatchQueue.main.async {
                    self.webSession = nil
                    guard error == nil, let callback = callback, callback.scheme == expected.scheme,
                          callback.host == expected.host, callback.path == expected.path else { call.reject("Authorization canceled or invalid"); return }
                    call.resolve(["url": callback.absoluteString])
                }
            }
            self.webSession = session
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = false
            if !session.start() { self.webSession = nil; call.reject("Could not open authorization") }
        }
    }
    @objc func googleAuthorize(_ call: CAPPluginCall) {
        guard let requested = call.getArray("scopes", String.self), !requested.isEmpty, requested.count <= 4,
              requested.allSatisfy({ ["https://www.googleapis.com/auth/drive.file", "https://www.googleapis.com/auth/drive", "openid", "email", "profile"].contains($0) }),
              let client = Bundle.main.object(forInfoDictionaryKey: "GIDClientID") as? String, client.hasSuffix(".apps.googleusercontent.com"), !client.contains("REPLACE") else { call.reject("Google OAuth client is not configured"); return }
        DispatchQueue.main.async {
            guard !self.googleBusy else { call.reject("Google authorization already open"); return }
            self.googleBusy = true
            GIDSignIn.sharedInstance.configuration = GIDConfiguration(clientID: client)
            let interactive = call.getBool("interactive") ?? true
            // A rejected access token may still be nominally unexpired. GID
            // refreshTokensIfNeeded has no force option, so reset local sign-in
            // and require explicit reauthorization rather than retrying a bad token.
            if call.getBool("force") ?? false {
                GIDSignIn.sharedInstance.signOut()
                if !interactive { self.googleBusy = false; call.reject("Google authorization expired. Reconnect to continue."); return }
            }
            func finish(_ user: GIDGoogleUser?, _ error: Error?) {
                guard let user = user, error == nil else { self.googleBusy = false; call.reject("Google authorization unavailable"); return }
                user.refreshTokensIfNeeded { refreshed, error in
                    DispatchQueue.main.async {
                        self.googleBusy = false
                        guard let refreshed = refreshed, error == nil else { call.reject("Google authorization expired"); return }
                        call.resolve(["accessToken": refreshed.accessToken.tokenString, "grantedScopes": refreshed.grantedScopes ?? []])
                    }
                }
            }
            func continueWithUser(_ user: GIDGoogleUser?) {
                DispatchQueue.main.async {
                    if let user = user {
                        let granted = Set(user.grantedScopes ?? [])
                        if Set(requested).isSubset(of: granted) { finish(user, nil); return }
                        guard interactive, let vc = self.bridge?.viewController else { self.googleBusy = false; call.reject("Google authorization needed"); return }
                        user.addScopes(requested, presenting: vc) { result, error in finish(result?.user, error) }
                        return
                    }
                    guard interactive, let vc = self.bridge?.viewController else { self.googleBusy = false; call.reject("Google authorization needed"); return }
                    GIDSignIn.sharedInstance.signIn(withPresenting: vc, hint: nil, additionalScopes: requested) { result, error in finish(result?.user, error) }
                }
            }
            if let user = GIDSignIn.sharedInstance.currentUser { continueWithUser(user) }
            else { GIDSignIn.sharedInstance.restorePreviousSignIn { user, _ in continueWithUser(user) } }
        }
    }
    /// Text only, and only when the person taps Paste summary. iOS asks them itself.
    @objc func readClipboard(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["text": String((UIPasteboard.general.string ?? "").prefix(200_000))]) }
    }
    /// Whether this build has a Google client of its own. Without one, no button is shown.
    @objc func googleReady(_ call: CAPPluginCall) {
        let client = Bundle.main.object(forInfoDictionaryKey: "GIDClientID") as? String ?? ""
        call.resolve(["ready": client.hasSuffix(".apps.googleusercontent.com") && !client.contains("REPLACE")])
    }
    @objc func googleDisconnect(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            // Learn and Notebooks share a Google OAuth project. Only remove
            // local sign-in here; full grant revocation belongs in Google Account settings.
            GIDSignIn.sharedInstance.signOut()
            call.resolve()
        }
    }
    private func key(_ name: String) -> [String: Any] {
        return [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keychainService, kSecAttrAccount as String: name]
    }
    private func save(_ name: String, _ data: Data) throws {
        let query = key(name)
        let result = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if result == errSecItemNotFound {
            var new = query
            new[kSecValueData as String] = data
            new[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            guard SecItemAdd(new as CFDictionary, nil) == errSecSuccess else { throw StorageError.unavailable }
        } else if result != errSecSuccess { throw StorageError.unavailable }
    }
    private func load(_ name: String) throws -> Data? {
        var query = key(name)
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        query[kSecReturnData as String] = true
        var ref: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &ref)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = ref as? Data else { throw StorageError.unavailable }
        return data
    }
    private func remove(_ name: String) throws {
        let status = SecItemDelete(key(name) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw StorageError.unavailable }
    }
    private func secretKey(_ call: CAPPluginCall) throws -> String {
        guard let key = call.getString("key"), !key.isEmpty, key.count <= 200 else { throw StorageError.invalid }
        return "secret:" + key
    }
    @objc func setSecret(_ call: CAPPluginCall) {
        fileQueue.async { do {
            guard let value = call.getString("value"), let data = value.data(using: .utf8), data.count <= 100000 else { throw StorageError.invalid }
            try self.save(self.secretKey(call), data); call.resolve()
        } catch { call.reject("Secure storage unavailable") } }
    }
    @objc func getSecret(_ call: CAPPluginCall) {
        fileQueue.async { do {
            let data = try self.load(self.secretKey(call))
            var result: [String: Any] = ["value": NSNull()]
            if let data = data, let value = String(data: data, encoding: .utf8) { result["value"] = value }
            call.resolve(result)
        } catch { call.reject("Secure storage unavailable") } }
    }
    @objc func deleteSecret(_ call: CAPPluginCall) {
        fileQueue.async { do { try self.remove(self.secretKey(call)); call.resolve() } catch { call.reject("Secure storage unavailable") } }
    }
    @objc private func cancelMeetingAudio(){audioImport.closeAll()}
    @objc func meetingAudioImportCapability(_ call:CAPPluginCall){call.resolve(["supported":true,"maxDurationMs":AppleMeetingAudioImport.maxDurationMs,"maxBytes":AppleMeetingAudioImport.maxBytes])}
    @objc func selectMeetingAudio(_ call:CAPPluginCall){
        DispatchQueue.main.async {
            guard call.getBool("consent")==true,let scope=call.getString("scope"),AppleMeetingAudioImport.validScope(scope),self.audioPickerCall==nil,self.folderCall==nil,self.exportCall==nil,let vc=self.bridge?.viewController,vc.presentedViewController==nil,UIApplication.shared.applicationState == .active else{call.reject("Open the app and explicitly choose a permitted audio file");return}
            self.audioPickerCall=call
            let picker=UIDocumentPickerViewController(forOpeningContentTypes:[.audio],asCopy:false)
            picker.allowsMultipleSelection=false;picker.delegate=self;vc.present(picker,animated:true)
        }
    }
    @objc func nextMeetingAudio(_ call:CAPPluginCall){
        guard let token=call.getString("token"),let scope=call.getString("scope"),let index=call.getInt("index") else{call.reject("Invalid private audio import");return}
        fileQueue.async{do{call.resolve(try self.audioImport.next(token:token,scope:scope,index:index))}catch{self.audioImport.close(token:token,scope:scope);call.reject("Audio import interrupted; original unchanged")}}
    }
    @objc func closeMeetingAudio(_ call:CAPPluginCall){
        if let token=call.getString("token"),let scope=call.getString("scope"){audioImport.close(token:token,scope:scope)};call.resolve()
    }
    @objc func pickFolder(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.folderCall == nil, self.audioPickerCall == nil, self.exportCall == nil, let vc = self.bridge?.viewController else { call.reject("Folder picker unavailable"); return }
            self.folderCall = call
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder], asCopy: false)
            picker.allowsMultipleSelection = false
            picker.delegate = self
            vc.present(picker, animated: true)
        }
    }
    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        if let call=audioPickerCall{audioPickerCall=nil;call.reject("Audio selection cancelled");return}
        if let call=exportCall {finishExportPicker(call,cancelled:true);return}
        folderCall?.reject("Folder selection canceled"); folderCall = nil
    }
    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        if let call=audioPickerCall{
            audioPickerCall=nil
            guard let url=urls.first,urls.count==1,let scope=call.getString("scope"),UIApplication.shared.applicationState == .active else{call.reject("Audio selection cancelled");return}
            fileQueue.async{do{call.resolve(try self.audioImport.open(url: url,scope:scope,requireSecurityScope:true))}catch{call.reject("Cannot open selected audio. Maximum 90 minutes / 1 GiB; supported local audio formats only.")}};return
        }
        if let call=exportCall {finishExportPicker(call,cancelled:urls.isEmpty);return}
        guard let call = folderCall else { return }
        folderCall = nil
        guard let url = urls.first, url.startAccessingSecurityScopedResource() else { call.reject("Could not access selected folder"); return }
        defer { url.stopAccessingSecurityScopedResource() }
        do {
            let token = UUID().uuidString.lowercased()
            let bookmark = try url.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil)
            try save("folder:" + token, bookmark)
            call.resolve(["token": token, "name": url.lastPathComponent])
        } catch { call.reject("Could not retain folder access") }
    }
    private func relative(_ path: String) throws -> [String] {
        if path.isEmpty { return [] }
        let parts = path.components(separatedBy: "/")
        guard parts.allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." && !$0.contains("\\") && !$0.contains("\0") && $0.count <= 240 }) else { throw StorageError.invalid }
        return parts
    }
    private func withFolder<T>(_ call: CAPPluginCall, key: String = "token", _ work: (URL) throws -> T) throws -> T {
        guard let token = call.getString(key), UUID(uuidString: token) != nil, let bookmark = try load("folder:" + token) else { throw StorageError.missing }
        var stale = false
        let folder = try URL(resolvingBookmarkData: bookmark, options: .withoutUI, relativeTo: nil, bookmarkDataIsStale: &stale)
        guard folder.startAccessingSecurityScopedResource() else { throw StorageError.unavailable }
        defer { folder.stopAccessingSecurityScopedResource() }
        if stale { try save("folder:" + token, folder.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil)) }
        if let expected=call.getString("workspaceId"){try PortableMeetingFolder.validate(folder,expected)}
        return try work(folder)
    }
    private func safeURL(_ root: URL, _ parts: [String]) throws -> URL {
        let rootPath = root.standardizedFileURL.resolvingSymlinksInPath().path
        var url = root
        for part in parts {
            url.appendPathComponent(part)
            let resolved = url.standardizedFileURL.resolvingSymlinksInPath().path
            guard resolved.hasPrefix(rootPath + "/") else { throw StorageError.invalid }
        }
        return url
    }
    @objc func resolveFolderIdentity(_ call:CAPPluginCall){
        fileQueue.async{do{
            let result=try self.withFolder(call){root in try PortableMeetingFolder.resolve(root,create:call.getBool("create")==true)}
            call.resolve(result)
        }catch{call.reject("Private folder identity could not be verified. Audio stays on this device.")}}
    }
    @objc func deletePrivateAudioSession(_ call:CAPPluginCall){
        fileQueue.async{do{
            guard let workspace=call.getString("workspaceId"),let scope=call.getString("scope"),let id=call.getString("id") else{throw StorageError.invalid}
            let count=try self.withFolder(call){root in try PortableMeetingFolder.erase(root,workspace:workspace,scope:scope,id:id)}
            call.resolve(["deleted":count])
        }catch{call.reject("Private recording cleanup pending. Deletion marker and local notes remain.")}}
    }
    @objc func listFolder(_ call: CAPPluginCall) {
        fileQueue.async { do {
            let rel = call.getString("path") ?? ""
            let result: [[String: Any]] = try self.withFolder(call) { root in
                let folder = try self.safeURL(root, self.relative(rel))
                var coordinatorError: NSError?
                var result: [[String: Any]] = []
                var operationError: Error?
                NSFileCoordinator().coordinate(readingItemAt: folder, options: .withoutChanges, error: &coordinatorError) { coordinated in
                    do {
                        let urls = try FileManager.default.contentsOfDirectory(at: coordinated, includingPropertiesForKeys: [.isDirectoryKey, .fileSizeKey], options: [.skipsHiddenFiles])
                        for url in urls {
                            let name = url.lastPathComponent
                            if name.contains("/") || name.contains("\\") { continue }
                            let values = try url.resourceValues(forKeys: [.isDirectoryKey, .fileSizeKey])
                            let path = rel.isEmpty ? name : rel + "/" + name
                            result.append(["id": path, "name": name, "path": path, "isFolder": values.isDirectory ?? false, "size": values.fileSize ?? 0])
                        }
                    } catch { operationError = error }
                }
                if let error = coordinatorError { throw error }; if let error = operationError { throw error }
                return result
            }
            call.resolve(["files": result])
        } catch { call.reject("Could not list selected folder") } }
    }
    @objc func readFolder(_ call: CAPPluginCall) {
        fileQueue.async { do {
            let parts = try self.relative(call.getString("path") ?? ""); guard !parts.isEmpty else { throw StorageError.invalid }
            let data: Data = try self.withFolder(call) { root in
                let file = try self.safeURL(root, parts)
                var coordinatorError: NSError?, operationError: Error?
                var data = Data()
                NSFileCoordinator().coordinate(readingItemAt: file, options: [], error: &coordinatorError) { coordinated in
                    do {
                        let handle = try FileHandle(forReadingFrom: coordinated); defer { try? handle.close() }
                        while let chunk = try handle.read(upToCount: 32768), !chunk.isEmpty {
                            guard data.count + chunk.count <= byteLimit else { throw StorageError.oversized }
                            data.append(chunk)
                        }
                    } catch { operationError = error }
                }
                if let error = coordinatorError { throw error }; if let error = operationError { throw error }
                return data
            }
            call.resolve(["base64": data.base64EncodedString()])
        } catch { call.reject("Could not read selected file (30 MB limit)") } }
    }
    @objc func writeFolder(_ call: CAPPluginCall) {
        fileQueue.async { do {
            let path = call.getString("path") ?? "", parts = try self.relative(path)
            guard !parts.isEmpty, let base64 = call.getString("base64"), base64.count <= byteLimit * 14 / 10, let data = Data(base64Encoded: base64), data.count <= byteLimit else { throw StorageError.invalid }
            try self.withFolder(call) { root in
                let file = try self.safeURL(root, parts)
                let directory = file.deletingLastPathComponent()
                try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                var coordinatorError: NSError?, operationError: Error?
                NSFileCoordinator().coordinate(writingItemAt: file, options: .forReplacing, error: &coordinatorError) { coordinated in
                    do { try data.write(to: coordinated, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) }
                    catch { operationError = error }
                }
                if let error = coordinatorError { throw error }; if let error = operationError { throw error }
            }
            call.resolve(["path": path])
        } catch { call.reject("Could not write selected file") } }
    }
    @objc func sharePdf(_ call: CAPPluginCall) {
        fileQueue.async { do {
            var name = (call.getString("name") ?? "document").replacingOccurrences(of: "[^a-zA-Z0-9._-]", with: "_", options: .regularExpression)
            if name.isEmpty || name.count > 100 { name = "document" }
            if !name.lowercased().hasSuffix(".pdf") { name += ".pdf" }
            guard let base64 = call.getString("base64"), base64.count <= byteLimit * 14 / 10,
                  let data = Data(base64Encoded: base64), data.count <= byteLimit,
                  data.starts(with: Data("%PDF-".utf8)) else { throw StorageError.invalid }
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent("exports", isDirectory: true)
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            for item in (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey])) ?? [] {
                if let modified = try? item.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate, modified.timeIntervalSinceNow < -86400 { try? FileManager.default.removeItem(at: item) }
            }
            let unique = dir.appendingPathComponent(UUID().uuidString, isDirectory: true)
            try FileManager.default.createDirectory(at: unique, withIntermediateDirectories: false)
            let file = unique.appendingPathComponent(name)
            try data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            DispatchQueue.main.async {
                guard let vc = self.bridge?.viewController else { call.reject("Share unavailable"); return }
                let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
                share.popoverPresentationController?.sourceView = vc.view
                share.popoverPresentationController?.sourceRect = CGRect(x: vc.view.bounds.midX, y: vc.view.bounds.midY, width: 1, height: 1)
                share.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: unique) }
                vc.present(share, animated: true, completion: {call.resolve()})
            }
        } catch { call.reject("Could not export PDF (30 MB limit)") } }
    }
    @objc func openFolderFile(_ call: CAPPluginCall) {
        fileQueue.async {
            var transfer: String?
            do {
                let parts = try self.relative(call.getString("path") ?? ""); guard !parts.isEmpty else { throw StorageError.invalid }
                let (token, destination) = try TransferRegistry.shared.create(); transfer = token
                let size: Int = try self.withFolder(call) { root in
                    let source = try self.safeURL(root, parts)
                    var coordinatorError: NSError?, operationError: Error?, size = 0
                    NSFileCoordinator().coordinate(readingItemAt: source, options: [], error: &coordinatorError) { file in
                        do { size = try copyBounded(file, destination, max: transferLimit) } catch { operationError = error }
                    }
                    if let error = coordinatorError { throw error }; if let error = operationError { throw error }
                    return size
                }
                TransferRegistry.shared.complete(token, size)
                call.resolve(["token": token,"size":size,"name":parts.last!,"mimeType":"application/pdf"])
            } catch { if let token = transfer { try? TransferRegistry.shared.release(token) }; call.reject("Could not open file (200 MiB limit)") }
        }
    }
    @objc func createTransfer(_ call: CAPPluginCall) {
        fileQueue.async { do {
            guard let size = call.getInt("size"), size >= 0, size <= transferLimit else { throw StorageError.invalid }
            let (token, _) = try TransferRegistry.shared.create()
            TransferRegistry.shared.complete(token, size)
            call.resolve(["token":token])
        } catch { call.reject("Could not prepare transfer (200 MiB limit)") } }
    }
    @objc func readChunk(_ call: CAPPluginCall) {
        fileQueue.async { do {
            guard let token = call.getString("token"), let offset = call.getInt("offset"), offset >= 0 else { throw StorageError.invalid }
            let length=call.getInt("length") ?? chunkLimit
            guard length > 0, length <= chunkLimit else { throw StorageError.invalid }
            let (file, size) = try TransferRegistry.shared.file(token)
            guard offset <= size else { throw StorageError.invalid }
            let handle = try FileHandle(forReadingFrom:file); defer { try? handle.close() }
            try handle.seek(toOffset:UInt64(offset)); let data = try handle.read(upToCount:min(length,size-offset)) ?? Data()
            guard data.count == min(length,size-offset) else { throw StorageError.unavailable }
            call.resolve(["base64":data.base64EncodedString(),"end":offset+data.count==size])
        } catch { call.reject("Could not read transfer chunk") } }
    }
    @objc func writeChunk(_ call: CAPPluginCall) {
        fileQueue.async { do {
            guard let token = call.getString("token"), let offset = call.getInt("offset"), offset >= 0,
                let raw = call.getString("base64"), raw.count <= chunkLimit*14/10,
                let data = Data(base64Encoded:raw), data.count <= chunkLimit else { throw StorageError.invalid }
            let (file,size) = try TransferRegistry.shared.file(token)
            let handle=try FileHandle(forWritingTo:file);defer {try? handle.close()}
            guard try handle.seekToEnd()==UInt64(offset),offset+data.count<=size else {throw StorageError.invalid}
            try handle.write(contentsOf:data)
            call.resolve(["size":offset+data.count])
        } catch { call.reject("Could not write transfer chunk") } }
    }
    @objc func releaseTransfer(_ call: CAPPluginCall) {
        fileQueue.async { do {guard let token=call.getString("token") else {throw StorageError.invalid};try TransferRegistry.shared.release(token);call.resolve()} catch {call.reject("Could not release transfer")} }
    }
    @objc func commitFolderFile(_ call: CAPPluginCall) {
        fileQueue.async { do {
            guard let token=call.getString("token") else {throw StorageError.invalid}
            let (source,size)=try TransferRegistry.shared.file(token)
            guard (try source.resourceValues(forKeys:[.fileSizeKey]).fileSize)==size else {throw StorageError.invalid}
            let path=call.getString("path") ?? "", parts=try self.relative(path);guard !parts.isEmpty else {throw StorageError.invalid}
            try self.withFolder(call,key:"folderToken"){root in
                let file=try self.safeURL(root,parts),dir=file.deletingLastPathComponent()
                try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true)
                var coordinatorError:NSError?, operationError:Error?
                NSFileCoordinator().coordinate(writingItemAt:file,options:.forReplacing,error:&coordinatorError){coordinated in
                    let temp=coordinated.deletingLastPathComponent().appendingPathComponent(".notebooks-"+UUID().uuidString+".tmp")
                    do {
                        try FileManager.default.copyItem(at:source,to:temp)
                        if FileManager.default.fileExists(atPath:coordinated.path) { _=try FileManager.default.replaceItemAt(coordinated,withItemAt:temp) }
                        else { try FileManager.default.moveItem(at:temp,to:coordinated) }
                    } catch {try? FileManager.default.removeItem(at:temp);operationError=error}
                }
                if let error=coordinatorError{throw error};if let error=operationError{throw error}
            }
            call.resolve(["path":path])
        } catch { call.reject("Could not write transferred file") } }
    }
    private func finishExportPicker(_ call:CAPPluginCall,cancelled:Bool){
        if let dir=exportDirectory{try? FileManager.default.removeItem(at:dir)}
        exportDirectory=nil;exportCall=nil
        call.resolve(cancelled ? ["cancelled":true] : ["saved":true])
    }
    @objc func shareTransfer(_ call:CAPPluginCall){call.reject("Update Notebooks to use protected export")}
    @objc func prepareTransferExport(_ call:CAPPluginCall){
        guard let scope=call.getString("scope"),validExportScope(scope) else{call.reject("Invalid export scope");return}
        DispatchQueue.main.async{
            let now=Date()
            for (token,entry) in self.preparedExports.filter({$0.value.expiry<=now}){self.preparedExports.removeValue(forKey:token);try? FileManager.default.removeItem(at:entry.directory)}
            guard self.preparedExports.count<2 else{call.reject("Export already pending");return}
            let epoch=self.exportEpoch
        self.fileQueue.async { do {
            guard let token=call.getString("token") else {throw StorageError.invalid}
            let (source,size)=try TransferRegistry.shared.file(token)
            let handle=try FileHandle(forReadingFrom:source);defer {try? handle.close()}
            guard size>0,size<=transferLimit,(try source.resourceValues(forKeys:[.fileSizeKey]).fileSize)==size else{throw StorageError.invalid}
            let mime=call.getString("mimeType") ?? "application/pdf"
            let ext:String
            if mime=="application/pdf" {
                guard (try handle.read(upToCount:5))==Data("%PDF-".utf8) else{throw StorageError.invalid};ext=".pdf"
            }else if mime=="application/zip"{
                guard (try handle.read(upToCount:4))==Data([0x50,0x4b,0x03,0x04]) else{throw StorageError.invalid};ext=".somnb"
            }else{throw StorageError.invalid}
            var name=(call.getString("name") ?? "document").replacingOccurrences(of:"[^\\p{L}\\p{N}._ -]",with:"_",options:.regularExpression).trimmingCharacters(in:.whitespacesAndNewlines)
            if name.isEmpty||name.count>140||name=="."||name==".."{name="document"}
            if !name.lowercased().hasSuffix(ext) && !(mime=="application/zip"&&name.lowercased().hasSuffix(".zip")){name+=ext}
            let unique=FileManager.default.temporaryDirectory.appendingPathComponent("exports/"+UUID().uuidString,isDirectory:true)
            try FileManager.default.createDirectory(at:unique,withIntermediateDirectories:true)
            let file=unique.appendingPathComponent(name)
            do{try FileManager.default.copyItem(at:source,to:file)}catch{try? FileManager.default.removeItem(at:unique);throw error}
            DispatchQueue.main.async{
                guard epoch==self.exportEpoch,self.preparedExports.count<2 else{try? FileManager.default.removeItem(at:unique);call.reject("Export expired");return}
                let prepared=UUID().uuidString
                self.preparedExports[prepared]=PreparedExport(directory:unique,file:file,scope:scope,expiry:Date().addingTimeInterval(60),epoch:epoch)
                DispatchQueue.main.asyncAfter(deadline:.now()+60){[weak self] in
                    if let expired=self?.preparedExports.removeValue(forKey:prepared){try? FileManager.default.removeItem(at:expired.directory)}
                }
                call.resolve(["token":prepared])
            }
        }catch{call.reject("Could not prepare exported file")}}
        }
    }
    @objc func discardTransferExport(_ call:CAPPluginCall){
        DispatchQueue.main.async{
            if let token=call.getString("token"),let entry=self.preparedExports[token],entry.scope==call.getString("scope"){
                self.preparedExports.removeValue(forKey:token);try? FileManager.default.removeItem(at:entry.directory)
            }
            call.resolve()
        }
    }
    @objc func presentTransferExport(_ call:CAPPluginCall){
        DispatchQueue.main.async{
            guard let token=call.getString("token"),let entry=self.preparedExports[token],entry.scope==call.getString("scope"),
                let mode=call.getString("mode"),mode=="share"||mode=="save" else{call.reject("Export expired");return}
            self.preparedExports.removeValue(forKey:token)
            guard entry.epoch==self.exportEpoch,entry.expiry>Date(),UIApplication.shared.applicationState == .active,
                let vc=self.bridge?.viewController,vc.presentedViewController==nil,self.folderCall==nil,self.audioPickerCall==nil,self.exportCall==nil else {
                try? FileManager.default.removeItem(at:entry.directory);call.reject("Export picker unavailable");return
            }
            if mode=="save"{
                self.exportCall=call;self.exportDirectory=entry.directory
                let picker=UIDocumentPickerViewController(forExporting:[entry.file],asCopy:true);picker.delegate=self
                vc.present(picker,animated:true);return
            }
            let share=UIActivityViewController(activityItems:[entry.file],applicationActivities:nil)
            share.popoverPresentationController?.sourceView=vc.view
            share.popoverPresentationController?.sourceRect=CGRect(x:vc.view.bounds.midX,y:vc.view.bounds.midY,width:1,height:1)
            share.completionWithItemsHandler={_,completed,_,error in
                try? FileManager.default.removeItem(at:entry.directory)
                if error != nil{call.reject("Share failed")}else{call.resolve(completed ? ["presented":true] : ["cancelled":true])}
            }
            vc.present(share,animated:true)
        }
    }
    @objc func downloadPdf(_ call: CAPPluginCall) {
        let limit = min(transferLimit, max(1024, call.getInt("maxBytes") ?? transferLimit))
        guard let raw = call.getString("url"), let url = URL(string: raw) else { call.reject("Invalid PDF URL"); return }
        DispatchQueue.global(qos: .userInitiated).async {
            guard PDFDownload.valid(url) else { call.reject("Use a direct public HTTPS PDF link"); return }
            do {let download = try PDFDownload(limit: limit, htmlLimit: call.getBool("allowHtml") == true ? min(4*1024*1024, max(1024, call.getInt("maxHtmlBytes") ?? 4*1024*1024)) : nil, call: call); download.start(url)} catch {call.reject("Could not prepare PDF transfer")}
        }
    }
}
private func copyBounded(_ source:URL,_ destination:URL,max:Int)throws->Int {
    let input=try FileHandle(forReadingFrom:source), output=try FileHandle(forWritingTo:destination)
    defer {try? input.close();try? output.close()}
    var total=0
    while let data=try input.read(upToCount:65536), !data.isEmpty {
        guard total+data.count<=max else {throw StorageError.oversized}
        try output.write(contentsOf:data);total+=data.count
    }
    return total
}
private final class TransferRegistry {
    static let shared=TransferRegistry()
    private let lock=NSLock()
    private var sizes:[String:Int]=[:]
    private var directory:URL{
        FileManager.default.temporaryDirectory.appendingPathComponent("transfers",isDirectory:true)
    }
    func create()throws->(String,URL){
        lock.lock();defer{lock.unlock()}
        try FileManager.default.createDirectory(at:directory,withIntermediateDirectories:true)
        for item in (try? FileManager.default.contentsOfDirectory(at:directory,includingPropertiesForKeys:[.contentModificationDateKey])) ?? [] {
            if let date=try? item.resourceValues(forKeys:[.contentModificationDateKey]).contentModificationDate,date.timeIntervalSinceNow < -86400,sizes[item.lastPathComponent]==nil {try? FileManager.default.removeItem(at:item)}
        }
        let token=UUID().uuidString.lowercased(), file=directory.appendingPathComponent(token)
        guard FileManager.default.createFile(atPath:file.path,contents:Data(),attributes:[.protectionKey:FileProtectionType.completeUntilFirstUserAuthentication])else{throw StorageError.unavailable}
        return(token,file)
    }
    func complete(_ token:String,_ size:Int){lock.lock();defer{lock.unlock()};sizes[token]=size}
    func file(_ token:String)throws->(URL,Int){
        lock.lock();defer{lock.unlock()};guard UUID(uuidString:token) != nil,let size=sizes[token]else{throw StorageError.invalid}
        return(directory.appendingPathComponent(token),size)
    }
    func release(_ token:String)throws{
        lock.lock();defer{lock.unlock()};guard UUID(uuidString:token) != nil else{throw StorageError.invalid}
        sizes.removeValue(forKey:token);let file=directory.appendingPathComponent(token)
        if FileManager.default.fileExists(atPath:file.path){try FileManager.default.removeItem(at:file)}
    }
}
/// A PDF or picture another app handed over with "Open in" or "Copy to". The system leaves its own copy in the Inbox.
final class IncomingFiles {
    static let shared=IncomingFiles(),arrived=Notification.Name("notebooks.incoming-file")
    private let lock=NSLock()
    private var waiting:[URL]=[]
    func receive(_ url:URL){
        guard url.isFileURL else{return}
        lock.lock();var dropped:[URL]=[]
        while waiting.count>=4{dropped.append(waiting.removeFirst())}
        waiting.append(url);lock.unlock()
        dropped.forEach(forget)
        NotificationCenter.default.post(name:Self.arrived,object:nil)
    }
    func next()->URL?{lock.lock();defer{lock.unlock()};return waiting.isEmpty ? nil : waiting.removeFirst()}
    /// Only the system's copy inside this app is removed, never the person's own file.
    func forget(_ url:URL){
        let inbox=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0].appendingPathComponent("Inbox").resolvingSymlinksInPath().path+"/"
        if url.resolvingSymlinksInPath().path.hasPrefix(inbox){try? FileManager.default.removeItem(at:url)}
    }
}
private final class PDFDownload: NSObject, URLSessionDataDelegate {
    private var limit: Int
    private let htmlLimit: Int?
    private var html: String?
    private let call: CAPPluginCall
    private var session: URLSession?
    private var transferred = 0
    private let token: String
    private let file: URL
    private let output: FileHandle
    private var count = 0
    private var failed = false
    private var finalURL: URL?
    private var finalDisposition: String?
    init(limit: Int, htmlLimit: Int? = nil, call: CAPPluginCall)throws{
        self.limit=limit;self.htmlLimit=htmlLimit;self.call=call
        let (token,file)=try TransferRegistry.shared.create()
        self.token=token;self.file=file;self.output=try FileHandle(forWritingTo:file)
    }
    static func valid(_ url: URL) -> Bool {
        guard let scheme = url.scheme, scheme == "https", let host = url.host, !host.isEmpty, url.user == nil, url.password == nil,
              host.lowercased() != "localhost", !host.lowercased().hasSuffix(".local"), url.port == nil || url.port == 443 else { return false }
        var hints = addrinfo()
        hints.ai_family = AF_UNSPEC
        hints.ai_socktype = SOCK_STREAM
        var list: UnsafeMutablePointer<addrinfo>?
        guard getaddrinfo(host, nil, &hints, &list) == 0, let first = list else { return false }
        defer { freeaddrinfo(first) }
        var current: UnsafeMutablePointer<addrinfo>? = first
        while let node = current {
            let ai = node.pointee
            if ai.ai_family == AF_INET, let ptr = ai.ai_addr {
                let addr = ptr.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { UInt32(bigEndian: $0.pointee.sin_addr.s_addr) }
                let a = addr >> 24, b = addr >> 16 & 255
                if a == 0 || a == 10 || a == 127 || a >= 224 || (a == 169 && b == 254) || (a == 172 && (16...31).contains(b)) || (a == 192 && (b == 168 || b == 0)) || (a == 100 && (64...127).contains(b)) || (a == 198 && (b == 18 || b == 19)) { return false }
            } else if ai.ai_family == AF_INET6, let ptr = ai.ai_addr {
                var raw = ptr.withMemoryRebound(to: sockaddr_in6.self, capacity: 1) { $0.pointee.sin6_addr }
                let a = withUnsafeBytes(of: &raw) { Array($0) }
                // Reject mapped/compatible addresses, loopback, link-local, multicast, ULA.
                if a[0] == 0 || a[0] == 255 || a[0] & 254 == 252 || (a[0] == 254 && a[1] & 192 == 128) { return false }
            } else { return false }
            current = ai.ai_next
        }
        return true
    }
    func start(_ url: URL) {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false; config.httpCookieStorage = nil; config.urlCredentialStorage = nil; config.urlCache = nil
        config.timeoutIntervalForRequest = 30
        config.timeoutIntervalForResource = 120
        let queue = OperationQueue(); queue.maxConcurrentOperationCount = 1
        let session = URLSession(configuration: config, delegate: self, delegateQueue: queue)
        self.session = session
        var req = URLRequest(url: url); req.setValue(htmlLimit == nil ? "application/pdf" : "application/pdf, text/html, application/xhtml+xml", forHTTPHeaderField: "Accept")
        session.dataTask(with: req).resume()
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        count += 1
        guard count <= 5, let url = request.url, Self.valid(url), !(response.url?.scheme == "https" && url.scheme != "https") else {
            failed = true; completionHandler(nil); task.cancel(); return
        }
        completionHandler(request)
    }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        let mime = (response.mimeType ?? "").lowercased()
        if let small = htmlLimit, mime == "text/html" || mime == "application/xhtml+xml" {
            limit = small
            let whole = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Type") ?? mime
            html = whole.count <= 512 ? whole : mime
        }
        guard let http = response as? HTTPURLResponse, http.statusCode == 200, response.expectedContentLength <= Int64(limit) else { failed = true; completionHandler(.cancel); return }
        finalURL = response.url; finalDisposition = http.value(forHTTPHeaderField: "Content-Disposition"); completionHandler(.allow)
    }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard transferred+data.count<=limit else {failed=true;dataTask.cancel();return}
        do {try output.write(contentsOf:data);transferred+=data.count} catch {failed=true;dataTask.cancel()}
    }
    /// The name was checked before the request; this checks the address that really answered.
    func urlSession(_ session: URLSession, task: URLSessionTask, didFinishCollecting metrics: URLSessionTaskMetrics) {
        for part in metrics.transactionMetrics where !part.isProxyConnection {
            if let address = part.remoteAddress, !Self.reachable(address) { failed = true }
        }
    }
    private static func reachable(_ address: String) -> Bool {
        let host = String(address.split(separator: "%").first ?? "")
        return valid(URL(string: "https://" + (host.contains(":") ? "[" + host + "]" : host)) ?? URL(fileURLWithPath: "/"))
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        defer { self.session?.finishTasksAndInvalidate(); self.session = nil }
        try? output.close()
        let input=try? FileHandle(forReadingFrom:file)
        let header=try? input?.read(upToCount:5)
        try? input?.close()
        let pdf=header==Data("%PDF-".utf8)
        guard !failed,error==nil,transferred>0,pdf||html != nil else {try? TransferRegistry.shared.release(token);call.reject("PDF download failed. Use a direct public HTTPS link, up to 200 MiB.");return}
        var name = (finalURL?.lastPathComponent ?? "document").replacingOccurrences(of: "[^a-zA-Z0-9._-]", with: "_", options: .regularExpression)
        if name.isEmpty || name.count > 95 { name = "document" }
        if !name.lowercased().hasSuffix(".pdf") { name += ".pdf" }
        TransferRegistry.shared.complete(token,transferred)
        var result: [String: Any] = ["token":token,"size":transferred,"name":name,"mimeType":pdf ? "application/pdf" : (html ?? "text/html")]
        if let disposition=finalDisposition,disposition.count<=4096 {result["contentDisposition"]=disposition}
        call.resolve(result)
    }
}


// Native camera and device credentials are requested only from explicit UI.
// No image data, biometric information or passcodes leave this device.
@MainActor
final class WorkspaceDeviceTools: NSObject, VNDocumentCameraViewControllerDelegate {
    private var scanReply: ((URL?,Int,[String:Any])->Void)?
    private var authentication: LAContext?
    private var authReply: (([String:Any])->Void)?
    static func validScope(challenge:String,doc:String,owner:String)->Bool{
        challenge.range(of:"^[A-Za-z0-9_-]{16,128}$",options:.regularExpression) != nil &&
        !doc.isEmpty&&doc.count<=180 && !owner.isEmpty&&owner.count<=240 &&
        doc.unicodeScalars.allSatisfy{!CharacterSet.controlCharacters.contains($0)} &&
        owner.unicodeScalars.allSatisfy{!CharacterSet.controlCharacters.contains($0)}
    }
    func scan(presenter:UIViewController,reply:@escaping (URL?,Int,[String:Any])->Void){
        guard scanReply==nil,authReply==nil,presenter.presentedViewController==nil else{reply(nil,0,["error":"Another device prompt is open"]);return}
        guard VNDocumentCameraViewController.isSupported else{reply(nil,0,["unavailable":true]);return}
        scanReply=reply
        let camera=VNDocumentCameraViewController();camera.delegate=self;presenter.present(camera,animated:true)
    }
    func documentCameraViewControllerDidCancel(_ controller:VNDocumentCameraViewController){
        let reply=scanReply;scanReply=nil;controller.dismiss(animated:true){reply?(nil,0,["cancelled":true])}
    }
    func documentCameraViewController(_ controller:VNDocumentCameraViewController,didFailWithError error:Error){
        let reply=scanReply;scanReply=nil;controller.dismiss(animated:true){reply?(nil,0,["unavailable":true])}
    }
    func documentCameraViewController(_ controller:VNDocumentCameraViewController,didFinishWith scan:VNDocumentCameraScan){
        let reply=scanReply;scanReply=nil
        controller.dismiss(animated:true){
            guard (1...30).contains(scan.pageCount) else{reply?(nil,0,["error":"Scan up to 30 pages at a time"]);return}
            let file=FileManager.default.temporaryDirectory.appendingPathComponent("scan-"+UUID().uuidString+".pdf")
            do{
                let renderer=UIGraphicsPDFRenderer(bounds:CGRect(x:0,y:0,width:612,height:792))
                try renderer.writePDF(to:file){context in
                    for index in 0..<scan.pageCount {
                        autoreleasepool{
                            let image=scan.imageOfPage(at:index)
                            let longest=max(image.size.width,image.size.height),scale=min(1,1800/max(1,longest))
                            let pixels=CGSize(width:max(1,image.size.width*scale),height:max(1,image.size.height*scale))
                            let format=UIGraphicsImageRendererFormat();format.scale=1;format.opaque=true
                            let down=UIGraphicsImageRenderer(size:pixels,format:format).image{_ in image.draw(in:CGRect(origin:.zero,size:pixels))}
                            let compressed=down.jpegData(compressionQuality:0.88).flatMap{UIImage(data:$0)} ?? down
                            let ratio=min(612/pixels.width,792/pixels.height),size=CGSize(width:pixels.width*ratio,height:pixels.height*ratio)
                            context.beginPage(withBounds:CGRect(origin:.zero,size:size),pageInfo:[:])
                            compressed.draw(in:CGRect(origin:.zero,size:size))
                        }
                    }
                }
                let size=(try file.resourceValues(forKeys:[.fileSizeKey]).fileSize) ?? 0
                guard size>0,size<=200*1024*1024 else{throw NSError(domain:"Scan",code:1,userInfo:nil)}
                reply?(file,scan.pageCount,[:])
            }catch{try? FileManager.default.removeItem(at:file);reply?(nil,0,["error":"Could not prepare scanned PDF"])}
        }
    }
    func authenticate(challenge:String,doc:String,owner:String,reply:@escaping ([String:Any])->Void){
        guard Self.validScope(challenge:challenge,doc:doc,owner:owner) else{reply(["error":"Invalid notebook unlock request"]);return}
        guard authReply==nil,scanReply==nil else{reply(["error":"Another device prompt is open"]);return}
        let context=LAContext();context.localizedCancelTitle="Cancel"
        var error:NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication,error:&error) else{reply(["unavailable":true]);return}
        authentication=context;authReply=reply
        context.evaluatePolicy(.deviceOwnerAuthentication,localizedReason:"Verify on this device to unlock your notebook"){[weak self] success,error in
            DispatchQueue.main.async{
                guard let self,self.authentication===context,let callback=self.authReply else{return}
                self.authentication=nil;self.authReply=nil;context.invalidate()
                if success{
                    callback(["verified":true,"challenge":challenge,"docId":doc,"owner":owner,"expiresAt":Int64(Date().timeIntervalSince1970*1000)+60000])
                }else{
                    let code=(error as? LAError)?.code
                    callback(["verified":false,"cancelled":code == .userCancel || code == .systemCancel || code == .appCancel])
                }
            }
        }
    }
    func invalidate(){let reply=authReply;authReply=nil;authentication?.invalidate();authentication=nil;reply?(["verified":false,"cancelled":true])}
}

@MainActor final class NativeQuickNoteQueue {
    static let shared=NativeQuickNoteQueue()
    static let event=Notification.Name("SoMNativeQuickNoteRequested")
    private var pending:String?
    @discardableResult func receive(_ item:UIApplicationShortcutItem)->Bool{
        guard item.type=="co.societyofmind.notebooks.quick-note" else{return false}
        ask();return true
    }
    func ask(){pending=UUID().uuidString;NotificationCenter.default.post(name:Self.event,object:nil)}
    func take()->String?{let id=pending;pending=nil;return id}
}

/// The same quick note from Siri, Spotlight, Shortcuts and the Action button.
@available(iOS 16.0,*)
struct QuickNoteIntent:AppIntent {
    static var title:LocalizedStringResource="New quick note"
    static var description=IntentDescription("Opens a new note, ready to write.")
    static var openAppWhenRun=true
    @MainActor func perform() async throws -> some IntentResult{NativeQuickNoteQueue.shared.ask();return .result()}
}
@available(iOS 16.0,*)
struct NotebooksShortcuts:AppShortcutsProvider {
    static var appShortcuts:[AppShortcut]{
        AppShortcut(intent:QuickNoteIntent(),phrases:["New note in \(.applicationName)","Quick note in \(.applicationName)"],shortTitle:"Quick note",systemImageName:"square.and.pencil")
    }
}

@MainActor final class NotebooksDeviceBridge:NSObject,WKScriptMessageHandlerWithReply {
    private let tools=WorkspaceDeviceTools()
    private weak var webView:WKWebView?
    private weak var presenter:UIViewController?
    private var observer:NSObjectProtocol?
    private var session=""
    private var seenSessions=Set<String>()
    private let io=DispatchQueue(label:"notebooks.scan.transfer",qos:.userInitiated)
    private func trusted(_ url:URL?)->Bool{
        guard let url else{return false}
        return url.scheme=="capacitor"&&url.host=="localhost"&&url.port==nil&&url.user==nil&&url.password==nil&&["","/","/index.html"].contains(url.path)
    }
    func install(webView:WKWebView,presenter:UIViewController){
        self.webView=webView;self.presenter=presenter
        webView.configuration.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"notebooksDevice")
        observer=NotificationCenter.default.addObserver(forName:NativeQuickNoteQueue.event,object:nil,queue:.main){[weak self] _ in
            Task{@MainActor [weak self] in
                guard let self,let webView=self.webView,self.trusted(webView.url) else{return}
                webView.evaluateJavaScript("window.dispatchEvent(new Event('quickNoteRequested'))",completionHandler:nil)
            }
        }
    }
    deinit{if let observer{NotificationCenter.default.removeObserver(observer)}}
    func background(){tools.invalidate()}
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping (Any?,String?)->Void){
        guard message.name=="notebooksDevice",message.frameInfo.isMainFrame,trusted(message.frameInfo.request.url),trusted(webView?.url),
              let request=message.body as? [String:Any],let method=request["method"] as? String,let requestedSession=request["session"] as? String,UUID(uuidString:requestedSession) != nil,
              let bytes=try? JSONSerialization.data(withJSONObject:request),bytes.count<=4096 else{replyHandler(nil,"Native device action denied");return}
        if requestedSession != session {
            guard !seenSessions.contains(requestedSession) else{replyHandler(nil,"Device action expired");return}
            if seenSessions.count>=1024{seenSessions.removeAll()}
            session=requestedSession;seenSessions.insert(requestedSession);tools.invalidate()
        }
        let respond:([String:Any])->Void={[weak self] value in
            guard let self,self.trusted(self.webView?.url),self.session==requestedSession else{
                if let token=value["token"] as? String{try? TransferRegistry.shared.release(token)}
                replyHandler(nil,"Device action expired");return
            }
            if let error=value["error"] as? String{replyHandler(nil,error)}else{replyHandler(value,nil)}
        }
        switch method{
        case "probe":respond(["ready":true])
        case "takeQuickNote":respond(NativeQuickNoteQueue.shared.take().map{["requestId":$0]} ?? [:])
        case "authenticateNotebook":
            guard let challenge=request["challenge"] as? String,let doc=request["docId"] as? String,let owner=request["owner"] as? String else{respond(["error":"Invalid unlock request"]);return}
            tools.authenticate(challenge:challenge,doc:doc,owner:owner,reply:respond)
        case "scanDocument":
            guard let presenter else{respond(["unavailable":true]);return}
            tools.scan(presenter:presenter){[weak self] file,pages,result in
                guard let file else{respond(result);return}
                guard let self else{try? FileManager.default.removeItem(at:file);respond(["error":"Scan expired"]);return}
                self.io.async{
                    var token:String?
                    defer{try? FileManager.default.removeItem(at:file)}
                    do{
                        let (id,dest)=try TransferRegistry.shared.create();token=id
                        let size=try copyBounded(file,dest,max:transferLimit)
                        guard size>0 else{throw StorageError.invalid}
                        TransferRegistry.shared.complete(id,size)
                        DispatchQueue.main.async{respond(["token":id,"size":size,"name":"Scan.pdf","pageCount":pages,"mimeType":"application/pdf"])}
                    }catch{if let token{try? TransferRegistry.shared.release(token)};DispatchQueue.main.async{respond(["error":"Could not read scanned PDF"])}}
                }
            }
        default:replyHandler(nil,"Unknown native device action")
        }
    }
}

// BEGIN SHARED PORTABLE MEETING FOLDER
// Apple iOS and macOS use this exact implementation. The OS bookmark token is
// intentionally excluded from portable audio identity. No existing notebook
// binding is migrated, and no legacy nonempty folder is initialized silently.
enum PortableMeetingFolder {
    static let markerName=".som-notebooks-workspace-v1.json"
    static let fm=FileManager.default
    enum Failure:Error {case invalid,conflict,missing,integrity,io}
    static func digest(_ data:Data)->String { SHA256.hash(data:data).map{String(format:"%02x",$0)}.joined() }
    static func hex(_ s:String)->Bool{s.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil}
    static func uuid(_ s:String)->Bool{s.range(of:"^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$",options:.regularExpression) != nil && UUID(uuidString:s) != nil}
    static func marker(_ id:String)->Data{Data(("{\"schema\":1,\"id\":\""+id+"\"}").utf8)}
    static func identity(_ id:String)->String{digest(Data(("som-native-folder-v1:"+id).utf8))}
    private static func contents(_ root:URL)throws->[URL]{
        let values=try root.resourceValues(forKeys:[.isDirectoryKey,.isSymbolicLinkKey])
        guard values.isDirectory==true,values.isSymbolicLink != true else{throw Failure.invalid}
        return try fm.contentsOfDirectory(at:root,includingPropertiesForKeys:nil,options:[])
    }
    private static func bounded(_ u:URL,max:Int)throws->Data{
        let values=try u.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey])
        guard values.isRegularFile==true,values.isSymbolicLink != true,let size=values.fileSize,size>=0,size<=max else{throw Failure.integrity}
        // O_NOFOLLOW prevents symlink substitution between inspection and open.
        let fd=Darwin.open(u.path,O_RDONLY|O_NOFOLLOW|O_NONBLOCK|O_CLOEXEC);guard fd>=0 else{throw Failure.io}
        var info=stat();guard Darwin.fstat(fd,&info)==0,(info.st_mode & mode_t(S_IFMT))==mode_t(S_IFREG),Int64(info.st_size)==Int64(size) else{_ = Darwin.close(fd);throw Failure.integrity}
        let handle=FileHandle(fileDescriptor:fd,closeOnDealloc:true);defer{try? handle.close()}
        var data=Data();while let bytes=try handle.read(upToCount:32768),!bytes.isEmpty{guard bytes.count<=max-data.count else{throw Failure.integrity};data.append(bytes)}
        guard data.count==size else{throw Failure.integrity};return data
    }
    private static func readIdentity(_ root:URL,_ entries:[URL])throws->String?{
        let matches=entries.filter{$0.lastPathComponent.lowercased().contains("som-notebooks-workspace-v1")}
        if matches.isEmpty{return nil}
        guard matches.count==1,matches[0].lastPathComponent==markerName else{throw Failure.conflict}
        let bytes=try bounded(matches[0],max:128)
        guard let j=try JSONSerialization.jsonObject(with:bytes) as? [String:Any],j.count==2,j["schema"] as? Int==1,let id=j["id"] as? String,uuid(id),bytes==marker(id) else{throw Failure.integrity}
        return identity(id)
    }
    static func validate(_ root:URL,_ expected:String)throws{
        guard hex(expected),try readIdentity(root,contents(root))==expected else{throw Failure.conflict}
    }
    private static func coordinated<T>(_ root:URL,_ work:@escaping(URL)throws->T)throws->T{
        var result:Result<T,Error>?,error:NSError?
        NSFileCoordinator().coordinate(writingItemAt:root,options:.forMerging,error:&error){url in result=Result{try work(url)}}
        if let error{throw error};guard let result else{throw Failure.io};return try result.get()
    }
    private static func publish(_ root:URL,_ bytes:Data)throws{
        let file=root.appendingPathComponent(markerName)
        // Never overwrite a marker: simultaneous local attempts either observe
        // the same complete file or retry. Cross-provider duplicate/conflict
        // files are checked on every subsequent access and fail closed.
        let fd=Darwin.open(file.path,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW,mode_t(S_IRUSR|S_IWUSR))
        if fd<0 {if errno==EEXIST{return};throw Failure.io}
        defer{_ = Darwin.close(fd)}
        let wrote=bytes.withUnsafeBytes{raw -> Bool in guard let start=raw.baseAddress else{return false};var n=0;while n<raw.count{let r=Darwin.write(fd,start.advanced(by:n),raw.count-n);if r<=0{return false};n+=r};return true}
        guard wrote,Darwin.fsync(fd)==0 else{throw Failure.io}
    }
    static func resolve(_ root:URL,create:Bool)throws->[String:Any]{
        try coordinated(root){url in
            let entries=try contents(url)
            if let id=try readIdentity(url,entries){return ["status":"portable","workspaceId":id]}
            // Legacy folder with any existing app workspace file stays
            // untouched, rather than re-identifying old bound documents/audio.
            if entries.contains(where:{$0.lastPathComponent.hasPrefix("somws~")}){return ["status":"legacy"]}
            if !create{return ["status":"missing"]}
            let id=UUID().uuidString.lowercased();try publish(url,marker(id))
            guard let stable=try readIdentity(url,contents(url)) else{throw Failure.integrity}
            return ["status":"portable","workspaceId":stable]
        }
    }
    static func tombstone(_ scope:String,_ id:String)->Data{
        Data(("{\"schema\":1,\"scope\":\""+scope+"\",\"id\":\""+id+"\",\"deleted\":true}").utf8)
    }
    static func erase(_ root:URL,workspace:String,scope:String,id:String)throws->Int{
        guard hex(workspace),hex(scope),uuid(id) else{throw Failure.invalid}
        return try coordinated(root){url in
            try validate(url,workspace)
            let prefix="somws~r~"+scope+"~"+id+"~",tomb=tombstone(scope,id)
            let expected=prefix+"deleted.json~"+digest(tomb)
            let entries=try contents(url),markers=entries.filter{$0.lastPathComponent.hasPrefix(prefix+"deleted.json~")}
            guard markers.count==1,markers[0].lastPathComponent==expected,try bounded(markers[0],max:512)==tomb else{throw Failure.missing}
            var candidates:[URL]=[]
            for file in entries where file.lastPathComponent.hasPrefix(prefix){
                let tail=String(file.lastPathComponent.dropFirst(prefix.count))
                if file.lastPathComponent==expected{continue}
                guard tail.range(of:"^[0-9]{4}\\.bin~[a-f0-9]{64}$",options:.regularExpression) != nil else{throw Failure.conflict}
                let hash=String(tail.suffix(64))
                guard try digest(bounded(file,max:2*1024*1024))==hash else{throw Failure.integrity}
                candidates.append(file)
            }
            // Verify every candidate first. On retry, the immutable tombstone
            // remains and already-removed chunks simply aren't in the list.
            var count=0
            for file in candidates{
                try validate(url,workspace)
                guard try bounded(markers[0],max:512)==tomb else{throw Failure.integrity}
                let values=try file.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey])
                guard values.isRegularFile==true,values.isSymbolicLink != true,try digest(bounded(file,max:2*1024*1024))==String(file.lastPathComponent.suffix(64)) else{throw Failure.integrity}
                try fm.removeItem(at:file);count+=1
            }
            return count
        }
    }
}
// END SHARED PORTABLE MEETING FOLDER


// BEGIN SHARED APPLE MEETING AUDIO IMPORT
// AVAudioFile decodes only an explicitly selected local audio file. No media URL,
// video rendering, source write, or whole-file PCM materialization is permitted.
final class AppleMeetingAudioImport {
    static let maxBytes=1024*1024*1024, maxDurationMs=90*60*1000
    private enum Failure:Error{case invalid,changed,cancelled}
    private struct Item {
        let url:URL,scope:String,token:String,size:Int,modified:Date,frames:Int64,rate:Double,channels:Int,scoped:Bool
        var nextIndex:Int=0
        var outputFrames:Int64{Int64((Double(frames)*16000/rate).rounded(.down))}
    }
    private let lock=NSLock();private var item:Item?;private var generation=0
    static func validScope(_ s:String)->Bool{s.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil}
    private func snapshot(_ url:URL)throws->(Int,Date){
        guard url.isFileURL else{throw Failure.invalid}
        let v=try url.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey,.contentModificationDateKey])
        guard v.isRegularFile==true,v.isSymbolicLink != true,let size=v.fileSize,size>0,size<=Self.maxBytes,let modified=v.contentModificationDate else{throw Failure.invalid}
        return(size,modified)
    }
    private func coordinate<T>(_ url:URL,_ work:@escaping(URL)throws->T)throws->T{
        var e:NSError?,result:Result<T,Error>?
        NSFileCoordinator().coordinate(readingItemAt:url,options:.withoutChanges,error:&e){local in result=Result{try work(local)}}
        if let e{throw e};guard let result else{throw Failure.invalid};return try result.get()
    }
    func open(url:URL,scope:String,requireSecurityScope:Bool)throws->[String:Any] {
        guard Self.validScope(scope),url.isFileURL else{throw Failure.invalid}
        lock.lock();let epoch=generation;let empty=item==nil;lock.unlock();guard empty else{throw Failure.invalid}
        let scoped=url.startAccessingSecurityScopedResource()
        guard scoped || !requireSecurityScope else{throw Failure.invalid}
        var retained=false;defer{if scoped && !retained{url.stopAccessingSecurityScopedResource()}}
        let token=UUID().uuidString.lowercased()
        let candidate=try coordinate(url){local -> Item in
            let (size,modified)=try self.snapshot(local)
            let audio=try AVAudioFile(forReading:local,commonFormat:.pcmFormatFloat32,interleaved:false)
            let rate=audio.processingFormat.sampleRate,channels=Int(audio.processingFormat.channelCount),frames=audio.length
            guard rate.isFinite,rate>=8000,rate<=192000,(1...2).contains(channels),frames>0,Double(frames)/rate<=Double(Self.maxDurationMs)/1000 else{throw Failure.invalid}
            let result=Item(url:url,scope:scope,token:token,size:size,modified:modified,frames:frames,rate:rate,channels:channels,scoped:scoped)
            guard result.outputFrames>0 else{throw Failure.invalid};return result
        }
        lock.lock();defer{lock.unlock()};guard epoch==generation,item==nil else{throw Failure.cancelled};item=candidate;retained=true
        return ["token":token,"size":candidate.size,"durationMs":Int((Double(candidate.outputFrames)/16).rounded()),"outputFrames":candidate.outputFrames]
    }
    func closeAll(){lock.lock();generation+=1;let old=item;item=nil;lock.unlock();if old?.scoped==true{old?.url.stopAccessingSecurityScopedResource()}}
    func close(token:String,scope:String){lock.lock();guard let old=item,old.token==token,old.scope==scope else{lock.unlock();return};generation+=1;item=nil;lock.unlock();if old.scoped{old.url.stopAccessingSecurityScopedResource()}}
    private func check(_ token:String,_ epoch:Int)throws{lock.lock();defer{lock.unlock()};guard generation==epoch,item?.token==token else{throw Failure.cancelled}}
    func next(token:String,scope:String,index:Int)throws->[String:Any]{
        lock.lock();let current=item,epoch=generation;lock.unlock()
        guard let current,current.token==token,current.scope==scope,current.nextIndex==index,index>=0,index<360 else{throw Failure.invalid}
        let start=Int64(index)*240000,count=Int(min(240000,current.outputFrames-start));guard count>0 else{throw Failure.invalid}
        let bytes=try coordinate(current.url){local -> Data in
            try self.check(token,epoch)
            let (size,modified)=try self.snapshot(local);guard size==current.size,modified==current.modified else{throw Failure.changed}
            let audio=try AVAudioFile(forReading:local,commonFormat:.pcmFormatFloat32,interleaved:false)
            guard audio.length==current.frames,audio.processingFormat.sampleRate==current.rate,Int(audio.processingFormat.channelCount)==current.channels else{throw Failure.changed}
            let ratio=current.rate/16000,first=Int64(floor(Double(start)*ratio)),last=min(current.frames,Int64(ceil(Double(start+Int64(count))*ratio))+1)
            guard last>first,last-first<=2880002,let pcm=AVAudioPCMBuffer(pcmFormat:audio.processingFormat,frameCapacity:AVAudioFrameCount(last-first)) else{throw Failure.invalid}
            audio.framePosition=first
            try audio.read(into:pcm,frameCount:AVAudioFrameCount(last-first))
            guard Int64(pcm.frameLength)==last-first,let channels=pcm.floatChannelData else{throw Failure.invalid}
            func sample(_ frame:Int64)->Double{let i=Int(max(first,min(last-1,frame))-first);var sum=0.0;for channel in 0..<current.channels{let v=Double(channels[channel][i]);sum += v.isFinite ? v:0};return sum/Double(current.channels)}
            var out=Data();out.reserveCapacity(44+count*2)
            func tag(_ text:String){out.append(contentsOf:text.utf8)}
            func u16(_ n:UInt16){out.append(UInt8(truncatingIfNeeded:n));out.append(UInt8(truncatingIfNeeded:n>>8))}
            func u32(_ n:UInt32){u16(UInt16(truncatingIfNeeded:n));u16(UInt16(truncatingIfNeeded:n>>16))}
            tag("RIFF");u32(UInt32(36+count*2));tag("WAVEfmt ");u32(16);u16(1);u16(1);u32(16000);u32(32000);u16(2);u16(16);tag("data");u32(UInt32(count*2))
            for i in 0..<count{
                if i%4096==0{try self.check(token,epoch)}
                let x=Double(start+Int64(i))*ratio,low=Int64(floor(x)),value:Double
                if ratio<=1{let frac=x-Double(low);value=sample(low)*(1-frac)+sample(low+1)*frac}
                else{let end=x+ratio;var sum=0.0;for frame in low..<Int64(ceil(end)){sum+=sample(frame)*max(0,min(end,Double(frame+1))-max(x,Double(frame)))};value=sum/ratio}
                let scaled=Int16(max(-32768,min(32767,(value*32768).rounded())))
                u16(UInt16(bitPattern:scaled))
            }
            let after=try self.snapshot(local);guard after.0==size,after.1==modified else{throw Failure.changed}
            return out
        }
        lock.lock();defer{lock.unlock()};guard generation==epoch,item?.token==token,item?.nextIndex==index else{throw Failure.cancelled};item?.nextIndex+=1
        return ["base64":bytes.base64EncodedString(),"index":index,"startMs":Int((Double(start)/16).rounded()),"durationMs":max(1,Int((Double(count)/16).rounded())),"frames":count,"done":start+Int64(count)==current.outputFrames]
    }
}
// END SHARED APPLE MEETING AUDIO IMPORT
