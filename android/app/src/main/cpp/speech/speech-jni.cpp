#include "speech-engine.h"
#ifdef SOM_SPEECH_LITERT
#include "encoder-file.h"
#include "speech-encoder.h"
#endif
#include <jni.h>
#include <stdexcept>
#include <vector>
#include <memory>
#include <string>
// The same calls for two Java classes: the engine on the processor, in the app itself,
// and the one on the graphics chip, in a process of its own.
#ifndef SOM_JNI_CLASS
#define SOM_JNI_CLASS AndroidSpeechNative
#endif
#define SOM_JNI_JOIN(type,method) Java_co_societyofmind_notebooks_##type##_##method
#define SOM_JNI_NAME(type,method) SOM_JNI_JOIN(type,method)
#define SOM_JNI(method) SOM_JNI_NAME(SOM_JNI_CLASS,method)
using som_speech::Engine;
namespace {
std::string str(JNIEnv* env,jstring s){
  if(!s)throw std::invalid_argument("Missing native speech argument");
  const char* raw=env->GetStringUTFChars(s,nullptr);
  if(!raw)throw std::runtime_error("Cannot read native speech argument");
  std::string value(raw);env->ReleaseStringUTFChars(s,raw);return value;
}
// What went wrong is one of the engine's own short sentences, never anything that was said.
void reject(JNIEnv* env){
  std::string why;try{throw;}catch(const std::exception& e){why=e.what();}catch(...){}
  if(!env->ExceptionCheck())env->ThrowNew(env->FindClass("java/lang/IllegalStateException"),why.empty()||why.size()>160?"Native speech operation failed or cancelled":why.c_str());
}
Engine* ptr(jlong x){if(!x)throw std::invalid_argument("Native speech session closed");return reinterpret_cast<Engine*>(x);}
}
extern "C" JNIEXPORT jboolean JNICALL SOM_JNI(gpuCompiled)(JNIEnv*,jclass){return som_speech::gpu_compiled();}
extern "C" JNIEXPORT jlong JNICALL SOM_JNI(openEngine)(JNIEnv* env,jclass,jstring file,jstring vad,jint threads,jboolean gpu){
  try{
    std::unique_ptr<Engine> engine(new Engine(str(env,file),str(env,vad),threads,gpu));
    if(gpu)engine->require_gpu(); // Loads the model now, on the graphics chip or not at all.
    return reinterpret_cast<jlong>(engine.release());
  }catch(...){reject(env);return 0;}
}
extern "C" JNIEXPORT jstring JNICALL SOM_JNI(gpuName)(JNIEnv* env,jclass,jlong handle){
  try{std::string name=ptr(handle)->gpu_name(),plain;for(unsigned char c:name)if(c>=32&&c<127&&plain.size()<80)plain+=static_cast<char>(c);return env->NewStringUTF(plain.c_str());}catch(...){reject(env);return nullptr;}
}
namespace {
std::vector<float> pcm16(JNIEnv* env,jbyteArray bytes,int required=0){
 if(!bytes)throw std::invalid_argument("Missing audio");
 jsize count=env->GetArrayLength(bytes);if(count<2||count>960000||count%2||(required&&count!=required*2))throw std::invalid_argument("Invalid bounded audio");
 std::vector<jbyte> buf(count);env->GetByteArrayRegion(bytes,0,count,buf.data());if(env->ExceptionCheck())throw std::runtime_error("Cannot read PCM");
 std::vector<float> samples(count/2);
 for(size_t i=0;i<samples.size();i++){
  unsigned raw=static_cast<unsigned char>(buf[2*i])|(static_cast<unsigned>(static_cast<unsigned char>(buf[2*i+1]))<<8);
  int signed_value=raw>=32768?static_cast<int>(raw)-65536:static_cast<int>(raw);samples[i]=signed_value/32768.f;
 }return samples;
}
jbyteArray result_bytes(JNIEnv* env,const std::string& result){
 jbyteArray out=env->NewByteArray(static_cast<jsize>(result.size()));if(!out)return nullptr;
 env->SetByteArrayRegion(out,0,static_cast<jsize>(result.size()),reinterpret_cast<const jbyte*>(result.data()));return out;
}
}
extern "C" JNIEXPORT jbyteArray JNICALL SOM_JNI(runEngine)(JNIEnv* env,jclass,jlong handle,jbyteArray bytes,jstring language){
 try{return result_bytes(env,ptr(handle)->transcribe(pcm16(env,bytes),str(env,language)));}catch(...){reject(env);return nullptr;}
}
extern "C" JNIEXPORT jbyteArray JNICALL SOM_JNI(probeEngine)(JNIEnv* env,jclass,jlong handle,jbyteArray bytes){
 try{return result_bytes(env,ptr(handle)->probe_language(pcm16(env,bytes,8*16000)));}catch(...){reject(env);return nullptr;}
}
extern "C" JNIEXPORT void JNICALL SOM_JNI(cancelEngine)(JNIEnv*,jclass,jlong handle){if(handle)reinterpret_cast<Engine*>(handle)->cancel();}
extern "C" JNIEXPORT void JNICALL SOM_JNI(closeEngine)(JNIEnv*,jclass,jlong handle){delete reinterpret_cast<Engine*>(handle);}
#ifdef SOM_SPEECH_LITERT
namespace {std::string text(JNIEnv* env,jbyteArray b){if(!b)throw std::invalid_argument("Missing native speech argument");std::string s(env->GetArrayLength(b),0);env->GetByteArrayRegion(b,0,static_cast<jsize>(s.size()),reinterpret_cast<jbyte*>(&s[0]));if(env->ExceptionCheck())throw std::runtime_error("Cannot read native speech argument");return s;}}
extern "C" JNIEXPORT void JNICALL SOM_JNI(makeEncoder)(JNIEnv* env,jclass,jstring model,jbyteArray head,jbyteArray map,jstring out){
 try{som_speech::write_encoder(str(env,model),text(env,head),text(env,map),str(env,out),[]{return false;});}catch(...){reject(env);}
}
extern "C" JNIEXPORT void JNICALL SOM_JNI(useEncoder)(JNIEnv* env,jclass,jstring program){try{som_speech::use_encoder(str(env,program));}catch(...){reject(env);}}
#endif
