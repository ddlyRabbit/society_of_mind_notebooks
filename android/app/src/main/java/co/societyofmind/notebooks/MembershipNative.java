package co.societyofmind.notebooks;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.android.billingclient.api.*;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.function.Consumer;

// No @PluginMethod or JavascriptInterface purchase entry points. Only the
// exact trusted top-level app document may request the Play sheet.
@CapacitorPlugin(name="MembershipNative")
public final class MembershipNative extends Plugin {
    private static final String ORIGIN="https://localhost";
    private static final String STORE_PACKAGE="co.societyofmind.notebooks";
    private static final String MONTH="som_plus_monthly",LIFETIME="som_plus_lifetime",BASE_PLAN="monthly",TRIAL="trial-3m";
    private BillingClient client;
    private final ArrayList<Consumer<Boolean>> connecting=new ArrayList<>();
    private Request pending;
    private static final class Request {
        final String id;
        final JavaScriptReplyProxy reply;
        final JSONObject data;
        Request(String id,JavaScriptReplyProxy reply,JSONObject data){this.id=id;this.reply=reply;this.data=data;}
    }
    private static JSONObject json(Object...args){
        JSONObject o=new JSONObject();
        try{for(int i=0;i<args.length;i+=2)o.put((String)args[i],args[i+1]==null?JSONObject.NULL:args[i+1]);}catch(Exception ignored){}
        return o;
    }
    private void done(Request request,JSONObject value){try{request.reply.postMessage(json("id",request.id,"result",value).toString());}catch(Exception ignored){}}
    private void fail(Request request,String reason){try{request.reply.postMessage(json("id",request.id,"error",reason).toString());}catch(Exception ignored){}}

