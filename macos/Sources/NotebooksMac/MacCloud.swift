import Foundation
import AppKit
import GoogleSignIn
import AuthenticationServices
final class MacCloud:NSObject,ASWebAuthenticationPresentationContextProviding{
 weak var window:NSWindow?;private var session:ASWebAuthenticationSession?,googleBusy=false,googleEpoch=0
 static var googleConfigured:Bool{guard let id=Bundle.main.object(forInfoDictionaryKey:"GIDClientID") as? String else{return false};return id.hasSuffix(".apps.googleusercontent.com") && id.count < 200 && !id.contains("REPLACE")}
 static var microsoftConfigured:Bool{guard let id=Bundle.main.object(forInfoDictionaryKey:"SOMMacMicrosoftClient") as? String else{return false};return UUID(uuidString:id) != nil}
 static var methods:[String]{var methods=[String]();if googleConfigured{methods += ["googleAuthorize","googleDisconnect"]};if microsoftConfigured{methods += ["authorize"]};return methods}
 func presentationAnchor(for session:ASWebAuthenticationSession)->ASPresentationAnchor{window ?? ASPresentationAnchor()}
 func call(_ method:String,_ a:[String:Any],_ reply:@escaping Reply){
  if method=="googleDisconnect",Self.googleConfigured{googleEpoch+=1;GIDSignIn.sharedInstance.signOut();reply([:],nil);return}
  if method=="googleAuthorize",Self.googleConfigured{
   guard !googleBusy,let requested=a["scopes"] as? [String],!requested.isEmpty,requested.count<=2,requested.allSatisfy({["https://www.googleapis.com/auth/drive.file","https://www.googleapis.com/auth/drive"].contains($0)}),let client=Bundle.main.object(forInfoDictionaryKey:"GIDClientID") as? String else{reply(nil,"Google authorization is unavailable");return}
   googleBusy=true;googleEpoch+=1;let epoch=googleEpoch,interactive=a["interactive"] as? Bool ?? false
   GIDSignIn.sharedInstance.configuration=GIDConfiguration(clientID:client)
   if a["force"] as? Bool==true{GIDSignIn.sharedInstance.signOut();if !interactive{googleBusy=false;reply(nil,"Google session expired. Reconnect.");return}}
   func done(_ user:GIDGoogleUser?,_ error:Error?){
    guard self.googleEpoch==epoch else{self.googleBusy=false;GIDSignIn.sharedInstance.signOut();reply(nil,"Google authorization changed");return}
    guard let user,error==nil else{self.googleBusy=false;reply(nil,"Google authorization unavailable");return}
    user.refreshTokensIfNeeded{refreshed,error in DispatchQueue.main.async{self.googleBusy=false;guard self.googleEpoch==epoch else{GIDSignIn.sharedInstance.signOut();reply(nil,"Google authorization changed");return};guard let refreshed,error==nil else{reply(nil,"Google authorization expired");return};reply(["accessToken":refreshed.accessToken.tokenString,"grantedScopes":refreshed.grantedScopes ?? []],nil)}}
   }
   func proceed(_ user:GIDGoogleUser?){DispatchQueue.main.async{
    guard self.googleEpoch==epoch else{done(nil,nil);return}
    if let user,Set(requested).isSubset(of:Set(user.grantedScopes ?? [])){done(user,nil);return}
    guard interactive,let window=self.window,window.isKeyWindow else{done(nil,nil);return}
    if let user{user.addScopes(requested,presenting:window){result,error in done(result?.user,error)}}
    else{GIDSignIn.sharedInstance.signIn(withPresenting:window,hint:nil,additionalScopes:requested){result,error in done(result?.user,error)}}
   }}
   if let user=GIDSignIn.sharedInstance.currentUser{proceed(user)}else{GIDSignIn.sharedInstance.restorePreviousSignIn{user,_ in proceed(user)}};return
  }
  if method=="authorize",Self.microsoftConfigured{
   guard session==nil,let raw=a["url"] as? String,let url=URL(string:raw),url.scheme=="https",url.host=="login.microsoftonline.com",url.path=="/consumers/oauth2/v2.0/authorize",url.user==nil,url.password==nil,url.port==nil,a["redirectUri"] as? String=="co.societyofmind.notebooks.mac://oauth",let query=URLComponents(url:url,resolvingAgainstBaseURL:false)?.queryItems,query.first(where:{$0.name=="client_id"})?.value==(Bundle.main.object(forInfoDictionaryKey:"SOMMacMicrosoftClient") as? String) else{reply(nil,"Microsoft authorization unavailable");return}
   let auth=ASWebAuthenticationSession(url:url,callbackURLScheme:"co.societyofmind.notebooks.mac"){[weak self] callback,error in DispatchQueue.main.async{self?.session=nil;guard error==nil,let callback,callback.scheme=="co.societyofmind.notebooks.mac",callback.host=="oauth",callback.path.isEmpty else{reply(nil,"Authorization cancelled");return};reply(["url":callback.absoluteString],nil)}}
   auth.presentationContextProvider=self;auth.prefersEphemeralWebBrowserSession=true;session=auth;if !auth.start(){session=nil;reply(nil,"Cannot start authorization")};return
  }
  reply(nil,"Configure the desktop OAuth registration before connecting.")
 }
}
/// Restricted no-redirect transport; bearer tokens can only reach the exact API hosts.
final class MacCloudRequest:NSObject,URLSessionDataDelegate{
 private var session:URLSession?,data=Data(),response:HTTPURLResponse?,ended=false
 private let max=200*1024*1024,reply:Reply,binary:Bool
 init(args:[String:Any],reply:@escaping Reply)throws{
  self.reply=reply;binary=args["responseType"] as? String=="arraybuffer";super.init()
  guard let raw=args["url"] as? String,raw.utf8.count<16384,let url=URL(string:raw),url.scheme=="https",url.user==nil,url.password==nil,url.port==nil,let host=url.host?.lowercased(),let method=args["method"] as? String,["GET","POST","PUT","DELETE","PATCH"].contains(method) else{throw URLError(.badURL)}
  let primary=["www.googleapis.com","graph.microsoft.com","login.microsoftonline.com"].contains(host),download=[".1drv.com",".onedrive.com",".sharepoint.com",".storage.live.com"].contains{host.hasSuffix($0)}
  guard primary||download else{throw URLError(.badURL)}
  var request=URLRequest(url:url);request.httpMethod=method;request.httpShouldHandleCookies=false;request.timeoutInterval=120
  for(key,value) in args["headers"] as? [String:String] ?? [:]{let low=key.lowercased();guard ["accept","authorization","content-type","content-range","range","if-match","if-none-match"].contains(low),value.utf8.count<16384,!value.contains("\r"),!value.contains("\n"),low != "authorization" || (primary && host != "login.microsoftonline.com") else{throw URLError(.badURL)};request.setValue(value,forHTTPHeaderField:key)}
  if let payload=args["data"] as? String{if args["dataType"] as? String=="file"{guard payload.utf8.count<=max*14/10,let bytes=Data(base64Encoded:payload),bytes.count<=max else{throw URLError(.dataLengthExceedsMaximum)};request.httpBody=bytes}else{guard payload.utf8.count<=max else{throw URLError(.dataLengthExceedsMaximum)};request.httpBody=Data(payload.utf8)}}
  let cfg=URLSessionConfiguration.ephemeral;cfg.httpShouldSetCookies=false;cfg.httpCookieStorage=nil;cfg.urlCredentialStorage=nil;cfg.urlCache=nil;cfg.timeoutIntervalForRequest=120;cfg.timeoutIntervalForResource=180
  let q=OperationQueue();q.maxConcurrentOperationCount=1;let s=URLSession(configuration:cfg,delegate:self,delegateQueue:q);session=s;s.dataTask(with:request).resume()
 }
 func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,newRequest request:URLRequest,completionHandler:@escaping(URLRequest?)->Void){completionHandler(nil)}
 func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive response:URLResponse,completionHandler:@escaping(URLSession.ResponseDisposition)->Void){guard let r=response as? HTTPURLResponse,r.expectedContentLength<=Int64(max)else{completionHandler(.cancel);return};self.response=r;completionHandler(.allow)}
 func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive data:Data){guard self.data.count+data.count<=max else{dataTask.cancel();return};self.data.append(data)}
 func urlSession(_ session:URLSession,task:URLSessionTask,didCompleteWithError error:Error?){guard !ended else{return};ended=true;defer{session.finishTasksAndInvalidate();self.session=nil};guard error==nil,let r=response else{reply(nil,"Cloud request failed");return};let headers=r.allHeaderFields.reduce(into:[String:String]()){res,pair in if let name=pair.key as? String{res[name]=String(describing:pair.value)}};reply(["status":r.statusCode,"headers":headers,"data":binary && (200..<300).contains(r.statusCode) ? data.base64EncodedString():String(decoding:data,as:UTF8.self)],nil)}
}
