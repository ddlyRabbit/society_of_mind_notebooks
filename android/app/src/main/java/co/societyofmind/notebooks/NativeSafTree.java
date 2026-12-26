package co.societyofmind.notebooks;

import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import androidx.documentfile.provider.DocumentFile;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.security.MessageDigest;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.Set;

/** Strict SAF direct-child operations for the already user-selected tree URI. */
final class NativeSafTree implements NativeFolderProtocol.Tree {
    private static final int MAX_CHILDREN=200000;
    private final ContentResolver resolver;
    private final Uri root;
    private final String rootId;
    NativeSafTree(ContentResolver resolver,DocumentFile directory)throws IOException{
        if(directory==null||!directory.isDirectory()||!directory.canRead())throw new IOException("Selected folder unavailable");
        this.resolver=resolver;this.root=directory.getUri();
        if(!"content".equals(root.getScheme())||!DocumentsContract.isTreeUri(root))throw new IOException("Invalid selected folder");
        this.rootId=DocumentsContract.getDocumentId(root);
    }
    private Uri child(String id){return DocumentsContract.buildDocumentUriUsingTree(root,id);}
    @Override public List<NativeFolderProtocol.Entry> list()throws IOException{
        Uri children=DocumentsContract.buildChildDocumentsUriUsingTree(root,rootId);
        String[] columns={Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME,Document.COLUMN_MIME_TYPE,Document.COLUMN_FLAGS,Document.COLUMN_SIZE};
        List<NativeFolderProtocol.Entry> result=new ArrayList<>();Set<String> seen=new HashSet<>();
        try(Cursor cursor=resolver.query(children,columns,null,null,null)){
            if(cursor==null)throw new IOException("Selected folder listing unavailable");
            // Unlike DocumentFile.listFiles(), never return a partial/empty
            // result on provider failure. A hidden marker must not be created.
            while(cursor.moveToNext()){
                if(result.size()>=MAX_CHILDREN)throw new IOException("Selected folder listing too large");
                String id=cursor.getString(0),name=cursor.getString(1),mime=cursor.getString(2);
                if(id==null||id.isEmpty()||name==null||name.isEmpty()||mime==null||!seen.add(id))throw new IOException("Ambiguous selected folder entry");
                long flags=cursor.isNull(3)?0:cursor.getLong(3),size=cursor.isNull(4)?-1:cursor.getLong(4);
                boolean regular=!Document.MIME_TYPE_DIR.equals(mime)&&(flags&Document.FLAG_VIRTUAL_DOCUMENT)==0;
                result.add(new NativeFolderProtocol.Entry(id,name,regular,size));
            }
            // A provider may return a loading/partial cursor. Never infer
            // absence of marker/tombstone from an explicitly incomplete list.
            if(cursor.getExtras()!=null&&(cursor.getExtras().getBoolean(DocumentsContract.EXTRA_LOADING,false)||cursor.getExtras().getString(DocumentsContract.EXTRA_ERROR)!=null))
                throw new IOException("Selected folder data still loading");
        }catch(RuntimeException failure){throw new IOException("Selected folder listing failed",failure);}
        return result;
    }
    private NativeFolderProtocol.Entry exact(String id,String name)throws IOException{
        NativeFolderProtocol.Entry found=null;
        for(NativeFolderProtocol.Entry e:list()){
            if(e.name.equals(name)){
                if(found!=null||!e.id.equals(id)||!e.regular)throw new IOException("Selected file changed");
                found=e;
            }
        }if(found==null)throw new IOException("Selected file no longer in folder");return found;
    }
    private NativeFolderProtocol.Entry uniqueByName(String name)throws IOException{
        NativeFolderProtocol.Entry found=null;
        for(NativeFolderProtocol.Entry e:list())if(e.name.equals(name)){
            if(found!=null||!e.regular)throw new IOException("Conflicting selected private object");found=e;
        }
        return found;
    }
    InputStream openPrivate(String name)throws IOException{
        NativeFolderProtocol.Entry e=uniqueByName(name);if(e==null)throw new IOException("Private object unavailable");
        exact(e.id,e.name);InputStream in=resolver.openInputStream(child(e.id));
        if(in==null)throw new IOException("Private object unavailable");return in;
    }
    interface StreamSource {InputStream open()throws IOException;}
    private static String digest(InputStream stream,long limit)throws IOException{
        if(stream==null)throw new IOException("Private object unavailable");
        try(InputStream in=stream){
            MessageDigest md=MessageDigest.getInstance("SHA-256");byte[] b=new byte[32768];long total=0;int n;
            while((n=in.read(b))!=-1){total+=n;if(total>limit)throw new IOException("Private object too large");md.update(b,0,n);}
            StringBuilder out=new StringBuilder(64);for(byte x:md.digest())out.append(String.format(Locale.ROOT,"%02x",x&255));return out.toString();
        }catch(java.security.NoSuchAlgorithmException failure){throw new IOException("Digest unavailable",failure);}
    }
    void writeImmutable(String name,StreamSource source,long max,String workspaceId)throws IOException{
        Matcher m=Pattern.compile("somws~[^/]+~([0-9a-f]{64})").matcher(name);
        if(!m.matches()||!m.group(1).equals(digest(source.open(),max)))throw new IOException("Private object digest mismatch");
        String expected=m.group(1);
        NativeFolderProtocol.require(this,workspaceId);
        NativeFolderProtocol.Entry old=uniqueByName(name);
        if(old!=null){
            if(!expected.equals(digest(openPrivate(name),max)))throw new IOException("Conflicting immutable private file");
            NativeFolderProtocol.require(this,workspaceId);
            return; // Exact already-written data: never truncate it.
        }
        Set<String> prior=new HashSet<>();for(NativeFolderProtocol.Entry entry:list())prior.add(entry.id);
        try{
            NativeFolderProtocol.require(this,workspaceId);
            Uri newUri=DocumentsContract.createDocument(resolver,root,"application/octet-stream",name);
            if(newUri==null||!root.getAuthority().equals(newUri.getAuthority()))throw new IOException("Private file creation failed");
            String id=DocumentsContract.getDocumentId(newUri);
            if(prior.contains(id))throw new IOException("Provider returned an existing private file");
            NativeFolderProtocol.Entry fresh=exact(id,name);
            if(fresh.size>0)throw new IOException("New private object not empty");
            NativeFolderProtocol.require(this,workspaceId);
            try(InputStream in=source.open();OutputStream out=resolver.openOutputStream(child(id),"wt")){
                if(in==null||out==null)throw new IOException("Private object not writable");
                byte[] b=new byte[32768];long total=0;int n;
                while((n=in.read(b))!=-1){total+=n;if(total>max)throw new IOException("Private object too large");out.write(b,0,n);}out.flush();
            }
            exact(id,name);
            if(!expected.equals(digest(openPrivate(name),max)))throw new IOException("Private object write integrity failure");
            NativeFolderProtocol.require(this,workspaceId);
        }catch(RuntimeException failure){throw new IOException("Private object creation failed",failure);}
    }
    @Override public byte[] read(NativeFolderProtocol.Entry e,int max)throws IOException{
        if(max<1||!e.regular)throw new IOException("Invalid selected file");
        // Re-check direct child membership, not a stale document URI that
        // could have been moved out of this workspace by another client.
        NativeFolderProtocol.Entry actual=exact(e.id,e.name);
        if(actual.size>max)throw new IOException("Selected object too large");
        try(InputStream in=resolver.openInputStream(child(actual.id))){
            if(in==null)throw new IOException("Selected object unavailable");
            ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] block=new byte[32768];int n;
            while((n=in.read(block))!=-1){if(out.size()+n>max)throw new IOException("Selected object too large");out.write(block,0,n);}
            return out.toByteArray();
        }catch(RuntimeException failure){throw new IOException("Selected object read failed",failure);}
    }
    @Override public NativeFolderProtocol.Entry createExclusive(String name,byte[] bytes)throws IOException{
        if(!NativeFolderProtocol.MARKER.equals(name)||bytes==null||bytes.length>512)throw new IOException("Invalid workspace marker creation");
        List<NativeFolderProtocol.Entry> before=list();Set<String> prior=new HashSet<>();
        for(NativeFolderProtocol.Entry e:before){
            prior.add(e.id);
            String lower=e.name.toLowerCase(Locale.ROOT);
            if(lower.startsWith(".som-notebooks-workspace-v1")||lower.startsWith("somws~"))throw new IOException("Existing workspace or legacy data");
        }
        try{
            // SAF createDocument creates a new document; providers may rename
            // on collision. Validate fresh returned identity and exact name
            // before any write, never replace an existing/renamed marker.
            Uri created=DocumentsContract.createDocument(resolver,root,"application/json",name);
            if(created==null||!root.getAuthority().equals(created.getAuthority()))throw new IOException("Workspace marker creation failed");
            String id=DocumentsContract.getDocumentId(created);
            if(prior.contains(id))throw new IOException("Provider returned an existing document");
            NativeFolderProtocol.Entry fresh=exact(id,name);
            if(fresh.size>0)throw new IOException("New marker not empty");
            for(NativeFolderProtocol.Entry entry:list()){
                String lower=entry.name.toLowerCase(Locale.ROOT);
                if((lower.startsWith(".som-notebooks-workspace-v1")&&!id.equals(entry.id))||lower.startsWith("somws~"))
                    throw new IOException("Concurrent workspace creation conflict");
            }
            try(OutputStream out=resolver.openOutputStream(child(id),"wt")){
                if(out==null)throw new IOException("Marker not writable");out.write(bytes);out.flush();
            }
            return exact(id,name);
        }catch(RuntimeException failure){throw new IOException("Workspace marker creation failed",failure);}
    }
    @Override public void remove(NativeFolderProtocol.Entry e)throws IOException{
        if(!e.regular)throw new IOException("Refuse directory deletion");
        // The protocol validated scope, immutable filename/digest and exact
        // tombstone. Check direct child membership once more before deleting.
        NativeFolderProtocol.Entry actual=exact(e.id,e.name);
        try{if(!DocumentsContract.deleteDocument(resolver,child(actual.id)))throw new IOException("Scoped deletion failed");}
        catch(RuntimeException failure){throw new IOException("Scoped deletion failed",failure);}
    }
}
