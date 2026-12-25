package co.societyofmind.notebooks;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.Locale;

/** Small user-enabled control only while the existing microphone service is active.
 * Never displays notebook, account, transcript, or other private content.
 * The OS controls visibility above protected/security windows; do not bypass it. */
final class MeetingRecordingOverlay {
    private static final String PREFS="recording_overlay_v1", ENABLED="enabled";
    private final Context context;
    private final WindowManager window;
    private final Runnable pause,resume,stop;
    private LinearLayout panel;
    private TextView timer;
    private Button pauseResume;
    private WindowManager.LayoutParams params;
    private boolean paused;
    private int x=-1,y=-1;
    MeetingRecordingOverlay(Context context,Runnable pause,Runnable resume,Runnable stop){
        this.context=context;this.pause=pause;this.resume=resume;this.stop=stop;
        window=(WindowManager)context.getSystemService(Context.WINDOW_SERVICE);
    }
    static boolean available(){return Build.VERSION.SDK_INT>=26;}
    static boolean granted(Context context){return available()&&Settings.canDrawOverlays(context);}
    static boolean enabled(Context context){
        boolean chosen=context.getSharedPreferences(PREFS,Context.MODE_PRIVATE).getBoolean(ENABLED,false);
        if(chosen&&!granted(context)){setEnabled(context,false);return false;}
        return chosen;
    }
    static void setEnabled(Context context,boolean enable){
        if(enable&&!granted(context))throw new IllegalStateException("Allow display over other apps in Android settings first");
        context.getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit().putBoolean(ENABLED,enable).apply();
    }
    private boolean safe(boolean appVisible){
        if(appVisible||window==null||!enabled(context))return false;
        KeyguardManager keyguard=(KeyguardManager)context.getSystemService(Context.KEYGUARD_SERVICE);
        PowerManager power=(PowerManager)context.getSystemService(Context.POWER_SERVICE);
        return keyguard!=null&&!keyguard.isDeviceLocked()&&!keyguard.isKeyguardLocked()&&power!=null&&power.isInteractive();
    }
    void update(boolean appVisible,boolean paused,long elapsedMs){
        this.paused=paused;
        if(!safe(appVisible)){remove();return;}
        try{
            if(panel==null)show();
            if(panel!=null){String label=(paused?"Paused":"Recording")+" · "+elapsed(elapsedMs);timer.setText(label);timer.setContentDescription("Notebooks "+label+". Drag to move.");pauseResume.setText(paused?"Resume":"Pause");position();}
        }catch(RuntimeException e){remove();} // permission revoked, bad token, or OS window policy
    }
    static String elapsed(long millis){
        long s=Math.max(0,millis/1000);
        return s>=3600?String.format(Locale.ROOT,"%d:%02d:%02d",s/3600,(s/60)%60,s%60):String.format(Locale.ROOT,"%02d:%02d",s/60,s%60);
    }
    private int dp(int v){return Math.round(v*context.getResources().getDisplayMetrics().density);}
    private Rect bounds(){
        if(Build.VERSION.SDK_INT>=30)return window.getCurrentWindowMetrics().getBounds();
        android.util.DisplayMetrics metrics=new android.util.DisplayMetrics();window.getDefaultDisplay().getMetrics(metrics);
        return new Rect(0,0,metrics.widthPixels,metrics.heightPixels);
    }
    private void position(){
        if(panel==null||params==null)return;
        Rect b=bounds();
        int width=panel.getWidth()>0?panel.getWidth():dp(252),height=panel.getHeight()>0?panel.getHeight():dp(112);
        int maxX=Math.max(dp(4),b.width()-width-dp(4)),maxY=Math.max(dp(4),b.height()-height-dp(4));
        x=Math.max(dp(4),Math.min(x,maxX));y=Math.max(dp(4),Math.min(y,maxY));
        if(params.x!=x||params.y!=y){params.x=x;params.y=y;window.updateViewLayout(panel,params);}
    }
    private Button control(String label,Runnable action){
        Button b=new Button(context);b.setText(label);b.setAllCaps(false);b.setTextSize(13);b.setTextColor(0xfff4e7d8);b.setBackgroundTintList(ColorStateList.valueOf(0xff514491));b.setMinHeight(dp(48));b.setMinimumHeight(dp(48));b.setMinWidth(dp(64));b.setPadding(dp(8),0,dp(8),0);b.setOnClickListener(v->action.run());return b;
    }
    private void show(){
        LinearLayout v=new LinearLayout(context);v.setOrientation(LinearLayout.VERTICAL);v.setPadding(dp(8),dp(4),dp(8),dp(4));
        GradientDrawable background=new GradientDrawable();background.setColor(0xff1c1e26);background.setCornerRadius(dp(14));background.setStroke(dp(1),0xffb29fc8);v.setBackground(background);
        timer=new TextView(context);timer.setTextColor(0xffe4d9cf);timer.setTextSize(14);timer.setGravity(Gravity.CENTER_VERTICAL);timer.setPadding(dp(8),0,dp(8),0);timer.setMinimumHeight(dp(44));timer.setContentDescription("Notebooks recording status. Drag to move.");
        v.addView(timer,new LinearLayout.LayoutParams(-1,-2));
        final float[] down=new float[2];final int[] start=new int[2];
        timer.setOnTouchListener((view,event)->{
            switch(event.getActionMasked()){
                case MotionEvent.ACTION_DOWN: down[0]=event.getRawX();down[1]=event.getRawY();start[0]=x;start[1]=y;return true;
                case MotionEvent.ACTION_MOVE:x=start[0]+Math.round(event.getRawX()-down[0]);y=start[1]+Math.round(event.getRawY()-down[1]);try{position();}catch(RuntimeException e){remove();}return true;
                case MotionEvent.ACTION_UP:view.performClick();return true;
                case MotionEvent.ACTION_CANCEL:return true;
                default:return false;
            }
        });
        LinearLayout row=new LinearLayout(context);row.setOrientation(LinearLayout.HORIZONTAL);
        pauseResume=control(paused?"Resume":"Pause",()->{if(this.paused)resume.run();else pause.run();});
        row.addView(pauseResume,new LinearLayout.LayoutParams(0,-2,1));row.addView(control("Stop",stop),new LinearLayout.LayoutParams(0,-2,1));
        // Dismiss only the floating control, never the recording; notification remains.
        row.addView(control("Hide",()->{setEnabled(context,false);remove();}),new LinearLayout.LayoutParams(0,-2,1));v.addView(row);
        int width=Math.min(dp(260),Math.max(dp(190),bounds().width()-dp(8)));
        WindowManager.LayoutParams p=new WindowManager.LayoutParams(width,WindowManager.LayoutParams.WRAP_CONTENT,WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE|WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,PixelFormat.TRANSLUCENT);
        p.gravity=Gravity.TOP|Gravity.LEFT;p.x=Math.max(0,bounds().width()-width-dp(8));p.y=dp(72);p.setTitle("Notebooks recording control");
        window.addView(v,p);panel=v;params=p;x=p.x;y=p.y;
    }
    void remove(){
        LinearLayout v=panel;panel=null;params=null;timer=null;pauseResume=null;
        if(v!=null)try{window.removeViewImmediate(v);}catch(RuntimeException ignored){}
    }
}
