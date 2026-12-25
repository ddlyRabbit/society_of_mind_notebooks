package co.societyofmind.notebooks;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Portable root marker and immutable audio-only deletion shared with iOS. */
final class NativeFolderProtocol {
    static final String MARKER=".som-notebooks-workspace-v1.json";
    private static final String MARKER_STEM=".som-notebooks-workspace-v1";
    private static final String UUID_RX="[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
    private static final Pattern UUID_PATTERN=Pattern.compile(UUID_RX);
    private static final Pattern HEX=Pattern.compile("[0-9a-f]{64}");
    private static final Pattern MARKER_CONTENT=Pattern.compile("\\{\\\"schema\\\":1,\\\"id\\\":\\\"("+UUID_RX+")\\\"\\}");
    private static final int MAX_MARKER=512, MAX_AUDIO=2*1024*1024;

    static final class Entry {
        final String id,name;
        final boolean regular;
        final long size;  // -1 = provider cannot report size; always bounded read.
        Entry(String id,String name,boolean regular,long size){
            this.id=id;this.name=name;this.regular=regular;this.size=size;
        }
    }
    interface Tree {
        /** Strict complete direct-child enumeration; never treat an error as empty. */
        List<Entry> list() throws IOException;
        byte[] read(Entry entry,int max) throws IOException;
        /** Create a fresh exact child and write only that newly returned identity. */
        Entry createExclusive(String name,byte[] bytes) throws IOException;
        /** Delete the specific still-observed direct child only. */
        void remove(Entry entry) throws IOException;
    }
    static final class Identity {
        final String status,workspaceId;
        Identity(String status,String workspaceId){this.status=status;this.workspaceId=workspaceId;}
    }
    static String sha(byte[] bytes)throws IOException{
        try {
            byte[] digest=MessageDigest.getInstance("SHA-256").digest(bytes);
            StringBuilder result=new StringBuilder(64);
            for(byte b:digest)result.append(String.format(Locale.ROOT,"%02x",b&255));
            return result.toString();
        }catch(Exception e){throw new IOException("Digest unavailable",e);}
    }
    static byte[] markerBytes(String id){
        if(!UUID_PATTERN.matcher(id).matches())throw new IllegalArgumentException("Invalid workspace ID");
        return ("{\"schema\":1,\"id\":\""+id+"\"}").getBytes(StandardCharsets.UTF_8);
    }
    static String workspaceId(String id)throws IOException{
        return sha(("som-native-folder-v1:"+id).getBytes(StandardCharsets.UTF_8));
    }
    static byte[] deletionBytes(String scope,String id){
        if(!HEX.matcher(scope).matches()||!UUID_PATTERN.matcher(id).matches())throw new IllegalArgumentException("Invalid recording scope");
        return ("{\"schema\":1,\"scope\":\""+scope+"\",\"id\":\""+id+"\",\"deleted\":true}").getBytes(StandardCharsets.UTF_8);
    }

    /** A conflict copy anywhere matching the reserved marker stem is ambiguous. */
    private static Entry marker(List<Entry> list)throws IOException{
        Entry exact=null;
        for(Entry entry:list){
            if(entry.name.toLowerCase(Locale.ROOT).startsWith(MARKER_STEM)){
                if(!MARKER.equals(entry.name)||!entry.regular||exact!=null)throw new IOException("Conflicting workspace marker");
                exact=entry;
            }
        }
        return exact;
    }
    private static boolean legacy(List<Entry> list){
        for(Entry entry:list)if(entry.name.toLowerCase(Locale.ROOT).startsWith("somws~"))return true;
        return false;
    }
    private static byte[] bytes(Tree tree,Entry e,int max)throws IOException{
        if(e==null||!e.regular||e.size>max)throw new IOException("Invalid private object");
        byte[] data=tree.read(e,max);
        if(data==null||data.length>max||(e.size>=0&&e.size!=data.length))throw new IOException("Invalid private object size");
        return data;
    }
    private static String verifiedMarker(Tree tree,List<Entry> rows)throws IOException{
        Entry m=marker(rows);if(m==null)throw new IOException("Workspace marker unavailable");
        byte[] data=bytes(tree,m,MAX_MARKER);
        Matcher match=MARKER_CONTENT.matcher(new String(data,StandardCharsets.UTF_8));
        if(!match.matches()||!Arrays.equals(data,markerBytes(match.group(1))))throw new IOException("Invalid workspace marker");
        return workspaceId(match.group(1));
    }
    static Identity resolve(Tree tree,boolean create)throws IOException{
        List<Entry> entries=tree.list();
        Entry m=marker(entries);
        if(m!=null)return new Identity("portable",verifiedMarker(tree,entries));
        if(legacy(entries))return new Identity("legacy",null);
        if(!create)return new Identity("missing",null);
        String uuid=UUID.randomUUID().toString().toLowerCase(Locale.ROOT);
        byte[] expected=markerBytes(uuid);
        Entry created=tree.createExclusive(MARKER,expected);
        // SAF has provider-specific new-document semantics and no distributed
        // CAS. Verify exactly one canonical marker after creation; concurrent
        // cloud conflict copies fail closed on all subsequent use.
        List<Entry> after=tree.list();Entry actual=marker(after);
        if(actual==null||created==null||!actual.id.equals(created.id)||!Arrays.equals(bytes(tree,actual,MAX_MARKER),expected))
            throw new IOException("Workspace marker creation conflict");
        return new Identity("portable",verifiedMarker(tree,after));
    }
    static void require(Tree tree,String expected)throws IOException{
        if(expected==null||!HEX.matcher(expected).matches()||!expected.equals(verifiedMarker(tree,tree.list())))
            throw new IOException("Selected workspace identity changed");
    }

