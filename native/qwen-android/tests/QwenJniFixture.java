package co.societyofmind.notebooks;
import java.nio.file.Files;
import java.nio.file.Path;
public final class QwenJniFixture {
 public static void main(String[] args)throws Exception{
  if(!QwenNativeEngine.COMPILED)throw new AssertionError("JNI runtime unavailable");
  String prompt=Files.readString(Path.of(args[1])),grammar=Files.readString(Path.of(args[2]));
  long before=System.nanoTime();
  try(QwenNativeEngine engine=new QwenNativeEngine()){
   String raw=engine.select(args[0],prompt,grammar);
   if(!raw.matches("(?s).*\\\"decisions\\\"\\s*:\\s*\\[\\s*\\\"s1\\\"[^]]*].*")||!raw.matches("(?s).*\\\"actions\\\"\\s*:\\s*\\[\\s*\\\"s2\\\"[^]]*].*")||!raw.matches("(?s).*\\\"questions\\\"\\s*:\\s*\\[\\s*\\\"s3\\\"[^]]*].*"))throw new AssertionError("Expected grounded fixture: "+raw);
   System.out.println(raw);System.out.println("jni_cpu_seconds="+(System.nanoTime()-before)/1e9);
  }finally{QwenNativeEngine.release();}
  try(QwenNativeEngine engine=new QwenNativeEngine()){
   engine.cancel();boolean blocked=false;try{engine.select(args[0],prompt,grammar);}catch(IllegalStateException e){blocked=true;}
   if(!blocked)throw new AssertionError("Cancellation lost");
  }finally{QwenNativeEngine.release();}
  try(QwenNativeEngine engine=new QwenNativeEngine()){
   final java.util.concurrent.FutureTask<Boolean> running=new java.util.concurrent.FutureTask<>(()->{try{engine.select(args[0],prompt,grammar);return false;}catch(IllegalStateException e){return true;}});
   Thread worker=new Thread(running);worker.start();Thread.sleep(200);engine.cancel();
   if(!running.get(30,java.util.concurrent.TimeUnit.SECONDS))throw new AssertionError("In-flight cancellation lost");worker.join();
  }finally{QwenNativeEngine.release();}
  try(QwenNativeEngine engine=new QwenNativeEngine()){
   String raw=engine.select(args[0],prompt,grammar);
   if(!raw.contains("\"s3\""))throw new AssertionError("Engine unusable after cancel");
  }finally{QwenNativeEngine.release();}
  System.out.println("JNI grounded selection, pre/in-flight cancel, and same-model recovery PASS");
 }
}
