package co.societyofmind.notebooks;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OnnxValue;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;
import java.nio.FloatBuffer;
import java.nio.LongBuffer;
import java.util.Map;
import java.util.HashMap;

/** CPU only, exact FP32 model; state belongs to the caller's ephemeral meeting stream. */
final class SpeakerOrtEngine implements AutoCloseable {
    static final String VERSION="onnxruntime-android-1.22.0-cpu";
    private final OrtEnvironment env;
    private final OrtSession session;
    private volatile OrtSession.RunOptions running;
    private volatile boolean cancelled;
    SpeakerOrtEngine(String path)throws Exception {
        env=OrtEnvironment.getEnvironment(ai.onnxruntime.OrtLoggingLevel.ORT_LOGGING_LEVEL_ERROR);
        env.setTelemetry(false);if(!"1.22.0".equals(env.getVersion()))throw new IllegalStateException("Unexpected local ORT runtime");
        try(OrtSession.SessionOptions opts=new OrtSession.SessionOptions()){
            opts.setSessionLogLevel(ai.onnxruntime.OrtLoggingLevel.ORT_LOGGING_LEVEL_ERROR);opts.setIntraOpNumThreads(2);opts.setInterOpNumThreads(1);
            opts.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT);
            session=env.createSession(path,opts);
        }
        if(!session.getInputNames().equals(new java.util.HashSet<>(java.util.Arrays.asList("input_features","cached_embeds","attention_mask")))||
            !session.getOutputNames().equals(new java.util.HashSet<>(java.util.Arrays.asList("logits","chunk_embeds","silence_embeds")))){
            session.close();throw new IllegalStateException("Unexpected speaker tensor contract");
        }
    }
    static final class Result {final float[] logits,emb,sil;Result(float[] l,float[] e,float[] s){logits=l;emb=e;sil=s;}}
    static void valid(float[] x,int length){if(x==null||x.length!=length)throw new IllegalArgumentException("Invalid tensor shape");for(float v:x)if(!Float.isFinite(v))throw new IllegalArgumentException("Invalid tensor values");}
    private static float[] output(OrtSession.Result result,String key,int length)throws Exception{
        OnnxValue value=result.get(key).orElseThrow(()->new IllegalStateException("Missing speaker output"));
        if(!(value instanceof OnnxTensor))throw new IllegalStateException("Unexpected tensor output");
        FloatBuffer b=((OnnxTensor)value).getFloatBuffer();if(b==null||b.remaining()!=length)throw new IllegalStateException("Unexpected tensor size");
        float[] x=new float[length];b.get(x);valid(x,length);return x;
    }
    Result infer(float[] features,int frames,float[] cached,long[] attention)throws Exception{
        if(cancelled||frames<1||frames>3040||cached.length%512!=0||cached.length>304*512)throw new IllegalStateException("Invalid/closed bounded tensor request");
        int c=cached.length/512,k=(frames+7)/8;
        valid(features,frames*128);valid(cached,c*512);
        if(attention.length!=c+k)throw new IllegalArgumentException("Invalid mask");
        for(long x:attention)if(x!=0&&x!=1)throw new IllegalArgumentException("Invalid mask");
        try(OnnxTensor f=OnnxTensor.createTensor(env,FloatBuffer.wrap(features),new long[]{1,frames,128});
            OnnxTensor a=OnnxTensor.createTensor(env,FloatBuffer.wrap(cached),new long[]{1,c,512});
            OnnxTensor m=OnnxTensor.createTensor(env,LongBuffer.wrap(attention),new long[]{1,c+k});
            OrtSession.RunOptions run=new OrtSession.RunOptions()){
            synchronized(this){if(cancelled)throw new IllegalStateException("Speaker inference cancelled");running=run;}
            try {
                Map<String,OnnxTensor> inputs=new HashMap<>();inputs.put("input_features",f);inputs.put("cached_embeds",a);inputs.put("attention_mask",m);
                try(OrtSession.Result r=session.run(inputs,run)){
                    if(cancelled)throw new IllegalStateException("Speaker inference cancelled");
                    return new Result(output(r,"logits",(c+k)*64),output(r,"chunk_embeds",k*512),output(r,"silence_embeds",512));
                }
            } finally { synchronized(this){running=null;} }
        }
    }
    void cancel(){synchronized(this){cancelled=true;if(running!=null)try{running.setTerminate(true);}catch(Exception ignored){}}}
    @Override public void close()throws Exception{cancel();session.close();}
    void fixture(float[] f,int frames,boolean speech)throws Exception{
        long[] mask=new long[(frames+7)/8];for(int i=0;i<mask.length;i++)mask[i]=i*8<frames-1?1:0;
        Result r=infer(f,frames,new float[0],mask);int longest=0,cons=0,previous=-1;
        for(int i=0;i<frames-1;i++){int count=0,slot=-1;for(int j=0;j<8;j++)if(r.logits[i*8+j]>0){count++;slot=j;}
            if(!speech&&count>0)throw new IllegalStateException("Quiet speaker fixture activated");
            if(count==1){cons=slot==previous?cons+1:1;previous=slot;longest=Math.max(longest,cons);}else{cons=0;previous=-1;}}
        if(speech&&longest<100)throw new IllegalStateException("Spoken speaker fixture has no sustained exclusive activity");
    }
}
