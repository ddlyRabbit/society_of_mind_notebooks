package co.societyofmind.notebooks;
import java.nio.file.Files;import java.nio.file.Path;import java.nio.charset.StandardCharsets;
public final class AndroidSpeechNative{
 static{System.loadLibrary("som_native_speech");}
 private static native long openEngine(String path,String vad,int threads,boolean gpu);
 private static native byte[] runEngine(long engine,byte[] pcm,String language);
 private static native void closeEngine(long engine);
 private static native void cancelEngine(long engine);
 public static void main(String[] args)throws Exception{long h=openEngine(args[0],args[1],4,false);try{
 for(int i=2;i<args.length;i++){String result=new String(runEngine(h,Files.readAllBytes(Path.of(args[i])),"auto"),StandardCharsets.UTF_8);System.out.println(result);if(i==2||i==3){if(!result.contains("\"silence\":true")||!result.contains("\"segments\":[]"))throw new AssertionError("Non-speech emitted text");}else if(!result.contains("\"silence\":false")||!result.contains("\"languageCode\"")||!result.contains("\"languageConfidence\""))throw new AssertionError("Voiced context missing");}
 cancelEngine(h);boolean stopped=false;try{runEngine(h,new byte[32000],"auto");}catch(IllegalStateException e){stopped=true;}if(!stopped)throw new AssertionError("Cancellation ignored");
 }finally{closeEngine(h);}System.out.println("Exact native JNI VAD+TheWhisper, automatic-language confidence, cancel PASS");}
}