    private static final class Chunk {
        final Entry entry;final String digest;final int index;
        Chunk(Entry entry,String digest,int index){this.entry=entry;this.digest=digest;this.index=index;}
    }
    private static final class Scan {
        final Entry tombstone;final List<Chunk> chunks;
        Scan(Entry tombstone,List<Chunk> chunks){this.tombstone=tombstone;this.chunks=chunks;}
    }
    private static Scan scan(Tree tree,String expected,String scope,String id,byte[] markerBytes,String markerHash)throws IOException{
        List<Entry> rows=tree.list();
        if(!expected.equals(verifiedMarker(tree,rows)))throw new IOException("Selected workspace identity changed");
        String prefix="somws~r~"+scope+"~"+id+"~";
        String expectedTomb=prefix+"deleted.json~"+markerHash;
        Pattern chunkName=Pattern.compile(Pattern.quote(prefix)+"([0-9]{4})\\.bin~([0-9a-f]{64})");
        Entry tomb=null;List<Chunk> chunks=new ArrayList<>();Map<Integer,String> seen=new HashMap<>();
        for(Entry e:rows){
            if(!e.name.toLowerCase(Locale.ROOT).startsWith(prefix))continue;
            if(e.name.equals(expectedTomb)){
                if(tomb!=null||!e.regular)throw new IOException("Conflicting audio deletion marker");
                tomb=e;continue;
            }
            Matcher match=chunkName.matcher(e.name);
            if(!match.matches()||!e.regular)throw new IOException("Unexpected scoped audio object");
            int index=Integer.parseInt(match.group(1));
            if(index>4095||seen.put(index,e.id)!=null)throw new IOException("Conflicting audio chunk");
            chunks.add(new Chunk(e,match.group(2),index));
        }
        if(tomb==null||!Arrays.equals(bytes(tree,tomb,MAX_MARKER),markerBytes))
            throw new IOException("Valid audio deletion marker required");
        return new Scan(tomb,chunks);
    }
    private static void verifyChunk(Tree tree,Chunk chunk)throws IOException{
        byte[] data=bytes(tree,chunk.entry,MAX_AUDIO);
        if(data.length==0||!chunk.digest.equals(sha(data)))throw new IOException("Audio chunk integrity failure");
    }
    static int deleteAudio(Tree tree,String expected,String scope,String id)throws IOException{
        if(expected==null||scope==null||id==null||!HEX.matcher(expected).matches()||
          !HEX.matcher(scope).matches()||!UUID_PATTERN.matcher(id).matches())throw new IOException("Invalid audio deletion scope");
        byte[] tomb=deletionBytes(scope,id);String digest=sha(tomb);
        Scan initial=scan(tree,expected,scope,id,tomb,digest);
        // All current objects must validate before first physical deletion.
        for(Chunk chunk:initial.chunks)verifyChunk(tree,chunk);
        int removed=0;
        for(Chunk original:initial.chunks){
            // Membership may change on another device/provider. Re-list the
            // exact root and recheck marker, tombstone and target immediately
            // before deletion. Never resolve a moved object by stale URI.
            Scan now=scan(tree,expected,scope,id,tomb,digest);
            Chunk matching=null;
            for(Chunk candidate:now.chunks)if(candidate.index==original.index){
                if(!candidate.entry.id.equals(original.entry.id)||!candidate.digest.equals(original.digest))throw new IOException("Audio object changed during deletion");
                matching=candidate;break;
            }
            if(matching==null)continue; // Already deleted by a peer: retry safe.
            verifyChunk(tree,matching);tree.remove(matching.entry);removed++;
        }
        Scan after=scan(tree,expected,scope,id,tomb,digest);
        if(!after.chunks.isEmpty())throw new IOException("Audio cleanup pending; retry");
        return removed;
    }
}
