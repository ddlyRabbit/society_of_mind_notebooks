#import <CoreML/CoreML.h>
#include <cstdlib>
#include <cstring>
#include <stdexcept>
#include "neural.h"
#include "neural-weights.h"
static bool here(){
 // Test computers have none. Core ML then answers on the processor, with the same words.
 const char* test=std::getenv("SOM_TEST_NEURAL");if(test&&!std::strcmp(test,"1"))return true;
 if(@available(macOS 14.0,*)){for(id<MLComputeDeviceProtocol> device in MLAllComputeDevices())if([(NSObject*)device isKindOfClass:[MLNeuralEngineComputeDevice class]])return true;}
 return false;
}
static void need(bool ok,NSError* error){if(!ok)throw std::runtime_error(error?error.localizedDescription.UTF8String:"The Neural Engine model could not be made");}
bool neural_prepare(const std::string& model,const std::string& parts,const std::string& folder){
 @autoreleasepool {
  if(!here())return false;
  NSFileManager* files=NSFileManager.defaultManager;NSError* error=nil;NSString* home=@(folder.c_str());NSString* from=@(parts.c_str());
  NSString* package=[home stringByAppendingPathComponent:@"encoder.mlpackage"];NSString* data=[package stringByAppendingPathComponent:@"Data/com.apple.CoreML"];
  [files removeItemAtPath:package error:nil];need([files createDirectoryAtPath:[data stringByAppendingPathComponent:@"weights"] withIntermediateDirectories:YES attributes:nil error:&error],error);
  need([files copyItemAtPath:[from stringByAppendingPathComponent:@"encoder.mlmodel"] toPath:[data stringByAppendingPathComponent:@"model.mlmodel"] error:&error],error);
  NSDictionary* manifest=@{@"fileFormatVersion":@"1.0.0",@"rootModelIdentifier":@"6E1B6E52-0C7D-4B53-9D43-5B1D4E6E0A01",@"itemInfoEntries":@{
   @"6E1B6E52-0C7D-4B53-9D43-5B1D4E6E0A01":@{@"author":@"com.apple.CoreML",@"description":@"CoreML Model Specification",@"name":@"model.mlmodel",@"path":@"com.apple.CoreML/model.mlmodel"},
   @"6E1B6E52-0C7D-4B53-9D43-5B1D4E6E0A02":@{@"author":@"com.apple.CoreML",@"description":@"CoreML Model Weights",@"name":@"weights",@"path":@"com.apple.CoreML/weights"}}};
  NSData* json=[NSJSONSerialization dataWithJSONObject:manifest options:0 error:&error];need(json&&[json writeToFile:[package stringByAppendingPathComponent:@"Manifest.json"] options:0 error:&error],error);
  write_neural_weights(model,parts+"/encoder.map",[data stringByAppendingPathComponent:@"weights/weight.bin"].UTF8String);
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
  NSURL* compiled=[MLModel compileModelAtURL:[NSURL fileURLWithPath:package] error:&error];
#pragma clang diagnostic pop
  [files removeItemAtPath:package error:nil];need(compiled!=nil,error);
  NSURL* place=[NSURL fileURLWithPath:[home stringByAppendingPathComponent:@"encoder.mlmodelc"]];[files removeItemAtURL:place error:nil];
  const bool moved=[files moveItemAtURL:compiled toURL:place error:&error];if(!moved)[files removeItemAtURL:compiled error:nil];need(moved,error);
  return true;
 }
}
