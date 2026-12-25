#include "som_diarization.h"
#include "onnxruntime_c_api.h"
#include <dlfcn.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>
#if defined(__APPLE__)
#include <TargetConditionals.h>
#if TARGET_OS_IOS
#define SOM_ORT_STATIC_LINK 1
#define SOM_ORT_RUNTIME_VERSION "1.20.1"
#endif
#endif
#ifndef SOM_ORT_RUNTIME_VERSION
#define SOM_ORT_RUNTIME_VERSION "1.23.2"
#endif

struct SomDiarization { void *library; const OrtApi *api; OrtEnv *env; OrtSession *session; OrtMemoryInfo *memory; };
static int ok(SomDiarization *s,OrtStatus *status){if(!status)return 1;s->api->ReleaseStatus(status);return 0;}
void som_diarization_close(SomDiarization *s){if(!s)return;if(s->api){if(s->memory)s->api->ReleaseMemoryInfo(s->memory);if(s->session)s->api->ReleaseSession(s->session);if(s->env)s->api->ReleaseEnv(s->env);}if(s->library)dlclose(s->library);free(s);}
SomDiarization *som_diarization_open(const char *library,const char *model){
 if(!model)return NULL;
#if !defined(SOM_ORT_STATIC_LINK)
 if(!library)return NULL;
#endif
 SomDiarization *s=calloc(1,sizeof *s);if(!s)return NULL;
 #if defined(SOM_ORT_STATIC_LINK)
 (void)library;const OrtApiBase *base=OrtGetApiBase();
#else
 s->library=dlopen(library,RTLD_LOCAL|RTLD_NOW);if(!s->library){som_diarization_close(s);return NULL;}
 const OrtApiBase *(*get_base)(void)=(const OrtApiBase *(*)(void))dlsym(s->library,"OrtGetApiBase");
 const OrtApiBase *base=get_base?get_base():NULL;
#endif
 if(!base||strcmp(base->GetVersionString(),SOM_ORT_RUNTIME_VERSION)||!(s->api=base->GetApi(ORT_API_VERSION))){som_diarization_close(s);return NULL;}
 OrtSessionOptions *opts=NULL;
 if(!ok(s,s->api->CreateEnv(ORT_LOGGING_LEVEL_ERROR,"som-speaker-local",&s->env))||
    !ok(s,s->api->CreateSessionOptions(&opts))||
    !ok(s,s->api->SetIntraOpNumThreads(opts,2))||
    !ok(s,s->api->SetInterOpNumThreads(opts,1))||
    !ok(s,s->api->SetSessionExecutionMode(opts,ORT_SEQUENTIAL))||
    !ok(s,s->api->SetSessionGraphOptimizationLevel(opts,ORT_ENABLE_ALL))||
    !ok(s,s->api->CreateSession(s->env,model,opts,&s->session))||
    !ok(s,s->api->CreateCpuMemoryInfo(OrtArenaAllocator,OrtMemTypeDefault,&s->memory))){
      if(opts)s->api->ReleaseSessionOptions(opts);
      som_diarization_close(s);return NULL;
 }
 s->api->ReleaseSessionOptions(opts);return s;
}
static int finite_buffer(const float *x,size_t n){if(n&&!x)return 0;for(size_t i=0;i<n;i++)if(!isfinite(x[i]))return 0;return 1;}
static int extract(SomDiarization *s,OrtValue *v,int rank,size_t width,size_t limit,float *dest,size_t cap,size_t *count){
 OrtTensorTypeAndShapeInfo *shape=NULL;float *data=NULL;size_t n=0,d=0;int64_t dims[3]={0};ONNXTensorElementDataType type;
 if(!v||!dest||!count||!ok(s,s->api->GetTensorTypeAndShape(v,&shape)))return 0;
 int result=ok(s,s->api->GetDimensionsCount(shape,&d))&&d==(size_t)rank&&
   ok(s,s->api->GetDimensions(shape,dims,d))&&ok(s,s->api->GetTensorElementType(shape,&type))&&type==ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT&&
   ok(s,s->api->GetTensorShapeElementCount(shape,&n))&&n>0&&n<=cap&&n<=limit&&
   (rank==1?(dims[0]==(int64_t)width):(dims[0]==1&&dims[1]>0&&dims[2]==(int64_t)width))&&
   ok(s,s->api->GetTensorMutableData(v,(void**)&data))&&finite_buffer(data,n);
 if(result){memcpy(dest,data,n*sizeof(float));*count=n;}s->api->ReleaseTensorTypeAndShapeInfo(shape);return result;
}
int som_diarization_run(SomDiarization *s,const float *features,size_t frames,const float *cached,size_t cached_frames,const int64_t *attention,size_t attention_count,float *logits,size_t logits_cap,size_t *logits_count,float *embeds,size_t embeds_cap,size_t *embeds_count,float *silence,size_t silence_cap){
 if(logits_count)*logits_count=0;
 if(embeds_count)*embeds_count=0;
 if(!s||frames<1||frames>3040||cached_frames>304||attention_count!=cached_frames+(frames+7)/8||attention_count>684||!attention||
  !finite_buffer(features,frames*128)||!finite_buffer(cached,cached_frames*512)||!logits_count||!embeds_count||silence_cap!=512)return 0;
 for(size_t i=0;i<attention_count;i++)if(attention[i]!=0&&attention[i]!=1)return 0;
 int64_t fshape[3]={1,(int64_t)frames,128},cshape[3]={1,(int64_t)cached_frames,512},ashape[2]={1,(int64_t)attention_count};
 OrtValue *in[3]={0},*out[3]={0};const char *names[3]={"input_features","cached_embeds","attention_mask"},*outputs[3]={"logits","chunk_embeds","silence_embeds"};
 float empty=0;size_t sil_count=0;
 int result=ok(s,s->api->CreateTensorWithDataAsOrtValue(s->memory,(void*)features,frames*128*sizeof(float),fshape,3,ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT,&in[0]))&&
  ok(s,s->api->CreateTensorWithDataAsOrtValue(s->memory,(void*)(cached_frames?cached:&empty),cached_frames*512*sizeof(float),cshape,3,ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT,&in[1]))&&
  ok(s,s->api->CreateTensorWithDataAsOrtValue(s->memory,(void*)attention,attention_count*sizeof(int64_t),ashape,2,ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64,&in[2]))&&
  ok(s,s->api->Run(s->session,NULL,names,(const OrtValue *const*)in,3,outputs,3,out))&&
  extract(s,out[0],3,8,684*8*8,logits,logits_cap,logits_count)&&*logits_count==attention_count*8*8&&
  extract(s,out[1],3,512,380*512,embeds,embeds_cap,embeds_count)&&*embeds_count==((frames+7)/8)*512&&
  extract(s,out[2],1,512,512,silence,silence_cap,&sil_count)&&sil_count==512;
 for(int i=0;i<3;i++){if(in[i])s->api->ReleaseValue(in[i]);if(out[i])s->api->ReleaseValue(out[i]);}
 if(!result){*logits_count=0;*embeds_count=0;}return result;
}
