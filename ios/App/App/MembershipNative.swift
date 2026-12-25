import Foundation
import StoreKit
import WebKit
import UIKit

/// StoreKit 2. Only the trusted MAIN app document can invoke payment UI;
/// untrusted lesson frames cannot initiate a purchase or read store receipts.
/// The app does not grant access locally, and finishes a transaction only
/// after the shared server has durably recorded its verified receipt.
@MainActor
final class MembershipNative: NSObject, WKScriptMessageHandlerWithReply {
    private let trusted: (WKFrameInfo) -> Bool
    private let bundle: String
    private let appOrigin: String
    private let monthly="som.plus.monthly", introductory="som.plus.monthly.intro", lifetime="som.plus.lifetime"
    private var busy=false
    private var transactions:[UInt64:Transaction]=[:]
    private var listener:Task<Void,Never>?
    private var accepting=true
    private var generation=0
    init(bundle:String,origin:String,trusted:@escaping(WKFrameInfo)->Bool) {
        self.bundle=bundle;appOrigin=origin;self.trusted=trusted;super.init()
        // Hold verified transactions in memory for a later server-approved
        // finish; unfinished/current entitlements are also queried on resume.
        listener=Task { [weak self] in
            for await result in Transaction.updates {
                guard !Task.isCancelled,let self else{return}
                if case .verified(let transaction)=result,self.kind(transaction.productID) != nil {
                    self.transactions[transaction.id]=transaction
                    if self.transactions.count>128 { self.transactions.removeValue(forKey:self.transactions.keys.sorted().first!) }
                }
            }
        }
    }
    deinit { listener?.cancel() }
    func install(in controller:WKUserContentController) {
        controller.addScriptMessageHandler(self,contentWorld:.page,name:"somStoreKit")
        let script="""
        (()=>{if(window.top!==window||location.origin!=='\(appOrigin)')return;const h=window.webkit?.messageHandlers?.somStoreKit;if(!h)return;
        const api={store:'apple'};for(const method of ['products','purchase','restore','finish','manage'])api[method]=(options={})=>h.postMessage({method,...options});
        Object.defineProperty(window,'somIOSMembershipBridge',{value:Object.freeze(api),writable:false,configurable:false});})();
        """
        controller.addUserScript(WKUserScript(source:script,injectionTime:.atDocumentStart,forMainFrameOnly:true))
    }
    func navigationDidStart(){generation+=1;accepting=false}
    func navigationDidCommit(){accepting=true}
    func navigationDidFail(){accepting=true}
    private func kind(_ id:String)->String? {
        if id==lifetime{return "lifetime"}
        if id==monthly||id==introductory{return "monthly"}
        return nil
    }
    private func quote(_ product:Product) async -> [String:Any]? {
        guard let kind=kind(product.id),product.price>0 else{return nil}
        if kind=="lifetime"{
            guard product.type == .nonConsumable else{return nil}
            return ["id":product.id,"kind":kind,"price":product.displayPrice,"trial":false,"offer":NSNull()]
        }
        guard product.type == .autoRenewable,let subscription=product.subscription,subscription.subscriptionPeriod.unit == .month,subscription.subscriptionPeriod.value == 1 else{return nil}
        let trial:Bool
        if product.id==introductory {
            // Never label a misconfigured offer a free trial.
            if let offer=subscription.introductoryOffer,offer.paymentMode == .freeTrial,offer.period.unit == .month,offer.period.value == 3,offer.periodCount == 1 {
                trial=await subscription.isEligibleForIntroOffer
            } else {return nil}
        } else {
            // This SKU intentionally has no introductory offer. It is used
            // once the Society of Mind account has previously subscribed.
            guard subscription.introductoryOffer==nil else{return nil}
            trial=false
        }
        return ["id":product.id,"kind":kind,"price":product.displayPrice,"trial":trial,"offer":NSNull()]
    }
    private func storeProducts() async throws -> [Product] {
        try await Product.products(for:[monthly,introductory,lifetime])
    }
    private func receipt(_ transaction:Transaction)->[String:Any]? {
        guard let kind=kind(transaction.productID),transaction.ownershipType == .purchased else{return nil}
        transactions[transaction.id]=transaction
        return ["store":"apple","kind":kind,"reference":String(transaction.id)]
    }
    private func restore(interactive:Bool) async throws -> [[String:Any]] {
        if interactive { try await AppStore.sync() }
        var result:[[String:Any]]=[],seen=Set<UInt64>()
        for await verification in Transaction.currentEntitlements {
            if case .verified(let tx)=verification,seen.insert(tx.id).inserted,let r=receipt(tx){result.append(r)}
        }
        // Do not finish anything here. The server will explicitly approve it.
        for await verification in Transaction.unfinished {
            if case .verified(let tx)=verification,seen.insert(tx.id).inserted,let r=receipt(tx){result.append(r)}
        }
        return result
    }
    private func launch(_ body:[String:Any]) async throws -> [String:Any] {
        guard !busy,let id=body["product"] as? String,let selectedKind=body["kind"] as? String,kind(id)==selectedKind,
              let price=body["price"] as? String,price.count<=80,
              let claimedTrial=body["trial"] as? Bool,
              let raw=body["accountToken"] as? String,let account=UUID(uuidString:raw) else{return ["notLaunched":true]}
        busy=true;defer{busy=false}
        let products=try await storeProducts();guard let p=products.first(where:{$0.id==id}),let fresh=await quote(p),
            fresh["price"] as? String==price,fresh["trial"] as? Bool==claimedTrial else{return ["notLaunched":true]}
        // Only a StoreKit confirmation sheet can charge. The client never
        // trusts a typed price or purchase without fresh store metadata.
        let outcome=try await p.purchase(options:[.appAccountToken(account)])
        switch outcome {
        case .success(let verification):
            guard case .verified(let tx)=verification,let row=receipt(tx) else{throw StoreFailure.unverified}
            return ["receipts":[row]]
        case .pending: return ["pending":true]
        case .userCancelled: return ["cancelled":true]
        @unknown default: throw StoreFailure.unverified
        }
    }
    private enum StoreFailure:Error {case unverified,unavailable}
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,
                               replyHandler:@escaping(Any?,String?)->Void) {
        guard accepting,message.name=="somStoreKit",message.frameInfo.isMainFrame,trusted(message.frameInfo),
              let body=message.body as? [String:Any],let method=body["method"] as? String,
              ["products","purchase","restore","finish","manage"].contains(method) else{replyHandler(nil,"Store request rejected.");return}
        guard Bundle.main.bundleIdentifier==bundle else{
            if method=="products"{replyHandler(["store":"apple","products":[]],nil)}
            else{replyHandler(nil,"StoreKit is unavailable in this build.")}
            return
        }
        let epoch=generation
        Task { [weak self] in
            guard let self else{replyHandler(nil,"Store session ended.");return}
            do {
                var reply:[String:Any]
                switch method {
                case "products":
                    var rows:[[String:Any]]=[]
                    for p in try await storeProducts(){if let q=await quote(p){rows.append(q)}}
                    reply=["store":"apple","products":rows]
                case "purchase":reply=try await launch(body)
                case "restore":reply=["receipts":try await restore(interactive:body["interactive"] as? Bool==true)]
                case "finish":
                    // The caller must have obtained receipt-specific server
                    // verification. The origin is restricted, and only locally
                    // verified known StoreKit transactions can be finished.
                    guard let reference=body["reference"] as? String,let id=UInt64(reference),let tx=transactions[id] else{throw StoreFailure.unverified}
                    await tx.finish();transactions.removeValue(forKey:id);reply=["ok":true]
                case "manage":
                    guard let scene=UIApplication.shared.connectedScenes.compactMap({$0 as? UIWindowScene}).first(where:{$0.activationState == .foregroundActive}) else{throw StoreFailure.unavailable}
                    try await AppStore.showManageSubscriptions(in:scene);reply=["ok":true]
                default: throw StoreFailure.unavailable
                }
                if epoch != generation {replyHandler(nil,"Page changed during store request. Restore purchases from the original account.");return}
                replyHandler(reply,nil)
            }catch{
                // Subsequent restore queries recover any purchase that
                // completed while the UI or network was interrupted.
                replyHandler(nil,"App Store could not finish the request. Check or restore purchases before trying again.")
            }
        }
    }
}
