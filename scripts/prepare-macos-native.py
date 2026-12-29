#!/usr/bin/env python3
"""Extract exact reviewed, platform-independent native cores into ignored Mac build inputs."""
from pathlib import Path
import re
root=Path(__file__).resolve().parents[1]
app=root/'ios/App/App'
out=root/'macos/Sources/NotebooksMac'
speech=(app/'MeetingInferenceNative.swift').read_text().split('@objc(MeetingInferenceNative)')[0]
assert 'class MeetingWhisperEngine' in speech and 'CAPPlugin' not in speech
speech=speech.replace('import Capacitor\n','')
speech=re.sub(r'^private (struct|enum|final class) ',r'\1 ',speech,flags=re.M)
(out/'GeneratedInference.swift').write_text('// Generated from iOS reviewed source; do not edit.\n'+speech)
record=(app/'MeetingNative.swift').read_text().split('private final class MeetingRecorder:')[1]
record='import Foundation\nimport AVFoundation\nimport AppKit\nfinal class MeetingRecorder:'+record
record=re.sub(r'^        NotificationCenter.default.addObserver.*(?:AVAudioSession|UIApplication).*\n','',record,flags=re.M)
record=re.sub(r'    private func activateAudio\(\)throws\{.*?\n    \}', '    private func activateAudio()throws{}',record,flags=re.S)
record=re.sub(r'    private func deactivate\(\)\{[^\n]*\}', '    private func deactivate(){}',record)
record=record.replace('UIApplication.shared.applicationState == .active','NSApp.isActive').replace(',options:[.atomic,.completeFileProtectionUntilFirstUserAuthentication]',',options:.atomic').replace('FileProtectionType.completeUntilFirstUserAuthentication','0o700').replace('.protectionKey:0o700','.posixPermissions:0o700')
record=record.replace('try fm.setAttributes([.posixPermissions:0o700],ofItemAtPath:final.path)','try fm.setAttributes([.posixPermissions:0o600],ofItemAtPath:final.path)')
record=re.sub(r'^    @objc private func (interruption|reset|back)\(.*\n','',record,flags=re.M)
assert not any(x in record for x in ('UIKit','AVAudioSession','UIApplication','FileProtectionType','completeFileProtection'))
(out/'GeneratedDownloads.swift').write_text('// Generated from iOS reviewed source; do not edit.\n'+(app/'ModelDownloads.swift').read_text())
(out/'GeneratedOnScreen.swift').write_text('// Generated from iOS reviewed source; do not edit.\n'+(app/'OnScreen.swift').read_text())
(out/'GeneratedNeuralSpeech.swift').write_text('// Generated from iOS reviewed source; do not edit.\n'+(app/'NeuralSpeech.swift').read_text())
(out/'GeneratedGapless.swift').write_text('// Generated from iOS reviewed source; do not edit.\n'+(app/'GaplessAudio.swift').read_text())
(out/'GeneratedCapture.swift').write_text('// Generated Mac port of iOS finalized chunk journal.\n'+record)
# Same shared-account proof exchange and StoreKit receipt/lease gates as iOS,
# using a separate desktop callback and bundle; never expose unless registered.
account=(app/'AccountNative.swift').read_text().replace('import Capacitor\n','').replace('import UIKit','import AppKit')
account=account.replace('@objc(AccountNative)\npublic final class AccountNative: CAPPlugin, CAPBridgedPlugin,','final class MacAccount: NSObject,')
a=account.index('    public let identifier=');b=account.index('    private let api=',a)
account=account[:a]+'''    weak var window:NSWindow?
    static let enabled=Bundle.main.object(forInfoDictionaryKey:"SOMMacSharedAccountEnabled") as? Bool==true
    static let methods=["signIn","getSession","requestMembership","signOut","deleteAccount"]
    func call(_ method:String,_ args:[String:Any],_ reply:@escaping Reply){
        guard Self.enabled else{reply(nil,"Desktop account registration required");return}
        let call=MacAccountCall(args,reply)
        switch method{case "signIn":signIn(call);case "getSession":getSession(call);case "requestMembership":requestMembership(call);case "signOut":signOut(call);case "deleteAccount":deleteAccount(call);default:reply(nil,"Invalid account action")}
    }
'''+account[b:]
account=account.replace('CAPPluginCall','MacAccountCall').replace('@objc func ','func ').replace('bridge?.viewController?.view.window ?? ASPresentationAnchor()','window ?? ASPresentationAnchor()')
account=account.replace('notebooks-ios','notebooks-macos').replace('co.societyofmind.notebooks.account','co.societyofmind.notebooks.mac.account').replace('callbackURLScheme:"co.societyofmind.notebooks"','callbackURLScheme:"co.societyofmind.notebooks.mac"').replace('parts.scheme=="co.societyofmind.notebooks"','parts.scheme=="co.societyofmind.notebooks.mac"')
account=account.replace('kSecAttrAccount as String:"session"]','kSecAttrAccount as String:"session",kSecUseDataProtectionKeychain as String:true]')
assert not any(x in account for x in ('CAPPlugin','UIKit','bridge?.viewController','notebooks-ios'))
account+="""
private final class MacAccountCall {
 let args:[String:Any],reply:Reply
 init(_ args:[String:Any],_ reply:@escaping Reply){self.args=args;self.reply=reply}
 func getString(_ key:String)->String?{args[key] as? String}
 func getBool(_ key:String)->Bool?{args[key] as? Bool}
 func getObject(_ key:String)->[String:Any]?{args[key] as? [String:Any]}
 func resolve(_ value:[String:Any]=[:]){reply(value,nil)}
 func reject(_ error:String){reply(nil,error)}
}
"""
# Methods using private call shim may not have internal visibility.
account=account.replace('func signIn(_ call:MacAccountCall)','private func signIn(_ call:MacAccountCall)').replace('func getSession(_ call:MacAccountCall)','private func getSession(_ call:MacAccountCall)').replace('func requestMembership(_ call:MacAccountCall)','private func requestMembership(_ call:MacAccountCall)').replace('func signOut(_ call:MacAccountCall)','private func signOut(_ call:MacAccountCall)').replace('func deleteAccount(_ call:MacAccountCall)','private func deleteAccount(_ call:MacAccountCall)')
(out/'GeneratedAccount.swift').write_text('// Generated Mac account port of iOS; explicit registration required.\n'+account)
membership=(app/'MembershipNative.swift').read_text().replace('import UIKit','import AppKit').replace('final class MembershipNative:','final class MacMembershipNative:')
membership=membership.replace('guard let scene=UIApplication.shared.connectedScenes.compactMap({$0 as? UIWindowScene}).first(where:{$0.activationState == .foregroundActive}) else{throw StoreFailure.unavailable}\n                    try await AppStore.showManageSubscriptions(in:scene);reply=["ok":true]','guard let url=URL(string:"https://apps.apple.com/account/subscriptions"),NSWorkspace.shared.open(url) else{throw StoreFailure.unavailable};reply=["ok":true]')
assert not any(x in membership for x in ('UIKit','UIApplication','UIWindowScene'))
(out/'GeneratedMembership.swift').write_text('// Generated Mac StoreKit receipt-gated source; explicit store setup required.\n'+membership)

folder=(app/'WorkspaceNative.swift').read_text().split('// BEGIN SHARED PORTABLE MEETING FOLDER')[1].split('// END SHARED PORTABLE MEETING FOLDER')[0]
assert 'enum PortableMeetingFolder' in folder and 'CAPPlugin' not in folder
(out/'GeneratedPortableFolder.swift').write_text('import Foundation\nimport CryptoKit\nimport Darwin\n'+folder)

audio=(app/'WorkspaceNative.swift').read_text().split('// BEGIN SHARED APPLE MEETING AUDIO IMPORT')[1].split('// END SHARED APPLE MEETING AUDIO IMPORT')[0]
assert 'class AppleMeetingAudioImport' in audio
(out/'GeneratedAudioImport.swift').write_text('import Foundation\nimport AVFoundation\n'+audio)
