#include "speech-engine.h"
#include <jni.h>
#include <stdexcept>
#include <vector>
#include <string>
using som_speech::Engine;
namespace {
std::string str(JNIEnv* env,jstring s){
  if(!s)throw std::invalid_argument("Missing native speech argument");
  const char* raw=env->GetStringUTFChars(s,nullptr);
  if(!raw)throw std::runtime_error("Cannot read native speech argument");
  std::string value(raw);env->ReleaseStringUTFChars(s,raw);return value;
}
void reject(JNIEnv* env){if(!env->ExceptionCheck())env->ThrowNew(env->FindClass("java/lang/IllegalStateException"),"Native speech operation failed or cancelled");}
Engine* ptr(jlong x){if(!x)throw std::invalid_argument("Native speech session closed");return reinterpret_cast<Engine*>(x);}
}
extern "C" JNIEXPORT jboolean JNICALL Java_co_societyofmind_notebooks_AndroidSpeechNative_gpuCompiled(JNIEnv*,jclass){return som_speech::gpu_compiled();}
extern "C" JNIEXPORT jlong JNICALL Java_co_societyofmind_notebooks_AndroidSpeechNative_openEngine(JNIEnv* env,jclass,jstring file,jint threads,jboolean gpu){
  try{return reinterpret_cast<jlong>(new Engine(str(env,file),threads,gpu));}catch(...){reject(env);return 0;}
}
extern "C" JNIEXPORT jbyteArray JNICALL Java_co_societyofmind_notebooks_AndroidSpeechNative_runEngine(JNIEnv* env,jclass,jlong handle,jbyteArray bytes,jstring language){
  try{
    if(!bytes)throw std::invalid_argument("Missing audio");
    jsize count=env->GetArrayLength(bytes);
    if(count<2||count>800000||count%2)throw std::invalid_argument("Invalid audio");
    std::vector<jbyte> buf(count);env->GetByteArrayRegion(bytes,0,count,buf.data());
    if(env->ExceptionCheck())return nullptr;
    std::vector<float> samples(count/2);
    for(size_t i=0;i<samples.size();++i){
      unsigned raw=static_cast<unsigned char>(buf[2*i])|(static_cast<unsigned>(static_cast<unsigned char>(buf[2*i+1]))<<8);
      int signed_value=raw>=32768?static_cast<int>(raw)-65536:static_cast<int>(raw);
      samples[i]=signed_value/32768.f;
    }
    auto result=ptr(handle)->transcribe(samples,str(env,language));
    jbyteArray out=env->NewByteArray(static_cast<jsize>(result.size()));if(!out)return nullptr;
    env->SetByteArrayRegion(out,0,static_cast<jsize>(result.size()),reinterpret_cast<const jbyte*>(result.data()));return out;
  }catch(...){reject(env);return nullptr;}
}
extern "C" JNIEXPORT void JNICALL Java_co_societyofmind_notebooks_AndroidSpeechNative_cancelEngine(JNIEnv*,jclass,jlong handle){if(handle)reinterpret_cast<Engine*>(handle)->cancel();}
extern "C" JNIEXPORT void JNICALL Java_co_societyofmind_notebooks_AndroidSpeechNative_closeEngine(JNIEnv*,jclass,jlong handle){delete reinterpret_cast<Engine*>(handle);}
