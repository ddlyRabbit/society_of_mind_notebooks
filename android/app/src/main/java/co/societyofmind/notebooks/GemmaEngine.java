package co.societyofmind.notebooks;

import com.google.ai.edge.litertlm.Backend;
import com.google.ai.edge.litertlm.Content;
import com.google.ai.edge.litertlm.Contents;
import com.google.ai.edge.litertlm.Conversation;
import com.google.ai.edge.litertlm.ConversationConfig;
import com.google.ai.edge.litertlm.Engine;
import com.google.ai.edge.litertlm.EngineConfig;
import com.google.ai.edge.litertlm.ResponseFormat;
import com.google.ai.edge.litertlm.SamplerConfig;
import com.google.ai.edge.litertlm.ThinkingConfig;
import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** One Gemma 4 engine for the whole app. It starts on the graphics processor and
 *  falls back to the CPU. All calls come from one worker thread; only cancel()
 *  may come from another. Nothing here uses the network. */
final class GemmaEngine {
    /** Same limits as the Ubuntu app: 8192 tokens in all, 1024 of them the answer. */
    static final int CONTEXT=8192,ANSWER=1024;
    private final File model,cache,gpuAttempt;
    private Engine engine;
    private String backend;
    private volatile Conversation running;

    GemmaEngine(File model,File dir){
        this.model=model;cache=new File(dir,"cache");gpuAttempt=new File(dir,"gpu-attempt");
    }
    boolean isOpen(){return engine!=null;}
    String backend(){return backend;}

    /** A driver fault can end the whole app. The marker survives that, so the next
     *  start goes straight to the CPU instead of failing again. */
    boolean gpuFailedBefore(){return gpuAttempt.isFile();}
    void forgetGpuFailure(){gpuAttempt.delete();}
    private void mark()throws Exception{try(FileOutputStream out=new FileOutputStream(gpuAttempt)){out.write(1);out.getFD().sync();}}

    void open(boolean allowGpu)throws Exception{
        if(engine!=null)return;
        if(!cache.mkdirs()&&!cache.isDirectory())throw NativeModelPolicy.failure("storage");
        if(allowGpu&&!gpuFailedBefore()){
            mark();
            try{start(true);return;}catch(Exception|LinkageError e){close();}
        }
        start(false);
    }
    private void start(boolean gpu){
        Backend main=gpu?new Backend.GPU():new Backend.CPU(),vision=gpu?new Backend.GPU():new Backend.CPU();
        Engine next=new Engine(new EngineConfig(model.getAbsolutePath(),main,vision,null,CONTEXT,1,cache.getAbsolutePath()));
        try{next.initialize();}
        catch(RuntimeException|LinkageError e){try{next.close();}catch(RuntimeException ignored){}throw e;}
        engine=next;backend=gpu?"gpu":"cpu";
    }
    /** png may be null. The answer always follows the given expression. */
    String answer(String system,String user,String regex,byte[] png){
        ConversationConfig config=new ConversationConfig(
            Contents.Companion.of(system),Collections.emptyList(),Collections.emptyList(),
            new SamplerConfig(1,1.0,0.0,1),false,null,Collections.emptyMap(),null,false,ANSWER,
            new ThinkingConfig(false,-1),true);
        List<Content> parts=new ArrayList<>();
        if(png!=null)parts.add(new Content.ImageBytes(png));
        parts.add(new Content.Text(user));
        try(Conversation conversation=engine.createConversation(config)){
            running=conversation;
            try{
                String text=conversation.sendMessage(Contents.Companion.of(parts),Collections.emptyMap(),
                    null,null,null,ANSWER,new ThinkingConfig(false,-1),ResponseFormat.regex(regex)).getContents().toString();
                if("gpu".equals(backend))gpuAttempt.delete();
                return text;
            }finally{running=null;}
        }
    }
    void cancel(){
        Conversation c=running;if(c!=null)try{c.cancelProcess();}catch(RuntimeException ignored){}
    }
    void close(){
        Engine old=engine;engine=null;backend=null;
        if(old!=null)try{old.close();}catch(RuntimeException ignored){}
    }
}
