package co.societyofmind.notebooks;

import android.content.Context;
import android.net.Uri;
import android.os.SystemClock;
import androidx.core.content.FileProvider;
import androidx.test.platform.app.InstrumentationRegistry;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.file.Files;
import java.util.UUID;
import static org.junit.Assert.*;

/** Real Android extractor+codec, generated synthetic AAC beyond browser cap.
 * The input is provided via exact app-private FileProvider content URI. */
public final class MeetingAudioImportDeviceTest {
    private static JSONObject waitFor(Context c,String scope,String id,long timeout)throws Exception{
        long deadline=SystemClock.elapsedRealtime()+timeout;
        do{JSONObject m=MeetingRecorderService.status(c,scope,id);if(!"starting".equals(m.optString("state")))return m;Thread.sleep(100);}
        while(SystemClock.elapsedRealtime()<deadline);throw new AssertionError("Native import did not finish");
    }
    private static void clean(Context c,String scope,String id)throws Exception{
        MeetingAudioImport.cancel(scope,id);
        long until=SystemClock.elapsedRealtime()+10000;while(MeetingAudioImport.isActive(scope,id)&&SystemClock.elapsedRealtime()<until)Thread.sleep(50);
        if(!MeetingAudioImport.isActive(scope,id)){
            MeetingRecorderService.purge(c,scope,id);File dir=MeetingRecorderService.folder(c,scope,id);
            File[] files=dir.listFiles();if(files!=null)for(File f:files)if(f.isFile())f.delete();dir.delete();File parent=dir.getParentFile();if(parent!=null)parent.delete();
        }
    }
    private static boolean audible(byte[] wav){for(int i=44;i+1<wav.length;i+=2){short sample=(short)((wav[i]&255)|((wav[i+1]&255)<<8));if(Math.abs((int)sample)>100)return true;}return false;}
    @Test(timeout=240000) public void decodeTwentyOneMinutesViaNativeContentUri()throws Exception{
        Context c=InstrumentationRegistry.getInstrumentation().getTargetContext(),test=InstrumentationRegistry.getInstrumentation().getContext();
        File exports=new File(c.getCacheDir(),"exports");assertTrue(exports.isDirectory()||exports.mkdirs());
        File input=File.createTempFile("synthetic-meeting-",".m4a",exports);
        String scope=UUID.randomUUID().toString().replace("-","")+UUID.randomUUID().toString().replace("-","");
        String id=UUID.randomUUID().toString(),cancelId=UUID.randomUUID().toString();
        try{
            try(InputStream in=test.getAssets().open("meeting/synthetic-21min.m4a");FileOutputStream out=new FileOutputStream(input)){byte[] b=new byte[8192];for(int n;(n=in.read(b))!=-1;)out.write(b,0,n);}
            String original=MeetingAudioImport.chunkHash(Files.readAllBytes(input.toPath()));
            assertEquals("c8b5d4b9a32fefa67a877761d9d3489d47f1220be1b3198b7bee50435923c8cc",original);
            Uri uri=FileProvider.getUriForFile(c,c.getPackageName()+".fileprovider",input);
            MeetingAudioImport.start(c,scope,id,uri);JSONObject state=waitFor(c,scope,id,190000);
            assertEquals(state.optString("reason"),"stopped",state.getString("state"));assertEquals("imported",state.getString("mode"));
            assertTrue(state.getLong("elapsedMs")>=1258000L);assertTrue(state.getLong("elapsedMs")<=1262000L);
            JSONArray chunks=state.getJSONArray("chunks");assertTrue(chunks.length()>=84&&chunks.length()<=85);
            long last=0;boolean firstSignal=false,lastSignal=false;
            for(int k=0;k<chunks.length();k++){
                JSONObject row=chunks.getJSONObject(k);assertEquals(k,row.getInt("index"));assertEquals("imported-recording",row.getString("source"));assertEquals("audio/wav",row.getString("mime"));assertTrue(row.getLong("startMs")>=last-1);assertTrue(row.getLong("durationMs")<=15000);
                byte[] decoded=MeetingRecorderService.chunk(c,scope,id,k);assertEquals(row.getInt("size"),decoded.length);assertTrue(decoded.length<=480044);assertEquals(row.getString("sha256"),MeetingAudioImport.chunkHash(decoded));assertEquals('R',(char)decoded[0]);if(k==0)firstSignal=audible(decoded);if(k>=chunks.length()-2)lastSignal|=audible(decoded);last=row.getLong("startMs")+row.getLong("durationMs");
            }
            assertTrue("Opening test tone survived actual codec",firstSignal);assertTrue("Closing test tone survived actual codec",lastSignal);
            assertEquals(original,MeetingAudioImport.chunkHash(Files.readAllBytes(input.toPath())));
            assertEquals("missing",MeetingRecorderService.status(c,"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",id).getString("state"));
            MeetingAudioImport.start(c,scope,cancelId,uri);MeetingAudioImport.cancel(scope,cancelId);
            JSONObject cancelled=waitFor(c,scope,cancelId,20000);assertEquals("interrupted",cancelled.getString("state"));assertEquals(original,MeetingAudioImport.chunkHash(Files.readAllBytes(input.toPath())));
        }finally{clean(c,scope,id);clean(c,scope,cancelId);input.delete();}
    }
}
