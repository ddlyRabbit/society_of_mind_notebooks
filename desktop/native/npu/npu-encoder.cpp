// The speech model's encoder on the NPU of a Windows PC; whisper.cpp does the rest, on the graphics
// chip or the processor. It takes the place that whisper.cpp keeps for Core ML on a Mac, with the same
// neural.h. Intel, AMD and Qualcomm each have a compiler for their NPU. Windows 11 (24H2 or later) keeps
// the right one for the PC, and Windows ML fetches it from Microsoft when it is not there yet. ONNX
// Runtime then runs the encoder through it. Everything is loaded only when it is asked for, from the
// folder neural beside this file, so the engine works the same without any of it.
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <cfgmgr32.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <cmath>
#include <iterator>
#include <memory>
#include <stdexcept>
#include <vector>
#define ORT_API_MANUAL_INIT
#include "onnxruntime_cxx_api.h"
#include "ggml.h"
#include "neural.h"
#include "neural-weights.h"
#include "whisper-encoder.h"
namespace fs=std::filesystem;
namespace {
std::string chosen;int threads=0;bool loaded=false,failed=false;
/** npu: only the NPU. processor: where there is none, the same program on the processor, which is quicker there
 * than whisper.cpp's own on many. The app says which; without a word both are tried. */
bool may(const char* what){const char* t=std::getenv("SOM_NEURAL");return !t||std::strstr(t,what);}
void need(bool ok,const char* what){if(!ok)throw std::runtime_error(what);}
fs::path beside(){wchar_t name[32768];const DWORD n=GetModuleFileNameW(nullptr,name,32768);need(n>0&&n<32768,"No place");return fs::path(name).parent_path()/L"neural";}
HMODULE library(const wchar_t* name){const HMODULE m=LoadLibraryExW((beside()/name).c_str(),nullptr,LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32);need(m!=nullptr,"Windows ML is not in this app");return m;}
/** Windows lists NPUs as compute accelerators. A PC without one is left alone: nothing is fetched. */
bool has_npu(){
 const wchar_t* kind=L"{f01a9d53-3ff6-48d2-9f97-c8a7004be10c}";const ULONG how=CM_GETIDLIST_FILTER_CLASS|CM_GETIDLIST_FILTER_PRESENT;ULONG size=0;
 if(CM_Get_Device_ID_List_SizeW(&size,kind,how)!=CR_SUCCESS||size<2)return false;std::vector<wchar_t> ids(size);
 return CM_Get_Device_ID_ListW(kind,ids.data(),size,how)==CR_SUCCESS&&ids[0]!=0;
}
// Windows ML's plain functions, from its WinMLEpCatalog.h.
struct Maker {const char* name;int size;};
constexpr Maker MAKERS[]={{"QNNExecutionProvider",2},{"OpenVINOExecutionProvider",2},{"VitisAIExecutionProvider",4}};
struct Catalog {
 using Handle=struct Opaque*;Handle self=nullptr;
 HRESULT(__stdcall* create)(Handle*)=nullptr;void(__stdcall* release)(Handle)=nullptr;HRESULT(__stdcall* find)(Handle,const char*,const char*,Handle*)=nullptr;
 HRESULT(__stdcall* ready)(Handle)=nullptr;HRESULT(__stdcall* path_size)(Handle,size_t*)=nullptr;HRESULT(__stdcall* path)(Handle,size_t,char*,size_t*)=nullptr;
 template<class F> void get(HMODULE m,F& f,const char* name){f=reinterpret_cast<F>(reinterpret_cast<void*>(GetProcAddress(m,name)));need(f!=nullptr,name);}
 Catalog(){const HMODULE m=library(L"Microsoft.Windows.AI.MachineLearning.dll");get(m,create,"WinMLEpCatalogCreate");get(m,release,"WinMLEpCatalogRelease");get(m,find,"WinMLEpCatalogFindProvider");get(m,ready,"WinMLEpEnsureReady");get(m,path_size,"WinMLEpGetLibraryPathSize");get(m,path,"WinMLEpGetLibraryPath");need(SUCCEEDED(create(&self)),"Windows ML has no list of makers");}
 ~Catalog(){if(self)release(self);}
 /** Where that maker's library is, fetched if need be, or nothing when Windows has none for this PC. */
 std::string library_of(const char* name){Handle one=nullptr;if(FAILED(find(self,name,nullptr,&one))||!one||FAILED(ready(one)))return "";size_t n=0;if(FAILED(path_size(one,&n))||!n)return "";std::string p(n,0);if(FAILED(path(one,n,p.data(),nullptr)))return "";p.resize(std::strlen(p.c_str()));return p;}
};
struct Runtime {
 Ort::Env env{nullptr};std::unique_ptr<Catalog> catalog;
 Runtime(){
  using Base=const OrtApiBase*(__stdcall*)();const auto base=reinterpret_cast<Base>(reinterpret_cast<void*>(GetProcAddress(library(L"onnxruntime.dll"),"OrtGetApiBase")));need(base!=nullptr,"No ONNX Runtime");
  const OrtApi* api=base()->GetApi(ORT_API_VERSION);need(api!=nullptr,"Another ONNX Runtime");Ort::InitApi(api);env=Ort::Env(ORT_LOGGING_LEVEL_FATAL,"Notebooks");
 }
 /** The NPU through that maker's library, or false. */
 bool use(const char* name,Ort::SessionOptions& options){
  if(!catalog)catalog=std::make_unique<Catalog>();const std::string p=catalog->library_of(name);if(p.empty())return false;
  env.RegisterExecutionProviderLibrary(name,fs::u8path(p).wstring());
  std::vector<Ort::ConstEpDevice> found;for(const auto& d:env.GetEpDevices())if(!std::strcmp(d.EpName(),name)&&d.Device().Type()==OrtHardwareDeviceType_NPU){found.push_back(d);break;}
  if(found.empty())return false;Ort::KeyValuePairs how;
  if(!std::strcmp(name,"QNNExecutionProvider")){
   how.Add("htp_performance_mode","burst");how.Add("htp_graph_finalization_optimization_mode","1"); // 2 takes ten times as long.
  }
  options.AppendExecutionProvider_V2(env,found,how);return true;
 }
};
std::string all_of(const fs::path& p){std::ifstream in(p,std::ios::binary);return std::string(std::istreambuf_iterator<char>(in),{});}
std::string line_of(const fs::path& p){std::ifstream in(p);std::string s;std::getline(in,s);return s;}
struct Encoder {
 Runtime runtime;Ort::Session session{nullptr};bool half=true;std::vector<ggml_fp16_t> in,out;
 explicit Encoder(const fs::path& folder){
  const std::string maker=line_of(folder/L"maker.txt");Ort::SessionOptions options;options.SetGraphOptimizationLevel(ORT_ENABLE_ALL);
  // As many threads as the rest of the engine has, and none that waits awake.
  if(threads>0)options.SetIntraOpNumThreads(threads);options.AddConfigEntry("session.intra_op.allow_spinning","0");
  if(maker!="processor"){bool known=false;for(const auto& m:MAKERS)known=known||maker==m.name;need(known&&runtime.use(maker.c_str(),options),"The NPU is gone");}
  session=Ort::Session(runtime.env,(folder/L"encoder.onnx").c_str(),options);half=session.GetInputTypeInfo(0).GetTensorTypeAndShapeInfo().GetElementType()==ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT16;
 }
 void run(int64_t frames,int64_t mels,float* mel,float* heard){
  const auto memory=Ort::MemoryInfo::CreateCpu(OrtArenaAllocator,OrtMemTypeDefault);const int64_t from[]={1,mels,frames},to[]={1,1500,1280};const size_t n=size_t(mels*frames),m=1500*1280;const char* a[]={"mel"};const char* b[]={"heard"};
  if(half){
   in.resize(n);out.resize(m);ggml_fp32_to_fp16_row(mel,in.data(),n);const auto kind=ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT16;
   auto x=Ort::Value::CreateTensor(memory,in.data(),2*n,from,3,kind),y=Ort::Value::CreateTensor(memory,out.data(),2*m,to,3,kind);session.Run(Ort::RunOptions{nullptr},a,&x,1,b,&y,1);ggml_fp16_to_fp32_row(out.data(),heard,m);
  }else{auto x=Ort::Value::CreateTensor<float>(memory,mel,n,from,3),y=Ort::Value::CreateTensor<float>(memory,heard,m,to,3);session.Run(Ort::RunOptions{nullptr},a,&x,1,b,&y,1);}
  for(size_t i=0;i<m;i+=997)need(std::isfinite(heard[i]),"Not numbers");
 }
};
/** A compiler may ask for more memory than the PC can spare: Intel's writes 10 GB for one of its NPUs. Then it
 * fails here, and the person notices nothing. */
void modest(){
 SetPriorityClass(GetCurrentProcess(),BELOW_NORMAL_PRIORITY_CLASS);MEMORYSTATUSEX m{};m.dwLength=sizeof m;if(!GlobalMemoryStatusEx(&m))return;
 JOBOBJECT_EXTENDED_LIMIT_INFORMATION most{};most.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_PROCESS_MEMORY;most.ProcessMemoryLimit=size_t(m.ullTotalPhys/8*5);
 const HANDLE job=CreateJobObjectW(nullptr,nullptr);if(job&&SetInformationJobObject(job,JobObjectExtendedLimitInformation,&most,sizeof most))AssignProcessToJobObject(job,GetCurrentProcess());
}
void tell(const fs::path& p,const char* text){std::ofstream out(p,std::ios::trunc);out<<text<<"\n";out.close();need(bool(out),"The NPU's files could not be written");}
}
void neural_use(const char* model,int n){chosen=model?model:"";threads=n;loaded=failed=false;}
bool neural_loaded(){return loaded;}
bool neural_failed(){return failed;}
bool neural_prepare(const std::string& model,const std::string& parts,const std::string& folder){
 const bool npu=may("npu")&&has_npu(),processor=may("processor");if(!npu&&!processor)return false;modest();
 const fs::path from=fs::u8path(parts),to=fs::u8path(folder),work=to/L"work";fs::remove_all(work);fs::create_directories(work);
 const auto program=[&](int size){fs::copy_file(from/(size==4?L"encoder-32.onnx":L"encoder-16.onnx"),work/L"encoder.onnx",fs::copy_options::overwrite_existing);write_neural_weights(model,(from/L"encoder.map").u8string(),(work/L"encoder.bin").u8string(),size);};
 Runtime runtime;std::string why;
 if(npu)for(const auto& m:MAKERS){
  Ort::SessionOptions options;try{if(!runtime.use(m.name,options))continue;}catch(const std::exception& e){why=e.what();continue;}
  // Once here, for minutes; the result is kept, and the engine opens it in seconds.
  try{
  program(m.size);Ort::ModelCompilationOptions how(runtime.env,options);how.SetInputModelPath((work/L"encoder.onnx").c_str());how.SetOutputModelPath((to/L"encoder.onnx").c_str());how.SetEpContextEmbedMode(false);how.SetFlags(OrtCompileApiFlags_ERROR_IF_NO_NODES_COMPILED|OrtCompileApiFlags_ERROR_IF_OUTPUT_FILE_EXISTS);
  Ort::ThrowOnError(Ort::CompileModel(runtime.env,how));tell(to/L"maker.txt",m.name);
  // What the compiler left to ONNX Runtime may still read a weight from there.
  if(all_of(to/L"encoder.onnx").find("encoder.bin")!=std::string::npos)fs::rename(work/L"encoder.bin",to/L"encoder.bin");
  fs::remove_all(work);return true;
  }catch(const std::exception& e){why=e.what();for(const auto& left:fs::directory_iterator(to))fs::remove_all(left.path());fs::create_directories(work);}
 }
#if defined(__aarch64__)||defined(_M_ARM64)
 const int size=2; // These processors count in half precision.
#else
 const int size=4;
#endif
 if(processor){program(size);fs::rename(work/L"encoder.onnx",to/L"encoder.onnx");fs::rename(work/L"encoder.bin",to/L"encoder.bin");tell(to/L"maker.txt","processor");fs::remove_all(work);return true;}
 fs::remove_all(work);if(!why.empty())throw std::runtime_error(why);return false;
}
extern "C" {
struct whisper_coreml_context {Encoder encoder;explicit whisper_coreml_context(const fs::path& p):encoder(p){}};
struct whisper_coreml_context* whisper_coreml_init(const char*){
 if(chosen.empty())return nullptr; // whisper.cpp then runs the encoder itself.
 try{auto* ctx=new whisper_coreml_context(fs::u8path(chosen));loaded=true;return ctx;}catch(...){failed=true;return nullptr;}
}
void whisper_coreml_free(struct whisper_coreml_context* ctx){delete ctx;}
void whisper_coreml_encode(const whisper_coreml_context* ctx,int64_t frames,int64_t mels,float* mel,float* out){
 // whisper.cpp has no way to be told that this failed. The worker ends, and the app asks another engine.
 try{const_cast<whisper_coreml_context*>(ctx)->encoder.run(frames,mels,mel,out);}catch(...){TerminateProcess(GetCurrentProcess(),7);}
}
}
