package co.societyofmind.notebooks;
import java.nio.file.*;import java.nio.*;
public final class SpeakerOrtSmoke{
 public static void main(String[] args)throws Exception{
  try(SpeakerOrtEngine e=new SpeakerOrtEngine(args[0])){
   for(String mode:new String[]{"quiet","speech"}){
    byte[] b=Files.readAllBytes(Paths.get(args[1],mode+".f32le"));float[] f=new float[b.length/4];
    ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(f);
    e.fixture(f,f.length/128,mode.equals("speech"));
    System.out.println("actual ORT CPU fixture "+mode+" PASS");
   }
   boolean invalid=false;try{e.infer(new float[128],0,new float[0],new long[0]);}catch(IllegalStateException x){invalid=true;}if(!invalid)throw new AssertionError("Invalid bound");
   e.cancel();boolean cancelled=false;try{e.infer(new float[128],1,new float[0],new long[]{1});}catch(IllegalStateException x){cancelled=true;}if(!cancelled)throw new AssertionError("Cancellation");
  }
 }
}
