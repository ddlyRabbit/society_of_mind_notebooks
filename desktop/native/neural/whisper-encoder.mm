// Takes the place of whisper.cpp's src/coreml/whisper-encoder.mm on a Mac, see build-native.py.
// The original always looks for a Core ML file beside the model and uses whichever chip Core ML
// likes. Here the worker names the file, or none, and it runs on the Neural Engine.
#if !__has_feature(objc_arc)
#error This file must be compiled with automatic reference counting enabled (-fobjc-arc)
#endif
#import "whisper-encoder.h"
#import <CoreML/CoreML.h>
#include <cstring>
#include <string>
#include <unistd.h>
#include "neural.h"
static std::string chosen;static bool loaded=false;
void neural_use(const char* model){chosen=model?model:"";loaded=false;}
bool neural_loaded(){return loaded;}
extern "C" {
struct whisper_coreml_context {const void* model;};
struct whisper_coreml_context* whisper_coreml_init(const char*){
 if(chosen.empty())return nullptr; // whisper.cpp then runs the encoder itself.
 @autoreleasepool {
  MLModelConfiguration* config=[[MLModelConfiguration alloc] init];config.computeUnits=MLComputeUnitsCPUAndNeuralEngine;
  MLModel* model=[MLModel modelWithContentsOfURL:[NSURL fileURLWithPath:@(chosen.c_str())] configuration:config error:nil];
  if(!model)return nullptr;
  loaded=true;auto* ctx=new whisper_coreml_context;ctx->model=CFBridgingRetain(model);return ctx;
 }
}
void whisper_coreml_free(struct whisper_coreml_context* ctx){CFRelease(ctx->model);delete ctx;}
void whisper_coreml_encode(const whisper_coreml_context* ctx,int64_t frames,int64_t mels,float* mel,float* out){
 @autoreleasepool {
  MLMultiArray* in=[[MLMultiArray alloc] initWithDataPointer:mel shape:@[@1,@(mels),@(frames)] dataType:MLMultiArrayDataTypeFloat32 strides:@[@(frames*mels),@(frames),@1] deallocator:nil error:nil];
  MLDictionaryFeatureProvider* sound=in?[[MLDictionaryFeatureProvider alloc] initWithDictionary:@{@"logmel_data":in} error:nil]:nil;
  MLMultiArray* heard=sound?[[(__bridge MLModel*)ctx->model predictionFromFeatures:sound error:nil] featureValueForName:@"output"].multiArrayValue:nil;
  const int64_t steps=1500,state=1280;
  // whisper.cpp has no way to be told that this failed. The worker ends, and the app asks another engine.
  if(!heard||heard.dataType!=MLMultiArrayDataTypeFloat32||heard.count!=steps*state)_exit(7);
  [heard getBytesWithHandler:^(const void* bytes,NSInteger){
   const int64_t row=heard.strides[1].longLongValue,one=heard.strides[2].longLongValue;const float* from=static_cast<const float*>(bytes);
   for(int64_t i=0;i<steps;i++){if(one==1)std::memcpy(out+i*state,from+i*row,state*sizeof(float));else for(int64_t k=0;k<state;k++)out[i*state+k]=from[i*row+k*one];}
  }];
 }
}
}