    @Override public void load(){
        if(!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))return;
        try{
            WebViewCompat.addWebMessageListener(bridge.getWebView(),"somMembershipBridge",Collections.singleton(ORIGIN),
                (view,message,origin,mainFrame,reply)->{
                    if(!mainFrame||!ORIGIN.equals(origin.getScheme()+"://"+origin.getEncodedAuthority())||message.getType()!=WebMessageCompat.TYPE_STRING)return;
                    String raw=message.getData();if(raw==null||raw.length()>8192)return;
                    try{
                        JSONObject d=new JSONObject(raw);String id=d.optString("id");
                        if(!id.matches("[A-Za-z0-9_-]{1,80}"))return;
                        Request request=new Request(id,reply,d);
                        getActivity().runOnUiThread(()->dispatch(request));
                    }catch(Exception ignored){}
                });
        }catch(Exception ignored){}
    }
    private boolean correctPackage(){return "release".equals(BuildConfig.BUILD_TYPE)&&STORE_PACKAGE.equals(getActivity().getPackageName());}
    private void dispatch(Request r){
        String method=r.data.optString("method");
        if(!correctPackage()){
            if("products".equals(method))done(r,json("store","google","products",new JSONArray()));
            else if("purchase".equals(method))done(r,json("notLaunched",true));
            else if("restore".equals(method))done(r,json("receipts",new JSONArray()));
            else fail(r,"Google Play purchases are not available in this build.");
            return;
        }
        if("manage".equals(method)){
            try{Intent i=new Intent(Intent.ACTION_VIEW,Uri.parse("https://play.google.com/store/account/subscriptions"));i.setPackage("com.android.vending");getActivity().startActivity(i);done(r,json("ok",true));}
            catch(Exception e){fail(r,"Open Google Play to manage your subscriptions.");}
            return;
        }
        if("finish".equals(method)){done(r,json("ok",true));return;} // only server acknowledges Play purchases
        if(!java.util.Arrays.asList("products","purchase","restore").contains(method)){fail(r,"Unknown store request.");return;}
        connect(ok->{
            if(!ok){
                if("products".equals(method))done(r,json("store","google","products",new JSONArray()));
                else if("purchase".equals(method))done(r,json("notLaunched",true));
                else fail(r,"Google Play is currently unavailable.");
                return;
            }
            if("products".equals(method))loadQuotes(quotes->{JSONArray rows=new JSONArray();for(Quote q:quotes)rows.put(q.json());done(r,json("store","google","products",rows));},()->fail(r,"Google Play pricing is unavailable."));
            else if("restore".equals(method))restore(r);
            else launch(r);
        });
    }
    private void connect(Consumer<Boolean> result){
        if(client!=null&&client.isReady()){result.accept(true);return;}
        connecting.add(result);if(connecting.size()>1)return;
        try{
            if(client==null)client=BillingClient.newBuilder(getActivity())
                .setListener(this::purchasesUpdated)
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .enableAutoServiceReconnection().build();
            client.startConnection(new BillingClientStateListener(){
                @Override public void onBillingSetupFinished(BillingResult r){connectionResult(r.getResponseCode()==BillingClient.BillingResponseCode.OK);}
                @Override public void onBillingServiceDisconnected(){if(!connecting.isEmpty())connectionResult(false);}
            });
        }catch(Exception e){connectionResult(false);}
    }
    private void connectionResult(boolean ok){List<Consumer<Boolean>> waiting=new ArrayList<>(connecting);connecting.clear();for(Consumer<Boolean> c:waiting)c.accept(ok);}

    private static final class Quote{
        final ProductDetails details;final String kind,price,offer,offerToken;final boolean trial;
        Quote(ProductDetails details,String kind,String price,boolean trial,String offer,String token){this.details=details;this.kind=kind;this.price=price;this.trial=trial;this.offer=offer;this.offerToken=token;}
        JSONObject json(){return MembershipNative.json("id",details.getProductId(),"kind",kind,"price",price,"trial",trial,"offer",offer);}
    }
    private static ProductDetails.PricingPhase regular(List<ProductDetails.PricingPhase> phases){
        if(phases.isEmpty())return null;
        ProductDetails.PricingPhase p=phases.get(phases.size()-1);
        return p.getPriceAmountMicros()>0&&"P1M".equals(p.getBillingPeriod())&&p.getRecurrenceMode()==ProductDetails.RecurrenceMode.INFINITE_RECURRING?p:null;
    }
    private void loadQuotes(Consumer<List<Quote>> onSuccess,Runnable error){
        final ArrayList<Quote> quotes=new ArrayList<>();
        query(MONTH,BillingClient.ProductType.SUBS,subs->{
            for(ProductDetails item:subs){
                if(!MONTH.equals(item.getProductId())||item.getSubscriptionOfferDetails()==null)continue;
                for(ProductDetails.SubscriptionOfferDetails o:item.getSubscriptionOfferDetails()){
                    if(!BASE_PLAN.equals(o.getBasePlanId())||o.getOfferToken()==null||o.getOfferToken().isEmpty())continue;
                    List<ProductDetails.PricingPhase> p=o.getPricingPhases().getPricingPhaseList();
                    ProductDetails.PricingPhase recurring=regular(p);if(recurring==null)continue;
                    if(o.getOfferId()==null&&p.size()==1)quotes.add(new Quote(item,"monthly",recurring.getFormattedPrice(),false,null,o.getOfferToken()));
                    else if(TRIAL.equals(o.getOfferId())&&p.size()==2&&p.get(0).getPriceAmountMicros()==0&&"P3M".equals(p.get(0).getBillingPeriod())&&(p.get(0).getRecurrenceMode()==ProductDetails.RecurrenceMode.FINITE_RECURRING&&p.get(0).getBillingCycleCount()==1||p.get(0).getRecurrenceMode()==ProductDetails.RecurrenceMode.NON_RECURRING&&p.get(0).getBillingCycleCount()==0))
                        quotes.add(new Quote(item,"monthly",recurring.getFormattedPrice(),true,TRIAL,o.getOfferToken()));
                }
            }
            query(LIFETIME,BillingClient.ProductType.INAPP,products->{
                for(ProductDetails item:products){
                    if(!LIFETIME.equals(item.getProductId()))continue;
                    ProductDetails.OneTimePurchaseOfferDetails o=item.getOneTimePurchaseOfferDetails();
                    if(o!=null&&o.getPriceAmountMicros()>0&&o.getFormattedPrice()!=null)quotes.add(new Quote(item,"lifetime",o.getFormattedPrice(),false,null,o.getOfferToken()));
                }
                onSuccess.accept(quotes);
            },error);
        },error);
    }
    private void query(String id,String type,Consumer<List<ProductDetails>> callback,Runnable error){
        try{
            QueryProductDetailsParams params=QueryProductDetailsParams.newBuilder().setProductList(Collections.singletonList(QueryProductDetailsParams.Product.newBuilder().setProductId(id).setProductType(type).build())).build();
            client.queryProductDetailsAsync(params,(r,response)->{
                if(r.getResponseCode()!=BillingClient.BillingResponseCode.OK){error.run();return;}
                callback.accept(response.getProductDetailsList());
            });
        }catch(Exception e){error.run();}
    }
    private void launch(Request r){
        if(pending!=null){fail(r,"A store purchase is already open.");return;}
        final String account=r.data.optString("accountToken"),kind=r.data.optString("kind"),id=r.data.optString("product"),price=r.data.optString("price");
        final String offer=r.data.isNull("offer")?null:r.data.optString("offer",null);
        final boolean trial=r.data.optBoolean("trial",false);
        if(!account.matches("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")||price.isEmpty()||price.length()>80||!(("monthly".equals(kind)&&MONTH.equals(id))||("lifetime".equals(kind)&&LIFETIME.equals(id)))){
            done(r,json("notLaunched",true));return;
        }
        pending=r;
        // Never persist ProductDetails or an outdated offer token. Re-query
        // immediately before presenting Play's own confirmation sheet.
        loadQuotes(quotes->{
            if(pending!=r)return;
            Quote selected=null;
            for(Quote q:quotes)if(q.details.getProductId().equals(id)&&q.kind.equals(kind)&&q.price.equals(price)&&q.trial==trial&&java.util.Objects.equals(q.offer,offer)){selected=q;break;}
            if(selected==null){pending=null;done(r,json("notLaunched",true));return;}
            try{
                BillingFlowParams.ProductDetailsParams.Builder item=BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(selected.details);
                if(selected.offerToken!=null&&!selected.offerToken.isEmpty())item.setOfferToken(selected.offerToken);
                BillingFlowParams params=BillingFlowParams.newBuilder().setObfuscatedAccountId(account.toLowerCase(java.util.Locale.ROOT)).setProductDetailsParamsList(Collections.singletonList(item.build())).build();
                BillingResult result=client.launchBillingFlow(getActivity(),params);
                if(result.getResponseCode()==BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED){pending=null;done(r,json("alreadyOwned",true));}
                else if(result.getResponseCode()!=BillingClient.BillingResponseCode.OK){pending=null;done(r,json("notLaunched",true));}
            }catch(Exception e){pending=null;done(r,json("notLaunched",true));}
        },()->{if(pending==r){pending=null;done(r,json("notLaunched",true));}});
    }
    private static JSONArray receipts(List<Purchase> purchases){
        JSONArray out=new JSONArray();if(purchases==null)return out;
        for(Purchase p:purchases){
            if(p.getPurchaseState()!=Purchase.PurchaseState.PURCHASED&&p.getPurchaseState()!=Purchase.PurchaseState.PENDING)continue;
            if(p.getProducts().size()!=1||p.getPurchaseToken()==null||p.getPurchaseToken().length()>4096)continue;
            String product=p.getProducts().get(0),kind=MONTH.equals(product)?"monthly":LIFETIME.equals(product)?"lifetime":null;
            if(kind!=null)out.put(json("store","google","kind",kind,"reference",p.getPurchaseToken(),"pending",p.getPurchaseState()==Purchase.PurchaseState.PENDING));
        }
        return out;
    }
    private void purchasesUpdated(BillingResult result,List<Purchase> list){
        Request r=pending;pending=null;
        if(r==null)return; // on resume/restore queries recover any delayed purchase
        int code=result.getResponseCode();
        if(code==BillingClient.BillingResponseCode.OK){
            JSONArray rows=receipts(list);
            if(rows.length()>0)done(r,json("receipts",rows));
            else fail(r,"Check or restore your purchase before trying again.");
        }else if(code==BillingClient.BillingResponseCode.USER_CANCELED){
            // Even on cancellation a delayed pending purchase may exist.
            queryOwned(rows->{
                if(rows.length()>0)done(r,json("receipts",rows));
                else done(r,json("cancelled",true));
            },()->fail(r,"Check or restore your purchase before trying again."));
        }else if(code==BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED)done(r,json("alreadyOwned",true));
        else fail(r,"Google Play could not finish. Check or restore before trying again.");
    }
    private void queryOwned(Consumer<JSONArray> finish,Runnable error){
        try{client.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.SUBS).build(),(r,subscriptions)->{
            if(r.getResponseCode()!=BillingClient.BillingResponseCode.OK){error.run();return;}
            client.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),(r2,oneTime)->{
                if(r2.getResponseCode()!=BillingClient.BillingResponseCode.OK){error.run();return;}
                List<Purchase> all=new ArrayList<>(subscriptions);all.addAll(oneTime);finish.accept(receipts(all));
            });
        });}catch(Exception e){error.run();}
    }
    private void restore(Request r){queryOwned(rows->done(r,json("receipts",rows)),()->fail(r,"Google Play purchases could not be restored."));}
    @Override protected void handleOnDestroy(){if(client!=null)client.endConnection();client=null;pending=null;connecting.clear();}
}
