#include "SomQwen.h"
#include <jni.h>
#include <atomic>
#include <memory>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>
namespace {
using Cancel=std::atomic<bool>;
std::mutex requests;
std::unordered_map<jlong,std::shared_ptr<Cancel>> active;
jlong nextId=1;
std::shared_ptr<Cancel> get(jlong id){std::lock_guard<std::mutex> guard(requests);auto p=active.find(id);return p==active.end()?nullptr:p->second;}
bool bytes(JNIEnv* env,jbyteArray source,size_t maximum,std::string& result){
 if(!source)return false;jsize size=env->GetArrayLength(source);if(size<1||static_cast<size_t>(size)>maximum)return false;
 result.resize(size);env->GetByteArrayRegion(source,0,size,reinterpret_cast<jbyte*>(result.data()));
 return !env->ExceptionCheck()&&result.find('\0')==std::string::npos;
}
int32_t cancelled(void* v){return static_cast<Cancel*>(v)->load(std::memory_order_relaxed)?1:0;}
}
extern "C" JNIEXPORT jlong JNICALL Java_co_societyofmind_notebooks_QwenNativeEngine_nativeCreate(JNIEnv*,jclass){
 try{std::lock_guard<std::mutex> g(requests);if(active.size()>=8||nextId==INT64_MAX)return 0;auto id=nextId++;active.emplace(id,std::make_shared<Cancel>(false));return id;}catch(...){return 0;}
}
extern "C" JNIEXPORT void JNICALL Java_co_societyofmind_notebooks_QwenNativeEngine_nativeCancel(JNIEnv*,jclass,jlong id){if(auto token=get(id))token->store(true);}
extern "C" JNIEXPORT void JNICALL Java_co_societyofmind_notebooks_QwenNativeEngine_nativeClose(JNIEnv*,jclass,jlong id){std::lock_guard<std::mutex> g(requests);auto p=active.find(id);if(p!=active.end()){p->second->store(true);active.erase(p);}}
extern "C" JNIEXPORT jstring JNICALL Java_co_societyofmind_notebooks_QwenNativeEngine_nativeSelect(JNIEnv* env,jclass,jlong id,jbyteArray model,jbyteArray prompt,jbyteArray grammar){
 try{
  auto token=get(id);std::string path,input,rules;if(!token||token->load()||!bytes(env,model,4096,path)||!bytes(env,prompt,16000,input)||!bytes(env,grammar,24000,rules))return nullptr;
  char result[16385];int32_t backend=0;int n=som_qwen_select(path.c_str(),input.c_str(),rules.c_str(),0,cancelled,token.get(),result,sizeof(result),&backend);
  if(n<1||n>=int(sizeof(result))||backend!=1||token->load())return nullptr;
  // Grammar permits ASCII keys/IDs, not generated private prose or UTF-8 output.
  for(int i=0;i<n;i++)if(static_cast<unsigned char>(result[i])>127||result[i]=='\0')return nullptr;
  return env->NewStringUTF(result);
 }catch(...){return nullptr;}
}
extern "C" JNIEXPORT void JNICALL Java_co_societyofmind_notebooks_QwenNativeEngine_nativeRelease(JNIEnv*,jclass){som_qwen_release();}
