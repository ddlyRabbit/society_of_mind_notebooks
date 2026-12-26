// Public Android NDK system API only. Never loads private vendor libraries.
// Enumeration is capability discovery, not proof of speech graph placement.
// A debug-only synthetic ADD operator can test an explicitly selected
// ACCELERATOR device without the framework CPU fallback.
#include <android/NeuralNetworks.h>
#include <dlfcn.h>
#include <jni.h>
#include <array>
#include <cmath>
#include <cstdint>
#include <string>
#include <vector>
#include <type_traits>
namespace {
struct Api {
    void* lib=dlopen("libneuralnetworks.so",RTLD_NOW|RTLD_LOCAL);
    ~Api(){if(lib)dlclose(lib);}
    template<typename T> bool bind(T& ptr,const char* name){
        if(!lib)return false;
        ptr=reinterpret_cast<T>(dlsym(lib,name));return ptr!=nullptr;
    }
    // Keep these ABI-exact dlsym types independent of direct function names.
    // NDK marks API27–30 symbol references unavailable at our minSdk24,
    // even in decltype; every call still requires successful public symbol binding.
    int (*count)(uint32_t*)=nullptr;
    int (*get)(uint32_t,ANeuralNetworksDevice**)=nullptr;
    int (*type)(const ANeuralNetworksDevice*,int32_t*)=nullptr;
    int (*name)(const ANeuralNetworksDevice*,const char**)=nullptr;
    int (*feature)(const ANeuralNetworksDevice*,int64_t*)=nullptr;
    bool discover(){
        return bind(count,"ANeuralNetworks_getDeviceCount")&&bind(get,"ANeuralNetworks_getDevice")&&
               bind(type,"ANeuralNetworksDevice_getType")&&bind(name,"ANeuralNetworksDevice_getName")&&
               bind(feature,"ANeuralNetworksDevice_getFeatureLevel");
    }
    int (*modelCreate)(ANeuralNetworksModel**)=nullptr;
    void (*modelFree)(ANeuralNetworksModel*)=nullptr;
    int (*operand)(ANeuralNetworksModel*,const ANeuralNetworksOperandType*)=nullptr;
    int (*value)(ANeuralNetworksModel*,int32_t,const void*,size_t)=nullptr;
    int (*operation)(ANeuralNetworksModel*,ANeuralNetworksOperationType,uint32_t,const uint32_t*,uint32_t,const uint32_t*)=nullptr;
    int (*io)(ANeuralNetworksModel*,uint32_t,const uint32_t*,uint32_t,const uint32_t*)=nullptr;
    int (*modelFinish)(ANeuralNetworksModel*)=nullptr;
    int (*supported)(const ANeuralNetworksModel*,const ANeuralNetworksDevice* const*,uint32_t,bool*)=nullptr;
    int (*compile)(ANeuralNetworksModel*,const ANeuralNetworksDevice* const*,uint32_t,ANeuralNetworksCompilation**)=nullptr;
    void (*compileFree)(ANeuralNetworksCompilation*)=nullptr;
    int (*compileFinish)(ANeuralNetworksCompilation*)=nullptr;
    int (*compileTimeout)(ANeuralNetworksCompilation*,uint64_t)=nullptr;
    int (*execute)(ANeuralNetworksCompilation*,ANeuralNetworksExecution**)=nullptr;
    void (*executeFree)(ANeuralNetworksExecution*)=nullptr;
    int (*input)(ANeuralNetworksExecution*,int32_t,const ANeuralNetworksOperandType*,const void*,size_t)=nullptr;
    int (*output)(ANeuralNetworksExecution*,int32_t,const ANeuralNetworksOperandType*,void*,size_t)=nullptr;
    int (*compute)(ANeuralNetworksExecution*)=nullptr;
    int (*executeTimeout)(ANeuralNetworksExecution*,uint64_t)=nullptr;
    bool smokeApi(){
        return bind(modelCreate,"ANeuralNetworksModel_create")&&bind(modelFree,"ANeuralNetworksModel_free")&&
          bind(operand,"ANeuralNetworksModel_addOperand")&&bind(value,"ANeuralNetworksModel_setOperandValue")&&
          bind(operation,"ANeuralNetworksModel_addOperation")&&bind(io,"ANeuralNetworksModel_identifyInputsAndOutputs")&&
          bind(modelFinish,"ANeuralNetworksModel_finish")&&bind(supported,"ANeuralNetworksModel_getSupportedOperationsForDevices")&&
          bind(compile,"ANeuralNetworksCompilation_createForDevices")&&bind(compileFree,"ANeuralNetworksCompilation_free")&&
          bind(compileFinish,"ANeuralNetworksCompilation_finish")&&bind(compileTimeout,"ANeuralNetworksCompilation_setTimeout")&&
          bind(execute,"ANeuralNetworksExecution_create")&&bind(executeFree,"ANeuralNetworksExecution_free")&&
          bind(input,"ANeuralNetworksExecution_setInput")&&bind(output,"ANeuralNetworksExecution_setOutput")&&
          bind(compute,"ANeuralNetworksExecution_compute")&&bind(executeTimeout,"ANeuralNetworksExecution_setTimeout");
    }
};
#if __ANDROID_API__ >= 30
// Compile-time ABI cross-check when all official declarations are available.
static_assert(std::is_same_v<decltype(Api::count),decltype(&ANeuralNetworks_getDeviceCount)>);
static_assert(std::is_same_v<decltype(Api::get),decltype(&ANeuralNetworks_getDevice)>);
static_assert(std::is_same_v<decltype(Api::type),decltype(&ANeuralNetworksDevice_getType)>);
static_assert(std::is_same_v<decltype(Api::name),decltype(&ANeuralNetworksDevice_getName)>);
static_assert(std::is_same_v<decltype(Api::feature),decltype(&ANeuralNetworksDevice_getFeatureLevel)>);
static_assert(std::is_same_v<decltype(Api::modelCreate),decltype(&ANeuralNetworksModel_create)>);
static_assert(std::is_same_v<decltype(Api::modelFree),decltype(&ANeuralNetworksModel_free)>);
static_assert(std::is_same_v<decltype(Api::operand),decltype(&ANeuralNetworksModel_addOperand)>);
static_assert(std::is_same_v<decltype(Api::value),decltype(&ANeuralNetworksModel_setOperandValue)>);
static_assert(std::is_same_v<decltype(Api::operation),decltype(&ANeuralNetworksModel_addOperation)>);
static_assert(std::is_same_v<decltype(Api::io),decltype(&ANeuralNetworksModel_identifyInputsAndOutputs)>);
static_assert(std::is_same_v<decltype(Api::modelFinish),decltype(&ANeuralNetworksModel_finish)>);
static_assert(std::is_same_v<decltype(Api::supported),decltype(&ANeuralNetworksModel_getSupportedOperationsForDevices)>);
static_assert(std::is_same_v<decltype(Api::compile),decltype(&ANeuralNetworksCompilation_createForDevices)>);
static_assert(std::is_same_v<decltype(Api::compileFree),decltype(&ANeuralNetworksCompilation_free)>);
static_assert(std::is_same_v<decltype(Api::compileFinish),decltype(&ANeuralNetworksCompilation_finish)>);
static_assert(std::is_same_v<decltype(Api::compileTimeout),decltype(&ANeuralNetworksCompilation_setTimeout)>);
static_assert(std::is_same_v<decltype(Api::execute),decltype(&ANeuralNetworksExecution_create)>);
static_assert(std::is_same_v<decltype(Api::executeFree),decltype(&ANeuralNetworksExecution_free)>);
static_assert(std::is_same_v<decltype(Api::input),decltype(&ANeuralNetworksExecution_setInput)>);
static_assert(std::is_same_v<decltype(Api::output),decltype(&ANeuralNetworksExecution_setOutput)>);
static_assert(std::is_same_v<decltype(Api::compute),decltype(&ANeuralNetworksExecution_compute)>);
static_assert(std::is_same_v<decltype(Api::executeTimeout),decltype(&ANeuralNetworksExecution_setTimeout)>);
#endif
bool addSmoke(Api& a,ANeuralNetworksDevice* device){
    ANeuralNetworksModel* m=nullptr;ANeuralNetworksCompilation* c=nullptr;ANeuralNetworksExecution* e=nullptr;
    const ANeuralNetworksDevice* selected[]={device};
    const uint32_t dims[]={1,4};
    const ANeuralNetworksOperandType tensor={ANEURALNETWORKS_TENSOR_FLOAT32,2,dims,0,0};
    const ANeuralNetworksOperandType scalar={ANEURALNETWORKS_INT32,0,nullptr,0,0};
    const int32_t fuse=ANEURALNETWORKS_FUSED_NONE;
    const uint32_t inputs[]={0,1,2},result[]={3},modelInputs[]={0,1};
    const std::array<float,4> x={1,2,3,4},y={5,6,7,8};
    std::array<float,4> z={};
    bool supported=false,ok=false;
    // No arbitrary user input or graph; require one exact accelerator only.
    // createForDevices disables NNAPI CPU fallback. A driver can still
    // implement its own dispatch internally; actual speech graph remains
    // unverified even when this synthetic fixture succeeds.
    if(a.modelCreate(&m)==ANEURALNETWORKS_NO_ERROR&&m&&
       a.operand(m,&tensor)==0&&a.operand(m,&tensor)==0&&a.operand(m,&scalar)==0&&a.operand(m,&tensor)==0&&
       a.value(m,2,&fuse,sizeof(fuse))==0&&
       a.operation(m,ANEURALNETWORKS_ADD,3,inputs,1,result)==0&&
       a.io(m,2,modelInputs,1,result)==0&&a.modelFinish(m)==0&&
       a.supported(m,selected,1,&supported)==0&&supported&&
       a.compile(m,selected,1,&c)==0&&c&&a.compileTimeout(c,5000000000ULL)==0&&a.compileFinish(c)==0&&
       a.execute(c,&e)==0&&e&&a.executeTimeout(e,5000000000ULL)==0&&
       a.input(e,0,nullptr,x.data(),sizeof(x))==0&&a.input(e,1,nullptr,y.data(),sizeof(y))==0&&
       a.output(e,0,nullptr,z.data(),sizeof(z))==0&&a.compute(e)==0) {
        ok=true;
        for(size_t i=0;i<z.size();++i)if(!std::isfinite(z[i])||std::abs(z[i]-(x[i]+y[i]))>1.e-5f)ok=false;
    }
    if(e)a.executeFree(e);if(c)a.compileFree(c);if(m)a.modelFree(m);
    return ok;
}
std::string probe(bool smoke){
    Api a;uint32_t total=0;
    if(!a.discover()||a.count(&total)!=0||total>64)
        return "{\"systemApi\":false,\"acceleratorCount\":0,\"operatorSmokePassed\":false,\"speechGraphVerified\":false}";
    std::vector<ANeuralNetworksDevice*> candidates;
    for(uint32_t i=0;i<total;i++){
        ANeuralNetworksDevice* device=nullptr;int32_t type=ANEURALNETWORKS_DEVICE_UNKNOWN;
        int64_t feature=0;const char* name=nullptr;
        if(a.get(i,&device)!=0||!device||a.type(device,&type)!=0||type!=ANEURALNETWORKS_DEVICE_ACCELERATOR||
           a.name(device,&name)!=0||!name||std::string(name)=="nnapi-reference"||a.feature(device,&feature)!=0||feature<29)continue;
        candidates.push_back(device);
    }
    bool passed=false;
    // Optional smoke is developer-only, not run by runtime capability discovery.
    if(smoke&&!candidates.empty()&&a.smokeApi())passed=addSmoke(a,candidates.front());
    return std::string("{\"systemApi\":true,\"acceleratorCount\":")+std::to_string(candidates.size())+
        ",\"operatorSmokePassed\":"+(passed?"true":"false")+",\"speechGraphVerified\":false}";
}
}
extern "C" JNIEXPORT jstring JNICALL Java_co_societyofmind_notebooks_AndroidSpeechNative_nnapiProbe(JNIEnv* env,jclass,jboolean smoke){
    try{return env->NewStringUTF(probe(smoke).c_str());}
    catch(...){return env->NewStringUTF("{\"systemApi\":false,\"acceleratorCount\":0,\"operatorSmokePassed\":false,\"speechGraphVerified\":false}");}
}
