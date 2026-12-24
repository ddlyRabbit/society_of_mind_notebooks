import Foundation
import Capacitor
import AuthenticationServices
import CryptoKit
import Security
import UIKit

private final class AccountNoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,newRequest request:URLRequest,completionHandler:@escaping @Sendable (URLRequest?)->Void){completionHandler(nil)}
}

@objc(AccountNative)
public final class AccountNative: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    public let identifier="AccountNative"
    public let jsName="AccountNative"
    public let pluginMethods:[CAPPluginMethod]=["signIn","getSession","requestMembership","signOut","deleteAccount"].map{CAPPluginMethod(name:$0,returnType:CAPPluginReturnPromise)}
    private let api="https://api.societyofmind.co"
    private let key:[String:Any]=[kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"co.societyofmind.notebooks.account",kSecAttrAccount as String:"session"]
    private let network=URLSession(configuration:.ephemeral,delegate:AccountNoRedirect(),delegateQueue:nil)
    private var browser:ASWebAuthenticationSession?
    private var apple:ASAuthorizationController?
    private var active:CAPPluginCall?
    private var appleChallenge:String?
    private var appleBearer:String?
    private enum Failure:Error {case invalid, unavailable}
    private func random()throws->String{var b=[UInt8](repeating:0,count:32);guard SecRandomCopyBytes(kSecRandomDefault,b.count,&b)==errSecSuccess else{throw Failure.unavailable};return b64(Data(b))}
    private func b64(_ b:Data)->String{b.base64EncodedString().replacingOccurrences(of:"+",with:"-").replacingOccurrences(of:"/",with:"_").replacingOccurrences(of:"=",with:"")}
    private func proof(_ s:String,_ n:Int)->Bool{s.range(of:"^[A-Za-z0-9_-]{\(n)}$",options:.regularExpression) != nil}
    private func readToken()->String?{var q=key;q[kSecReturnData as String]=true;q[kSecMatchLimit as String]=kSecMatchLimitOne;var r:CFTypeRef?;guard SecItemCopyMatching(q as CFDictionary,&r)==errSecSuccess,let d=r as? Data,let t=String(data:d,encoding:.utf8),proof(t,43)else{return nil};return t}
    private func clear(){SecItemDelete(key as CFDictionary)}
    private func save(_ token:String)throws{guard proof(token,43)else{throw Failure.invalid};var item=key;item[kSecValueData as String]=Data(token.utf8);item[kSecAttrAccessible as String]=kSecAttrAccessibleWhenUnlockedThisDeviceOnly;clear();guard SecItemAdd(item as CFDictionary,nil)==errSecSuccess else{throw Failure.unavailable}}
    private func request(_ path:String,method:String="GET",body:[String:Any]?=nil,bearer:String?=nil)async throws->[String:Any]{
        guard let url=URL(string:api+path),url.host=="api.societyofmind.co",url.scheme=="https" else{throw Failure.invalid}
        var req=URLRequest(url:url);req.httpMethod=method;req.timeoutInterval=30;req.setValue("application/json",forHTTPHeaderField:"Accept")
        if let bearer{req.setValue("Bearer "+bearer,forHTTPHeaderField:"Authorization")}
        if method=="POST"{let data=try JSONSerialization.data(withJSONObject:body ?? [:]);guard data.count<=65536 else{throw Failure.invalid};req.httpBody=data;req.setValue("application/json",forHTTPHeaderField:"Content-Type")}
        let (data,res)=try await network.data(for:req);guard let status=res as? HTTPURLResponse else{throw Failure.invalid}
        if status.statusCode==401,let bearer,bearer==readToken(){clear()}
        guard (200..<300).contains(status.statusCode),data.count<=262144 else{throw Failure.unavailable}
        if data.isEmpty{return [:]};guard let json=try JSONSerialization.jsonObject(with:data) as? [String:Any]else{throw Failure.invalid};return json
    }
    private func metadata(_ json:[String:Any])throws->[String:Any]{
        guard let user=json["user"] as? [String:Any],let id=user["canonicalId"] as? String,UUID(uuidString:id) != nil else{throw Failure.invalid}
        return ["canonicalId":id,"user":user]
    }
    private func finish(_ json:[String:Any],call:CAPPluginCall)throws{let meta=try metadata(json);guard let t=json["token"] as? String else{throw Failure.invalid};try save(t);call.resolve(meta)}
    private func anchor()->ASPresentationAnchor{bridge?.viewController?.view.window ?? ASPresentationAnchor()}
    public func presentationAnchor(for session:ASWebAuthenticationSession)->ASPresentationAnchor{anchor()}
    public func presentationAnchor(for controller:ASAuthorizationController)->ASPresentationAnchor{anchor()}
    @objc func signIn(_ call:CAPPluginCall){DispatchQueue.main.async{
        guard self.active==nil else{call.reject("Another sign-in is active.");return}
        self.active=call
        Task{@MainActor in
            do{
                let provider=call.getString("provider") ?? "google",link=call.getBool("link") ?? false
                let bearer=link ? self.readToken():nil
                if link && bearer==nil{throw Failure.invalid}
                if provider=="apple"{
                    let info=try await self.request("/account/apple/challenge",method:"POST",body:["platform":"notebooks-ios","purpose":link ? "link":"sign-in"],bearer:bearer)
                    guard let nonce=info["nonce"] as? String,let challenge=info["challenge"] as? String,self.proof(nonce,43),self.proof(challenge,43) else{throw Failure.invalid}
                    self.appleChallenge=challenge;self.appleBearer=bearer
                    let request=ASAuthorizationAppleIDProvider().createRequest();request.nonce=nonce;request.requestedScopes=[]
                    let ctrl=ASAuthorizationController(authorizationRequests:[request]);ctrl.delegate=self;ctrl.presentationContextProvider=self;self.apple=ctrl;ctrl.performRequests()
                }else if provider=="google"{
                    let verifier=try self.random(),nonce=try self.random(),challenge=self.b64(Data(SHA256.hash(data:Data(verifier.utf8))))
                    var endpoint=self.api+"/notebooks-ios-login?state="+nonce+"&challenge="+challenge
                    if let bearer{let link=try await self.request("/account/link/google",method:"POST",body:["confirm":"LINK GOOGLE"],bearer:bearer);guard let code=link["code"] as? String,self.proof(code,43)else{throw Failure.invalid};endpoint+="&link="+code}
                    guard let url=URL(string:endpoint)else{throw Failure.invalid}
                    let browser=ASWebAuthenticationSession(url:url,callbackURLScheme:"co.societyofmind.notebooks"){[weak self] callback,error in
                        guard let self else{return};Task{@MainActor in
                            defer{self.browser=nil;self.active=nil}
                            do{guard error==nil,let callback,let parts=URLComponents(url:callback,resolvingAgainstBaseURL:false),parts.scheme=="co.societyofmind.notebooks",parts.host=="account",parts.query==nil,parts.fragment==nil,parts.user==nil,parts.password==nil,parts.port==nil,!parts.percentEncodedPath.contains("%")else{throw Failure.invalid}
                                let p=parts.path.split(separator:"/");guard p.count==2,p[0]==nonce,self.proof(String(p[1]),32)else{throw Failure.invalid}
                                let json=try await self.request("/notebooks-ios-session",method:"POST",body:["code":String(p[1]),"nonce":nonce,"verifier":verifier]);try self.finish(json,call:call)
                            }catch{call.reject("Sign-in cancelled or failed.")}
                        }
                    }
                    browser.presentationContextProvider=self;browser.prefersEphemeralWebBrowserSession=true;self.browser=browser
                    guard browser.start() else{throw Failure.unavailable}
                }else{throw Failure.invalid}
            }catch{self.active=nil;self.browser=nil;call.reject("Could not start secure sign-in.")}
        }
    }}
    public func authorizationController(controller:ASAuthorizationController,didCompleteWithAuthorization authorization:ASAuthorization){
        Task{@MainActor in
            guard let call=active else{return}
            defer{active=nil;apple=nil;appleChallenge=nil;appleBearer=nil}
            do{guard let credential=authorization.credential as? ASAuthorizationAppleIDCredential,let code=credential.authorizationCode,let id=credential.identityToken,let c=String(data:code,encoding:.utf8),let j=String(data:id,encoding:.utf8),let challenge=appleChallenge else{throw Failure.invalid}
                let json=try await request("/account/apple/complete",method:"POST",body:["platform":"notebooks-ios","challenge":challenge,"authorizationCode":c,"identityToken":j],bearer:appleBearer);try finish(json,call:call)
            }catch{call.reject("Apple sign-in failed.")}
        }
    }
    public func authorizationController(controller:ASAuthorizationController,didCompleteWithError error:Error){DispatchQueue.main.async{self.active?.reject("Apple sign-in cancelled.");self.active=nil;self.apple=nil;self.appleChallenge=nil;self.appleBearer=nil}}
    @objc func getSession(_ call:CAPPluginCall){Task{@MainActor in do{guard let t=readToken()else{call.resolve();return};call.resolve(try metadata(await request("/account/me",bearer:t)))}catch{if readToken()==nil{call.resolve()}else{call.reject("Account status unavailable.")}}}}
    @objc func requestMembership(_ call:CAPPluginCall){Task{@MainActor in do{guard let t=readToken(),let path=call.getString("path"),path.range(of:"^/membership/v1/(status|begin|pending|cancel|verify)$",options:.regularExpression) != nil else{throw Failure.invalid};let method=call.getString("method") ?? "GET";guard ["GET","POST"].contains(method)else{throw Failure.invalid};call.resolve(try await request(path,method:method,body:call.getObject("body")?.mapValues{$0 as Any},bearer:t))}catch{call.reject("Membership request failed.")}}}
    @objc func signOut(_ call:CAPPluginCall){Task{@MainActor in if let t=readToken(){_ = try? await request("/logout",method:"POST",bearer:t)};clear();call.resolve()}}
    @objc func deleteAccount(_ call:CAPPluginCall){Task{@MainActor in do{guard let t=readToken(),call.getString("confirm")=="DELETE MY ACCOUNT"else{throw Failure.invalid};let result=try await request("/account/delete",method:"POST",body:["confirm":"DELETE MY ACCOUNT"],bearer:t);clear();call.resolve(result)}catch{call.reject("Deletion request failed. Your account was not confirmed deleted.")}}}
}
