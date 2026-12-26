package co.societyofmind.notebooks;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Deterministic pure-protocol fixture; no physical cloud/provider claims. */
public final class NativeFolderProtocolFixture {
    private static final String UUID="12345678-1234-4212-8123-123456789abc";
    private static final String SESSION="aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    private static final String OTHER_SESSION="11111111-2222-4333-8444-555555555555";
    private static final String SCOPE=repeat('a',64), OTHER_SCOPE=repeat('b',64);
    private static final String EXPECTED="f4ecb12043bcb9400ce709c08635c8bf37922170dea2ecae286e6c0275eeebd2";
    private static String repeat(char n,int x){char[] a=new char[x];Arrays.fill(a,n);return new String(a);}
    private static byte[] b(String x){return x.getBytes(StandardCharsets.UTF_8);}
    private static void check(boolean x,String what){if(!x)throw new AssertionError(what);}
    private interface Attempt {void run()throws Exception;}
    private static void denied(Attempt a)throws Exception{try{a.run();throw new AssertionError("Expected refusal");}catch(IOException expected){}}
    private static final class ObjectRow {
        final NativeFolderProtocol.Entry entry;final byte[] bytes;
        ObjectRow(NativeFolderProtocol.Entry e,byte[] b){entry=e;bytes=b;}
    }
    private static final class Fake implements NativeFolderProtocol.Tree {
        final Map<String,ObjectRow> rows=new LinkedHashMap<>();
        int next=1,created,deleted;
        boolean failList, conflictOnCreate, failDelete;
        Runnable beforeDelete;
        NativeFolderProtocol.Entry add(String name,byte[] bytes){return add(name,bytes,true,bytes.length);}
        NativeFolderProtocol.Entry add(String name,byte[] bytes,boolean regular,long size){
            String id="doc"+next++;NativeFolderProtocol.Entry entry=new NativeFolderProtocol.Entry(id,name,regular,size);
            rows.put(id,new ObjectRow(entry,bytes.clone()));return entry;
        }
        @Override public List<NativeFolderProtocol.Entry> list()throws IOException{
            if(failList)throw new IOException("Partial provider failed");List<NativeFolderProtocol.Entry> out=new ArrayList<>();
            for(ObjectRow row:rows.values())out.add(row.entry);return out;
        }
        @Override public byte[] read(NativeFolderProtocol.Entry entry,int max)throws IOException{
            ObjectRow row=rows.get(entry.id);
            if(row==null||!row.entry.name.equals(entry.name)||row.bytes.length>max)throw new IOException("Refused missing/oversized object");
            return row.bytes.clone();
        }
        @Override public NativeFolderProtocol.Entry createExclusive(String name,byte[] bytes){
            created++;NativeFolderProtocol.Entry e=add(name,bytes);
            if(conflictOnCreate)add(".som-notebooks-workspace-v1 (conflict).json",bytes);
            return e;
        }
        @Override public void remove(NativeFolderProtocol.Entry e)throws IOException{
            if(failDelete)throw new IOException("Provider deletion failed");
            if(beforeDelete!=null){Runnable r=beforeDelete;beforeDelete=null;r.run();}
            ObjectRow previous=rows.remove(e.id);
            if(previous==null||!previous.entry.name.equals(e.name))throw new IOException("Object moved");
            deleted++;
        }
        boolean contains(String id){return rows.containsKey(id);}
        void erase(String id){rows.remove(id);}
    }
    private static String prefix(String scope,String id){return "somws~r~"+scope+"~"+id+"~";}
    private static NativeFolderProtocol.Entry chunk(Fake tree,String scope,String id,int index,byte[] bytes)throws IOException{
        return tree.add(prefix(scope,id)+String.format(java.util.Locale.ROOT,"%04d",index)+".bin~"+NativeFolderProtocol.sha(bytes),bytes);
    }
    private static NativeFolderProtocol.Entry tomb(Fake tree,String scope,String id)throws IOException{
        byte[] bytes=NativeFolderProtocol.deletionBytes(scope,id);
        return tree.add(prefix(scope,id)+"deleted.json~"+NativeFolderProtocol.sha(bytes),bytes);
    }
    private static Fake portable(){
        Fake tree=new Fake();tree.add(NativeFolderProtocol.MARKER,NativeFolderProtocol.markerBytes(UUID));return tree;
    }
    public static void verifyAll()throws Exception{
        check(EXPECTED.equals(NativeFolderProtocol.workspaceId(UUID)),"Cross-platform marker SHA");
        check(new String(NativeFolderProtocol.markerBytes(UUID),StandardCharsets.UTF_8).equals("{\"schema\":1,\"id\":\""+UUID+"\"}"),"Canonical marker bytes");

        Fake root=new Fake();root.add("personal.pdf",b("unrelated"));
        check(NativeFolderProtocol.resolve(root,false).status.equals("missing"),"Read-only discovery must not create");
        check(root.created==0,"Read-only no mutation");
        NativeFolderProtocol.Identity one=NativeFolderProtocol.resolve(root,true);
        check(one.status.equals("portable")&&root.created==1,"Explicit first marker");
        check(NativeFolderProtocol.resolve(root,true).workspaceId.equals(one.workspaceId)&&root.created==1,"Same root/reselected token stable");
        NativeFolderProtocol.require(root,one.workspaceId);
        denied(()->NativeFolderProtocol.require(portable(),one.workspaceId));
        Fake legacy=new Fake();legacy.add("somws~o~legacy~"+repeat('a',64),b("old"));
        check(NativeFolderProtocol.resolve(legacy,true).status.equals("legacy")&&legacy.created==0,"No silent legacy adoption");

        Fake malformed=new Fake();malformed.add(NativeFolderProtocol.MARKER,b("{ \"schema\": 1 }"));
        denied(()->NativeFolderProtocol.resolve(malformed,true));check(malformed.created==0,"Malformed marker not replaced");
        Fake conflict=portable();conflict.add(".som-notebooks-workspace-v1 (conflicted copy).json",NativeFolderProtocol.markerBytes(UUID));
        denied(()->NativeFolderProtocol.resolve(conflict,false));check(conflict.created==0,"Conflict copied marker blocked");
        Fake concurrent=new Fake();concurrent.conflictOnCreate=true;denied(()->NativeFolderProtocol.resolve(concurrent,true));
        Fake failed=new Fake();failed.failList=true;denied(()->NativeFolderProtocol.resolve(failed,true));check(failed.created==0,"Partial provider never treated empty");

        Fake audio=portable();NativeFolderProtocol.Entry c0=chunk(audio,SCOPE,SESSION,0,b("audio0")),c1=chunk(audio,SCOPE,SESSION,1,b("audio1"));
        NativeFolderProtocol.Entry unrelated=chunk(audio,OTHER_SCOPE,SESSION,0,b("other scope")),other=chunk(audio,SCOPE,OTHER_SESSION,0,b("other recording"));
        NativeFolderProtocol.Entry note=audio.add("somws~note~"+repeat('a',64),b("note"));
        NativeFolderProtocol.Entry pdf=audio.add("private.pdf",b("pdf"));
        denied(()->NativeFolderProtocol.deleteAudio(audio,EXPECTED,SCOPE,SESSION));check(audio.deleted==0,"Tombstone required before deletion");
        NativeFolderProtocol.Entry deletion=tomb(audio,SCOPE,SESSION);
        denied(()->NativeFolderProtocol.deleteAudio(audio,repeat('f',64),SCOPE,SESSION));check(audio.deleted==0,"Wrong workspace cannot delete");
        check(NativeFolderProtocol.deleteAudio(audio,EXPECTED,SCOPE,SESSION)==2,"Two exact chunks removed");
        check(!audio.contains(c0.id)&&!audio.contains(c1.id)&&audio.contains(unrelated.id)&&audio.contains(other.id)&&audio.contains(note.id)&&audio.contains(pdf.id)&&audio.contains(deletion.id),"Unrelated files and tombstone preserved");
        check(NativeFolderProtocol.deleteAudio(audio,EXPECTED,SCOPE,SESSION)==0,"Idempotent remote cleanup");

        Fake corrupt=portable();tomb(corrupt,SCOPE,SESSION);
        chunk(corrupt,SCOPE,SESSION,0,b("valid"));
        corrupt.add(prefix(SCOPE,SESSION)+"0001.bin~"+repeat('0',64),b("tampered"));
        denied(()->NativeFolderProtocol.deleteAudio(corrupt,EXPECTED,SCOPE,SESSION));check(corrupt.deleted==0,"All candidates verified before deletion");
        Fake duplicate=portable();tomb(duplicate,SCOPE,SESSION);chunk(duplicate,SCOPE,SESSION,0,b("one"));chunk(duplicate,SCOPE,SESSION,0,b("two"));
        denied(()->NativeFolderProtocol.deleteAudio(duplicate,EXPECTED,SCOPE,SESSION));check(duplicate.deleted==0,"Duplicate index conflict refused");
        Fake suffixed=portable();tomb(suffixed,SCOPE,SESSION);suffixed.add(prefix(SCOPE,SESSION)+"0000.bin~"+repeat('a',64)+" (1)",b("copy"));
        denied(()->NativeFolderProtocol.deleteAudio(suffixed,EXPECTED,SCOPE,SESSION));check(suffixed.deleted==0,"Conflict copy not deleted");
        Fake oversize=portable();tomb(oversize,SCOPE,SESSION);oversize.add(prefix(SCOPE,SESSION)+"0000.bin~"+NativeFolderProtocol.sha(b("x")),b("x"),true,2*1024*1024+1);
        denied(()->NativeFolderProtocol.deleteAudio(oversize,EXPECTED,SCOPE,SESSION));check(oversize.deleted==0,"Oversized object denied");
        Fake virtual=portable();tomb(virtual,SCOPE,SESSION);virtual.add(prefix(SCOPE,SESSION)+"0000.bin~"+NativeFolderProtocol.sha(b("x")),b("x"),false,1);
        denied(()->NativeFolderProtocol.deleteAudio(virtual,EXPECTED,SCOPE,SESSION));check(virtual.deleted==0,"Nonregular object denied");
        Fake wrongTomb=portable();byte[] canonical=NativeFolderProtocol.deletionBytes(SCOPE,SESSION);
        wrongTomb.add(prefix(SCOPE,SESSION)+"deleted.json~"+NativeFolderProtocol.sha(canonical),b("not canonical"));
        chunk(wrongTomb,SCOPE,SESSION,0,b("x"));denied(()->NativeFolderProtocol.deleteAudio(wrongTomb,EXPECTED,SCOPE,SESSION));check(wrongTomb.deleted==0,"Tombstone bytes validated");
        Fake peer=portable();tomb(peer,SCOPE,SESSION);chunk(peer,SCOPE,SESSION,0,b("x"));NativeFolderProtocol.Entry peerChunk=chunk(peer,SCOPE,SESSION,1,b("y"));
        peer.beforeDelete=()->peer.erase(peerChunk.id);
        check(NativeFolderProtocol.deleteAudio(peer,EXPECTED,SCOPE,SESSION)==1,"Peer deletion idempotent");
        Fake changed=portable();tomb(changed,SCOPE,SESSION);chunk(changed,SCOPE,SESSION,0,b("x"));chunk(changed,SCOPE,SESSION,1,b("y"));
        changed.beforeDelete=()->changed.add(".som-notebooks-workspace-v1 (copy).json",NativeFolderProtocol.markerBytes(UUID));
        denied(()->NativeFolderProtocol.deleteAudio(changed,EXPECTED,SCOPE,SESSION));check(changed.deleted==1,"Marker conflict stops remaining deletes");
        Fake retry=portable();tomb(retry,SCOPE,SESSION);chunk(retry,SCOPE,SESSION,0,b("x"));retry.failDelete=true;
        denied(()->NativeFolderProtocol.deleteAudio(retry,EXPECTED,SCOPE,SESSION));retry.failDelete=false;check(NativeFolderProtocol.deleteAudio(retry,EXPECTED,SCOPE,SESSION)==1,"Failed physical deletion remains retryable");

        System.out.println("PASS portable marker identity, legacy refusal, conflict/partial listing, exact tombstone/size/digest, scope isolation, peer/retry safety");
    }
    public static void main(String[] args)throws Exception{verifyAll();}
}
